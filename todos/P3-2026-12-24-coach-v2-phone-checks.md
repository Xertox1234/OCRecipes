---
title: "Coach v2: two phone checks left over from the audit Low findings"
status: backlog
priority: low
created: 2026-12-24
updated: 2026-12-24
assignee:
labels: [coach, performance, accessibility]
github_issue:
human_led: true
---

# Coach v2: two phone checks left over from the audit Low findings

## Summary

Measure the cost of the card layout animations, and check where screen-reader focus lands
when a Coach card or the side menu opens. Both need a real phone.

## Background

These are L18 and part of the review notes in
`todos/archive/P3-2026-12-19-coach-v2-audit-low-findings.md` (its criteria 12 and 20). Neither
can be settled by reading code or by Vitest.

## Acceptance Criteria

- [ ] L18: on a long chat with many card rows, scrolling and folding a card are checked for dropped frames on a phone. Either a fix ships, or the reason none is needed is written here.
- [ ] With VoiceOver (iPhone) and TalkBack (Android), opening a card and opening the side menu each move focus into what opened. A failure is fixed, or written here with the reason.
- [ ] The message line (Line stage 3, PR 3), on both phones: sent words lift into the chat without a stutter, the `confirm` haptic is felt once, and with VoiceOver and TalkBack the message just appears.

## Implementation Notes

- L18: `client/components/coach/CoachCardHost.tsx` and `client/components/kit/Morph.tsx`. Every card
  slot in every mounted row registers a layout animation. The wrapper has to stay mounted for a card
  to fold without remounting.
- Focus moves are in `client/lib/a11y-focus.ts`. See
  `docs/solutions/logic-errors/screen-reader-focus-moves-need-the-modal-gone-and-a-real-native-view-2026-12-19.md`.

## Dependencies

- A phone with a current build (both platforms for the screen-reader check).

## Risks

- A simulator does not show either problem reliably.

## Updates

### 2026-12-24

- Initial creation, from the two criteria the audit Low findings run could not check.

### 2026-12-27

- Added the message line. Seen in the iPhone simulator and the Android emulator only, neither of which has haptics.
