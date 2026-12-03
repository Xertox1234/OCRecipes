---
title: "Stop switch rows from reading their label twice"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Stop switch rows from reading their label twice

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

`client/components/profile/InlineSettings.tsx` (~:86-111, "Plan for my family") and `client/screens/WeeklyReportsScreen.tsx:67-102`: the visible label text is its own stop next to a Switch with the same accessibilityLabel; the weekly push switch's disabled reason lives only in the hint.

## Acceptance Criteria

- [x] One focus stop per switch row, carrying label, state and any disabled reason
- [x] Tapping the row text toggles, or the text is hidden

## Implementation Notes

Make the whole row the one accessible element (`accessible` + `accessibilityRole="switch"` + `accessibilityState={{ checked, disabled }}` on the row, label text inside, Switch itself hidden from accessibility) or hide the separate text; move the weekly push switch's disabled reason into the label or value, not only the hint. Files: `client/components/profile/InlineSettings.tsx`, `client/screens/WeeklyReportsScreen.tsx`, their tests under `client/components/__tests__/` and `client/screens/__tests__/`. Review: mobile-reviewer.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-01

- Triage: Implementation Notes expanded (was 'Files as listed, tests').

### 2026-12-02

- Criterion 1 evidence: `WeeklyReportsScreen.test.tsx` "gives each switch row one screen-reader stop" and "says why the push switch is off-limits" (reason in the label); `InlineSettings.test.tsx` "hides the visible label from screen readers so the row has one stop"
- Criterion 2 evidence: took the "text is hidden" branch (row-level `switch` role on a non-Pressable is barred by docs/rules/accessibility.md); same tests
- Not verified on a device: VoiceOver/TalkBack stop count (jsdom cannot prove it)
- Same double-read remains on `client/screens/CoachRemindersScreen.tsx` (out of scope)
