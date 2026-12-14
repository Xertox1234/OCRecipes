<!-- Filename: P3-2026-12-13-meal-planner-follow-ups.md -->

---

title: "Meal planner follow-ups from the 2026-12-13 critique and review"
status: backlog
priority: low
created: 2026-12-13
updated: 2026-12-13
assignee:
labels: [deferred, client]
github_issue:

---

# Meal planner follow-ups from the 2026-12-13 critique and review

## Summary

Low-severity items left over from the meal planner critique and cook run (week grid and day screen) and its code review. None blocks use.

## Background

The 2026-12-13 impeccable critique of the Plan tab scored 26/40; the owner scoped the fix to its P1 and P2 findings. The P3 findings, and the minor `/code-review medium` findings on the resulting PR that were not small enough to fix in place, are collected here.

## Acceptance Criteria

- [ ] Back from the day screen shows the week of the day the user stepped to, not the week they came from (`MealPlanDayScreen` keeps `selectedDate` in local state only; `MealPlanHomeScreen` keeps its own `weekAnchor`).
- [ ] The day screen opens with its planned meals already expanded on the first paint, with no one-frame collapsed flash on mount or on a day step within the same week (`expandedSections` is seeded in an effect).
- [ ] On a grid row whose cells have pictures, the row label lines up with the titles (picture cells draw the title in the bottom overlay; text-only cells and the row label start at the top).
- [ ] The duplicate `testID="meal-plan-home-scroll"` on the day screen's ScrollView gets its own ID (critique F10), with its tests updated.
- [ ] Decide with the owner whether empty grid cells get quieter than planned ones (critique F8) and whether a day header needs a tap cue (F9); dead space under the day list (F11).
- [ ] Check that the last day column's kcal cell (`marginRight: -GRID_COLUMN_GAP` in `WeekGrid.tsx`) stays within the grid's end padding.

## Implementation Notes

- Files: `client/screens/meal-plan/MealPlanDayScreen.tsx`, `client/screens/meal-plan/MealPlanHomeScreen.tsx`, `client/components/meal-plan/WeekGrid.tsx`, `client/components/meal-plan/WeekGridCell.tsx`, their tests.
- Week sync: pass the final date back on Back (navigation param) or move the week anchor to the date on focus.
- First paint: derive the initial expanded set during render from the cached items (lazy initial state keyed by date) instead of an effect.
- Critique snapshot: `.impeccable/critique/2026-12-13T22-27-00Z__client-screens-meal-plan-mealplanhomescreen-tsx.md` in the cook worktree (local only).

## Scope Contract

- **Mechanisms to use:** existing navigation params and component state — nothing new.
- **Files in scope:** the files listed under Implementation Notes.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- F8/F9/F11 need an owner decision first.

## Risks

- The day screen is also being reworked in a separate cook run (2026-12-13); rebase onto it before starting.

## Updates

### 2026-12-13

- Initial creation (deferred from the meal planner cook PR review).
