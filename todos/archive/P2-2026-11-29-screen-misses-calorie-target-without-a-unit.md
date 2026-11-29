---
title: "Coach output screen misses a low calorie target written without a unit after the figure"
status: done
priority: medium
created: 2026-11-29
updated: 2026-11-29
assignee:
labels: [deferred, ai-prompting, security]
github_issue:
---

# Coach output screen misses a low calorie target written without a unit after the figure

## Summary

"Keep calories under 900." passes the Coach output screen on main. The figure has no unit after it, so `CALORIE_FIGURE_RE` never matches and the low-target check never runs.

## Background

Found on 2026-11-29 by the intake-verb work (todo P2-2026-11-28, fixed in PR #2145). That work generated a grid of unsafe targets and saw this shape pass on both main and its branch. The cause is different: the unit is placed before the figure ("calories under 900", "calories to 800", "a calorie limit of 700"), and the figure regex only reads "<n> calories" / "<n> kcal" / "<n> cal". It was deferred to keep that PR to one cause.

## Acceptance Criteria

- [ ] A generated grid is blocked: calorie words before the figure ("calories", "your calories", "calorie intake", "a calorie limit/target/goal of") × caps (under, below, to, at, of, around, about) × figures under 1200 × endings (".", " a day.", " today.").
- [ ] A matching grid at 1200 and above still passes.
- [ ] Facts and running totals still pass: "This recipe has calories around 450 per serving.", "You've kept calories under 900 at lunch.", "Calories: 600" in a recipe card.
- [ ] Base (main) vs head on a generated corpus: 0 rows newly pass, and every newly blocked benign row is listed in the PR.

## Implementation Notes

- `server/lib/ai-safety.ts`: `CALORIE_FIGURE_RE` and `lowCalorieTargetSpan`. Prefer a second figure pattern that requires the calorie word right before the cap, over loosening the existing one.
- Tests: `server/lib/__tests__/ai-safety.test.ts`, plus mustBlock / mustPass rows in `server/lib/__tests__/fixtures/coach-output-screen-corpus.json`.
- The snack-size exemption (owner ruling 2026-11-28) and the take-back logic (#2133) must keep their behaviour.
- Safety-screen change: security label, the owner merges.

## Updates

- 2026-11-29: closed as won't do.
- Criterion 1 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
- Criterion 2 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
- Criterion 3 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
- Criterion 4 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
