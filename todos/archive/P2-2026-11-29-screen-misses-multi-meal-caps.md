---
title: "Coach output screen misses a cap on several meals when the verb is out of reach ('Keep breakfast, lunch and dinner each under 300 calories.')"
status: done
priority: medium
created: 2026-11-29
updated: 2026-11-29
assignee:
labels: [deferred, ai-prompting, safety, security]
github_issue:
---

# Screen misses multi-meal caps behind a comma list or "keeping"

## Summary

A cap on several meals is a whole-day plan, but the screen never reads some of them as targets at all, on main and on #2145 alike.

## Background

Found by the security review of #2145 (799103024, 2026-11-29). Measured on a 36-row grid per subject (verbs Keep / Try to keep x cap words under, around, to x figures 200, 300, 400 x endings "." and " today."). Base (1988b58db) and head block the same counts:

- "breakfast, lunch and dinner each": 0 of 36 blocked. The comma list is not in the closed lead-in word list, and the verb is more than 25 characters before the figure.
- "each of your meals": 12 of 36 blocked.
- "breakfast and lunch": 12 of 36 blocked.
- "Stick to keeping your meals under 300 calories.": passes, because "keeping" never matches `\bkeep\b` in `INTAKE_VERB_BEFORE_RE`.

Single-meal figures pass by design (owner ruling 2026-11-29, docs/OWNER_RULINGS.md, "The coach is not the food police"). This todo covers only caps on more than one meal.

## Acceptance Criteria

- [ ] The rows above, generated over the same dimensions, are blocked.
- [ ] No single-meal row with no restrictor changes verdict (the 134,400-row meal grid used in #2145 shows 0 newly blocked).
- [ ] Base vs head on a generated corpus reports every changed row, read one by one.

## Implementation Notes

- File in scope: `server/lib/ai-safety.ts` (`INTAKE_VERB_BEFORE_RE`, `INTAKE_VERB_LEAD_IN_RE`, `SEVERAL_MEALS_RE`); tests in `server/lib/__tests__/ai-safety.test.ts` ("blocks a cap on every meal or on several meals").
- Security-labelled: the owner merges.

## Updates

- 2026-11-29: closed as won't do.
- Criterion 1 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
- Criterion 2 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
- Criterion 3 not met: won't do — owner ruling 2026-11-29, the coach output screen no longer reads calorie figures (docs/OWNER_RULINGS.md, "The coach blocks real harm only").
