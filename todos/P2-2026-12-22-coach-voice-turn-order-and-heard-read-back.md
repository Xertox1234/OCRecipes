---
title: "Coach voice: gate a turn's own reply on newer turns, and arm confirm_card on heard audio"
status: backlog
priority: medium
created: 2026-12-22
updated: 2026-12-22
assignee:
labels: [deferred, security, ai-coach]
github_issue:
---

# Coach voice: gate a turn's own reply on newer turns, and arm confirm_card on heard audio

## Summary

Two gaps left in `server/services/realtime-voice/` after PR #2437. Close both before `REALTIME_VOICE_ENABLED` goes on. No user is affected while it is off.

## Background

Found by the reviewers of #2437. Both were there before that PR. The first needs a design choice, and the second needs a fact about the live API that no recorded frame in the repo shows.

1. **A turn's own reply ignores newer turns.** `handleUserTranscript` (`user-turn.ts`) calls `session.requestReply()` once the turn's line is stored. If the user has already committed a newer turn that is unchecked or was handed off, the model hears that audio too and can answer it. #2437 gated only a tool's follow-up reply (`mayFollowUp` in `user-turn-state.ts`).
2. **"Read back" means generated, not heard.** `backstopAtDone` (`backstop.ts`) arms `confirm_card` at a completed `response.done`. The phone may still be playing the audio, so a user who talks over the end of the read-back still counts as having answered "Save it?".

## Acceptance Criteria

- [ ] Turn A passes the check, and turn B (a safety topic) is committed before A's line is stored: no model reply is requested that could answer B.
- [ ] When B turns out to be ordinary, the user still gets a reply. When B is handed off, what happens to A's answer is decided and tested.
- [ ] Two ordinary turns in quick succession never leave the call silent.
- [ ] It is known whether the server's sideband socket receives `output_audio_buffer.stopped` and `output_audio_buffer.cleared`, with a source or a recorded frame.
- [ ] If it does, a user turn that starts before the read-back's audio has finished does not arm `confirm_card`. If it does not, that limit is written down in `voice-card-state.ts`.
- [ ] The safety classifier blocks nothing it did not block before.

## Implementation Notes

- For 1, the order of turns is already kept in `user-turn-state.ts`. Simplest candidate: skip A's reply when a newer turn is waiting, and let that turn's own reply cover both.
- For 2, `scripts/realtime-sideband-test.mjs` sees `output_audio_buffer.stopped` on the phone's data channel (`dc1`), not on the sideband. Running that script is a paid realtime call: ask the owner first.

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
