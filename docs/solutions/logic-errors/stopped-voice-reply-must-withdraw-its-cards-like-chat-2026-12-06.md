---
title: "A second Coach surface must mirror the first's safety-override rules: a reply the screen stopped withdraws its cards, and a handed-off question is kept, not deleted"
track: bug
category: logic-errors
module: server
severity: medium
tags: [ai-prompting, ai-safety, architecture, realtime, write-cards, parity]
applies_to: ["server/services/realtime-voice/**/*.ts", "server/services/coach-pro-chat/**/*.ts"]
symptoms: [A reply cut off by the safety screen still stores the write card it made and leaves it live and saveable, A tool call arriving after the reply was stopped still creates a card row, The user's line is deleted at the hand-off on the promise that the phone will re-post it, and is lost if the call ends first]
created: 2026-12-06
---

# A second Coach surface must mirror the first's safety-override rules

## Problem

The written Coach drops cards from a reply the safety check replaced (`finalize-turn.ts`: "the card
would sit under the safety message, offering what it withdrew"). The voice path, built later, did
not: when the sentence backstop cancelled an unsafe spoken reply, the card that reply's tool had
already created stayed live, was stored under the reply's safe text, blocked later proposals and
could still be confirmed by voice. Separately, the voice path deleted the user's stored line at the
hand-off so the phone's re-post would not duplicate it — if the user hung up first, the question
vanished.

## Root Cause

The safety rules lived in the first surface's code, not in a shared contract, so the second surface
re-implemented the flow and missed one. And "delete now, someone re-adds later" spans two parties; if
the second step never happens, data is lost.

## Solution

- When the backstop stops a response: refuse card creation for its later tool calls (an `{error}`
  output, no row); withdraw cards it already made through the chat's own `withdrawWriteCard`
  (owner-scoped); drop their blocks from the record; clear the live card.
- Keep the handed-off user line and send its id (`ocr_message_id`) with the hand-off, so the phone
  asks the written Coach to answer that line instead of re-posting it. Worst case becomes a
  duplicate, not a loss.

## Prevention

When adding a second surface for an AI flow, list the first surface's override/withdraw behaviours
and test each one on the new surface. Prefer marking over deleting when another party is expected to
finish the job.

## Related Files

- `server/services/realtime-voice/backstop.ts`
- `server/services/realtime-voice/voice-tools.ts`
- `server/services/coach-pro-chat/finalize-turn.ts` — the rule the voice path mirrors

## See Also

- [voice-save-consent-must-follow-the-finished-read-back](voice-save-consent-must-follow-the-finished-read-back-2026-12-06.md)
- [../conventions/premium-gate-parity-expensive-ai-paths-2026-05-13.md](../conventions/premium-gate-parity-expensive-ai-paths-2026-05-13.md) — the same parity failure for premium gates
