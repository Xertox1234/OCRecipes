---
title: "Coach voice: gate a turn's own reply on newer turns, and arm confirm_card on heard audio"
status: backlog
priority: medium
created: 2026-12-22
updated: 2026-12-22
assignee:
labels: [deferred, security, ai-coach]
human_led: true
blocked_reason: "Needs one paid realtime call (owner OK) to learn whether the server's sideband gets output_audio_buffer.stopped / .cleared, and to check the 4 s transcript wait"
github_issue:
---

# Coach voice: gate a turn's own reply on newer turns, and arm confirm_card on heard audio

## Summary

Three gaps left in `server/services/realtime-voice/` after PR #2437. Gaps 1 and 3 are closed (2026-12-22, see Updates). **Open: gap 2** ("read back" means generated, not heard) **and the two leftovers of gap 1** in the last criteria below. Decide them before `REALTIME_VOICE_ENABLED` goes on. No user is affected while it is off.

## Background

Gaps 1 and 2 were found by the reviewers of #2437, gap 3 after it. All were there before that PR. The first needed a design choice, and the second needs a fact about the live API that no recorded frame in the repo shows.

1. **A turn's own reply ignores newer turns.** `handleUserTranscript` (`user-turn.ts`) calls `session.requestReply()` once the turn's line is stored. If the user has already committed a newer turn that is unchecked or was handed off, the model hears that audio too and can answer it. #2437 gated only a tool's follow-up reply (`mayFollowUp` in `user-turn-state.ts`).
2. **"Read back" means generated, not heard.** `backstopAtDone` (`backstop.ts`) arms `confirm_card` at a completed `response.done`. The phone may still be playing the audio, so a user who talks over the end of the read-back still counts as having answered "Save it?".
3. **A reply that began before the card could count as its read-back.** `noteReplyDone` (`voice-card-state.ts`) took any response other than the card's own, so one that started while the tool ran, and ended after the card was made, armed `confirm_card`.

## Acceptance Criteria

- [x] Turn A passes the check, and turn B (a safety topic) is committed before A's line is stored: no model reply is requested that could answer B.
- [x] When B turns out to be ordinary, the user still gets a reply. When B is handed off, what happens to A's answer is decided and tested.
- [x] Two ordinary turns in quick succession never leave the call silent.
- [ ] It is known whether the server's sideband socket receives `output_audio_buffer.stopped` and `output_audio_buffer.cleared`, with a source or a recorded frame.
- [ ] If it does, a user turn that starts before the read-back's audio has finished does not arm `confirm_card`. If it does not, that limit is written down in `voice-card-state.ts`. (The limit is written down for now; the fact above is still unknown.)
- [x] Only a reply asked for after the card was made counts as its read-back.
- [x] A user turn begun before the read-back's `response.done`, whose transcript arrives after it, does not arm `confirm_card`.
- [x] Decided and tested: a newer ordinary turn checked before an older one, which may be a safety topic. Its reply waits until every older turn is checked; an older turn handed off or not caught drops it, and only that line is spoken.
- [x] Decided and tested: a turn gets neither a transcript nor a failure. After `TRANSCRIPT_WAIT_MS` (4 s, an estimate) it is not caught: the not-caught line is spoken. Words that come later are still checked: a safety topic is still handed off, anything else is dropped.
- [x] The safety classifier blocks nothing it did not block before.

## Implementation Notes

- For 1, the order of turns is already kept in `user-turn-state.ts`. Simplest candidate: skip A's reply when a newer turn is waiting, and let that turn's own reply cover both.
- For 2, `scripts/realtime-sideband-test.mjs` sees `output_audio_buffer.stopped` on the phone's data channel (`dc1`), not on the sideband. Running that script is a paid realtime call: ask the owner first. Its Test B (2026-12-23) plays a short reply to its end: read `sidebandSawStoppedAudio` and `stoppedMsAfterResponseDone` in its output. It also prints `transcriptMsAfterCommit` (for the 4 s wait) and `userTurnDelete` (for the delete of a withheld turn).
- If the sideband gets the events: arm at `stopped` for the read-back's response id instead of at `response.done`, and do not arm on `cleared`.
- The reverse of gap 1 (a newer turn checked before an older one) and the missing transcript are closed together: the reply waits for every older check, and the wait for a transcript ends at `TRANSCRIPT_WAIT_MS`, so a lost transcript cannot hold a reply for good. The 4 s is an estimate: check it on the live call.

## Scope Contract

- **Mechanisms to use:** the existing per-session state modules; nothing new
- **Files in scope:** `server/services/realtime-voice/{user-turn,user-turn-state,voice-card-state,backstop,voice-session,turn-handlers}.ts` and their tests
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- PR #2437 merged

## Risks

- Dropping a reply too eagerly leaves the user in silence, which is worse than a late answer on ordinary turns.

## Updates

### 2026-12-22

- Initial creation
- Gap 1 closed. Owner decision: only the newest committed turn is answered, and its reply covers the older ones. If it is handed off or not caught, only that line is spoken; the older turn stays in the chat.
- Gap 3 closed: a reply is tied to the card that was live when the server asked for it.
- Late transcripts closed: only a turn begun after the read-back's `response.done` arms `confirm_card`, by commit order.
- Gap 2: OpenAI's server-events reference marks both events "WebRTC/SIP only", and the server-controls guide does not list what the sideband gets. Owner decision: document the limit, no paid call now. Marked `human_led` for that call.
- Owner decision (rules 1 and 2): the newest turn's reply waits for every older check, and a turn with no transcript in 4 s is not caught. Both written and tested. Left open: gap 2 (heard, not generated), which needs the paid call.

### 2026-12-23

- Found in review: a turn handed off or not caught kept its audio in the model's conversation, so a later reply could answer it out loud (the sentence screen still applied). Owner decision: delete it. Each such turn is now deleted with `conversation.item.delete` when it is handed off, not caught, failed or timed out. Ordinary turns stay. The first live call should check that the delete lands before the next reply.
