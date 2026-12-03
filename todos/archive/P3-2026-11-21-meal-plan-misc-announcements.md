---
title: "Meal-plan announcement and label polish"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, accessibility, client]
github_issue:
---

# Meal-plan announcement and label polish

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

From the audit: `client/screens/meal-plan/MealPlanDayScreen.tsx:445-448` audience-change announce is generic and not delayed past the sheet dismiss; `client/screens/meal-plan/MealPlanHomeScreen.tsx:258-261` week arrows announce nothing; `client/screens/meal-plan/MealPlanHomeScreen.tsx:438,449` top-action chip icons not hidden and the pantry badge number duplicates the label on Android; `client/components/coach/blocks/write-cards/GroceryWriteCard.tsx:48` the Add to radiogroup has no label.

## Acceptance Criteria

- [x] Each item above fixed or explicitly declined with a reason
- [x] Tests for the announcements

## Implementation Notes

Line numbers are from 2026-11-21; re-find each site. Announce with the delayed helper used elsewhere for sheet dismisses (`announceTogether` / the existing announce utilities), name the radiogroup with `accessibilityLabel`, and hide decorative chip icons. Files: `client/screens/meal-plan/MealPlanDayScreen.tsx`, `client/screens/meal-plan/MealPlanHomeScreen.tsx`, `client/components/coach/blocks/write-cards/GroceryWriteCard.tsx`, their tests. Review: mobile-reviewer.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-12-01

- Triage: full paths and Implementation Notes added (was 'Files as listed', which `/todo` flags as thin and which hides file overlaps from its scheduler).

### 2026-12-02

- Day screen audience announce now waits 500ms (LOADING_ANNOUNCEMENT_DELAY_MS) past the sheet dismiss; week arrows announce "Week of <date>"; chip icons and the pantry badge are hidden from screen readers.
- GroceryWriteCard radiogroup: declined, already fixed (it carries `accessibilityLabel="Add to"`).
- Criterion 1 evidence: MealPlanDayScreen.test.tsx "announces the audience change only after the sheet has dismissed"; MealPlanHomeScreen.test.tsx "announces the new week when an arrow pages it".
