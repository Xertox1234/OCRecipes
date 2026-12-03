---
title: "Announce notebook date changes and in-place state swaps"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Announce notebook date changes and in-place state swaps

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

Silent changes: `client/screens/NotebookEntryScreen.tsx` follow-up date steps (~:500-545); `client/components/coach/ReportReplyButton.tsx` reasons menu (:88-100); `client/components/coach/blocks/write-cards/PlanWriteCard.tsx` Swap has no expanded state (:201-208); `client/components/coach/OpeningBrief.tsx` "Not today" (:74-77); `client/screens/NotebookScreen.tsx` Yes/Remove (~:128-153, Remove has no undo); `client/screens/WeeklyReportScreen.tsx` / `client/screens/WeeklyReportsScreen.tsx` load errors (~:169-203 / 144-160). Line numbers from 2026-11-21; several files changed since, so re-find each site.

## Acceptance Criteria

- [x] Each change is announced (or exposed as state, e.g. expanded / accessibilityValue)
- [x] Tests for each

## Implementation Notes

Use the existing announce helpers (`AccessibilityInfo.announceForAccessibility` wrappers already in the client) or expose state (`accessibilityState.expanded`, `accessibilityValue`) where the change is a state flip. Adding an undo to Remove is out of scope (announce only). Files: the seven listed above and their tests. Review: mobile-reviewer.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-01

- Triage: full paths and Implementation Notes added (was 'Files as listed'). Shares `NotebookScreen`, `NotebookEntryScreen` and `WeeklyReportsScreen` with other todos; full paths let `/todo` run them one after another instead of side by side.

### 2026-12-03

- Re-found all seven sites on current main. PlanWriteCard Swap already exposes `expanded` (PlanWriteCard.test.tsx:77-83) and the WeeklyReportsScreen settings error already uses InlineError: both left alone.
- Announced (ungated, no live region): follow-up date steps/quick picks/Clear (NotebookEntryScreen), reasons menu open/cancel (ReportReplyButton), "Not today" (OpeningBrief), Yes/Remove on success (NotebookScreen).
- Load errors in WeeklyReportScreen and the WeeklyReportsScreen list now use InlineError (alert + announce; now error-coloured).
- Criterion 1 evidence: tests added in the six co-named test files.
- Criterion 2 evidence: not heard on VoiceOver or TalkBack; Remove still has no undo (out of scope).
