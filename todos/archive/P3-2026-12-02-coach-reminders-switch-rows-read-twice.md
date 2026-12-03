---
title: "Stop the Coach reminders switch rows from reading their label twice"
status: done
priority: low
created: 2026-12-02
updated: 2026-12-03
assignee:
labels: [deferred, accessibility, client]
github_issue:
blocked_until: 2026-12-09
blocked_reason: "The pattern to follow is in PR #2202, open and waiting on a screen-reader check. Re-check that #2202 merged before starting; if not, move the date."
---

# Stop the Coach reminders switch rows from reading their label twice

## Summary

The same double read that PR #2202 fixes on two other screens remains on the Coach reminders screen. Found by the executor of `todos/P3-2026-11-21-switch-rows-read-twice.md` (archived by #2202) and left out because the file was outside that todo's scope. #2202 is open as of 2026-12-02.

## Background

`client/screens/CoachRemindersScreen.tsx` (~:199-213): each row shows the label and description as visible text, next to a `Switch` whose `accessibilityLabel` is the same label and whose `accessibilityHint` is the same description. A screen reader stops on the text and then on the switch, and reads the label both times. Deferred from the `/todo` run of 2026-12-02 because it is a third screen, not one of the two files that todo named.

## Acceptance Criteria

- [x] One focus stop per reminder row, carrying label, state and description
- [x] A test asserts the visible text is hidden from screen readers (or the row is the single accessible element)

## Implementation Notes

Follow what PR #2202 does in `client/components/profile/InlineSettings.tsx` and `client/screens/WeeklyReportsScreen.tsx`, and the solution `docs/solutions/design-patterns/accessible-row-with-nested-control-uses-an-accessibility-action-2026-11-21.md`: hide the visible text from accessibility (`accessibilityElementsHidden` + `importantForAccessibility="no-hide-descendants"`) and keep the `Switch` as the control. `docs/rules/accessibility.md` bars `role="switch"` on a non-Pressable row View; the comment at ~:196 records why. Note the cost #2202 accepts: a description that lives only in the hint is not read when hints are off; decide here whether the description belongs in the label. Files: `client/screens/CoachRemindersScreen.tsx`, `client/screens/__tests__/CoachRemindersScreen.test.tsx`. Review: mobile-reviewer.

## Updates

### 2026-12-02

- Filed from the `/todo` run (deferred finding of PR #2202)

### 2026-12-03

- Run in the owner's session with the date gate overridden by the owner (asked and answered 2026-12-03): PR #2202 merged the same day, which was the only reason for the date.
- Criterion 1 evidence: the label/description View in each row is hidden from accessibility (`accessibilityElementsHidden` + `importantForAccessibility="no-hide-descendants"`), so the `Switch` is the row's only stop; it already carried the label, its state, and the description as the hint.
- Criterion 2 evidence: `CoachRemindersScreen.test.tsx` "gives each reminder row one screen-reader stop".
- Decision asked for in the notes: the description stays in the hint, as in #2202, so the three screens read alike. It is not read when hints are off.
- Nothing was heard on VoiceOver or TalkBack.
