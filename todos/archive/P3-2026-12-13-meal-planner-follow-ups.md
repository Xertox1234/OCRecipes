<!-- Filename: P3-2026-12-13-meal-planner-follow-ups.md -->

---

title: "Meal planner follow-ups from the 2026-12-13 critique and review"
status: done
priority: low
created: 2026-12-13
updated: 2026-12-15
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

- [x] Back from the day screen shows the week of the day the user stepped to, not the week they came from (`MealPlanDayScreen` keeps `selectedDate` in local state only; `MealPlanHomeScreen` keeps its own `weekAnchor`).
- [x] The day screen opens with its planned meals already expanded on the first paint, with no one-frame collapsed flash on mount or on a day step within the same week (`expandedSections` is seeded in an effect).
- [x] ~~On a grid row whose cells have pictures, the row label lines up with the titles~~ — owner 2026-12-15: leave as is. The overlay's height follows the title, so picture titles in one row start at different heights; no single label position matches them.
- [x] The duplicate `testID="meal-plan-home-scroll"` on the day screen's ScrollView gets its own ID (critique F10), with its tests updated.
- [x] Decided with the owner (2026-12-13): F8 empty cells stay as they are; F9 yes, a small chevron after the date in each day header (done); F11 closed, resolved by F1 and the calorie strip.
- [x] Check that the last day column's kcal cell (`marginRight: -GRID_COLUMN_GAP` in `WeekGrid.tsx`) stays within the grid's end padding.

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

### 2026-12-15

- Done on `fix/meal-planner-follow-ups`: the day screen sets `weekOf` on the MealPlanHome route as the day changes (Back, swipe and Android back all land on that week); open meals are seeded during render, not in an effect; the day ScrollView is `meal-plan-day-scroll`; day headers carry a chevron.
- kcal cell check: `getGridLayout`'s end padding is the gap plus the peek plus the rounding, never under 16pt (existing test "sizes the content so its scroll end is a whole number of columns"), so the last kcal cell's 6pt reach stays inside it.
