---
title: "A spoken yes counts only after the read-back has finished, and the one-card slot is reserved before the first await"
track: bug
category: logic-errors
module: server
severity: medium
tags: [ai-prompting, architecture, realtime, write-cards, consent, race-condition]
applies_to: ["server/services/realtime-voice/**/*.ts"]
symptoms: [A model-callable save tool is gated on "the user spoke after the card was made" and accepts a user turn heard while the card was still being made or read back, The model saves a card in the same reply that reads it back before the user answered, A one-card-at-a-time check runs before an await and two parallel tool calls both pass it, The one-card guard only knows cards made in the voice session and replaces a card already pending in typed chat]
created: 2026-12-06
---

# A spoken yes counts only after the read-back has finished

## Problem

V3 voice lets the Coach save a write card by voice (`confirm_card`), but only on a "yes" to its own
"Save it?". The first gate armed on any user transcript completed after the card's response. A user
speaking while the tool ran (or during the read-back) armed it, and the read-back reply could then
call `confirm_card` itself — a save with no spoken answer. A reviewer measured it with the real
module (`noteCardMade` → `noteUserSpoke` → `readBackCardId("R2")` returned the card; the no-speech
control returned null).

Related races in the same guard: the "a card is already live" check ran before
`createWriteCardBlock` awaited, so two write tools called in one response both passed and the second
silently replaced the first; and the check consulted only the session's own `liveCardId`, missing a
card pending from typed chat in the same conversation.

## Root Cause

Consent is an ordering claim ("the user answered *this question*"), so it needs a fixed point: the
end of the read-back. "Spoke since the card existed" is a weaker, different claim. And a
check-then-await guard is not exclusive when the callers run concurrently.

## Solution

- Record when the read-back response reaches `response.done`; only a user turn **begun** after that
  arms `confirm_card`. Compare commit order (counting a turn being spoken), not when the transcript
  arrives: transcription lags, so words said before the read-back can be transcribed after it. The read-back is the first unscripted response **asked for** after the card
  was made (2026-12-22). "Any response other than the card's own" is not enough: one that began while
  the tool ran can end after the card exists, and "started after" still leaves the round trip between
  `response.create` and `response.created`. So note the live card when asking, and match it at the end.
- `response.done` means generated, not heard: the phone may still be playing. This limit is open and
  written down in `voice-card-state.ts`.
- Reserve the card slot synchronously (an in-flight flag) before the first await; release it in
  `finally`. A second proposal while one is pending gets the card-on-screen error.
- Ask storage for the conversation's live write card (`getLiveWriteCard`), not just the session's id.
- Keep the server-side refusals regardless of the model: card must be live and owned, and any card
  that writes an allergy saves by tap only (an unreadable family payload counts as one).

## Related Files

- `server/services/realtime-voice/voice-card-state.ts`
- `server/services/realtime-voice/voice-tools.ts`

## See Also

- [stopped-voice-reply-must-withdraw-its-cards-like-chat](stopped-voice-reply-must-withdraw-its-cards-like-chat-2026-12-06.md) — the other card-lifecycle rule from the same review
