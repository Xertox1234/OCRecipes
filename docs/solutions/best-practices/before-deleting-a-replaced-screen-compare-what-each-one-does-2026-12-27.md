---
title: "Before deleting a replaced screen, compare what each one does, not which files are still imported"
track: knowledge
category: best-practices
module: client
tags: [react-native, accessibility, hooks, refactoring, dead-code]
applies_to: ["client/screens/**/*.tsx", "client/navigation/**/*.tsx", "client/components/coach/**/*.tsx"]
created: 2026-12-27
---

# Before deleting a replaced screen, compare what each one does, not which files are still imported

## When this applies

A new screen has taken over and the old one is about to go.

## Why

An import check says what *can* be deleted. It cannot say what the user loses. When the old Coach was removed, the import list was clean, and reading the old screen from top to bottom against the new one still found missing: the words for the step the Coach is on, screen reader announcements while waiting, the wait for the microphone before opening the scanner, the buzz on Send, and the late look for a photo's answer. The only way to delete the Coach chat was on a list that went too.

## Examples

Read the old screen from the first line to the last. For each item name the new place, or ask the owner:

1. **Behaviour**: effects, announcements, haptics, focus, timeouts, retries, what happens on leaving.
2. **Route params**: every param other screens hand to the old route. The new screen must read all of them, once each.
3. **Actions that lived only on a list or menu**: delete, rename, report.
4. **Marks drawn on something that goes**: the unread dots were on the tab bar.
5. **Helpers and data fields with no reader any more.** Often a sign of a lost behaviour rather than dead code: find out which before proposing to delete.
6. **Tests of the old layout**: rewrite them against the layout in use before removing the old branch, or the coverage goes with it.
7. **Rules keyed by file name**: a styled element that moves needs its entry in the guard's list moved too.
8. **Comments**, and claims copied with the code. A copied "this is announced by…" can be false in the new screen.

Show the owner the delete list, with what replaces each item, before deleting. A yes covers that list only.

## Exceptions

Something left out on purpose is fine. Write it down as such, so it is not taken for an accident later.

## Related Files

- `client/screens/CoachHomeScreen.tsx`
- `client/constants/__tests__/status-text-colour-guard.test.ts` — a rule keyed by file name

## See Also

- [A replacement must accept everything its predecessors accepted](../conventions/replacement-must-accept-predecessor-inputs-2026-07-30.md) — the same rule for parsers
- [Removing an async switch moves its effect to mount](../logic-errors/removing-an-async-switch-moves-its-effect-to-mount-and-the-jump-is-lost-2026-12-27.md)
- [Dead-guard removal must audit state cleanup](../conventions/dead-guard-removal-must-audit-state-cleanup-side-effects-2026-06-03.md)
