---
title: "Older Coach cards lose TalkBack's place when a receipt opens into its card"
status: backlog
priority: medium
created: 2026-12-25
updated: 2026-12-25
assignee:
labels: [deferred, accessibility]
github_issue:
---

# Older Coach cards lose TalkBack's place when a receipt opens into its card

## Summary

Opening a folded Coach card sends screen reader focus to a plain wrapper `View`. TalkBack ignores that kind of target, and the line it was on has just been removed.

## Background

Seen on the Android 16 emulator on 2026-12-25 while checking `ExpandCard`: with TalkBack on, a focus event sent to a non-accessible `View` (`collapsable={false}`) did not move the focus box, and the same event sent to a `Pressable` did. `ExpandCard` is not harmed, because its heading stays. These two are different: the control that was pressed unmounts. They were read in the code, not tried with TalkBack. Deferred because the Coach cards are being rebuilt in another session.

## Acceptance Criteria

- [ ] With TalkBack on, opening a folded card in `CoachCardHost` moves the focus box into the opened card
- [ ] The same for `CoachGeneratedRecipe`
- [ ] VoiceOver still moves into the card in both

## Implementation Notes

- `client/components/coach/CoachCardHost.tsx` (`openedRef`), `client/components/coach/CoachGeneratedRecipe.tsx` (`cardRef`)
- Aim at an accessible element inside the card (its title), not at the wrapper. Making the wrapper itself `accessible` would hide the card's buttons.
- Rule: `docs/solutions/logic-errors/screen-reader-focus-moves-need-the-modal-gone-and-a-real-native-view-2026-12-19.md`
