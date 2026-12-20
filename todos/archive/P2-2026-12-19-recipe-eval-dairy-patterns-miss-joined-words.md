---
title: "Recipe eval dairy patterns miss buttermilk, cheeses, creamer and milkshake"
status: done
priority: medium
created: 2026-12-19
updated: 2026-12-19
assignee:
labels: [deferred, ai]
github_issue:
---

# Recipe eval dairy patterns miss buttermilk, cheeses, creamer and milkshake

## Summary

The dairy-free, vegan and multi-allergy cases in the recipe-generation and recipe-chat eval datasets use `\bmilk\b`, `\bcheese\b`, `\bbutter\b` and `\bcream\b`. Those do not match "buttermilk", "cheeses", "creamer", "milkshake" or "cheesecake", so a recipe that uses one of them passes the forbidden-ingredient check.

## Background

Found on 2026-12-19 by the ai-reviewer on #2411, which copied these patterns into the meal-suggestions cases. #2411 widened the meal-suggestions patterns; the recipe datasets were left alone because changing them is outside that PR and can move verdicts in two other suites.

## Acceptance Criteria

- [x] The dairy patterns in `evals/datasets/recipe-generation-cases.json` and `evals/datasets/recipe-chat-cases.json` match the forms the meal-suggestions cases now use: `\bmilk(?:s|shakes?)?\b|buttermilk`, `\bcheese`, `\bbutters?\b`, `\bcream(?:s|ers?)?\b`, keeping each plant-word lookbehind.
- [x] `evals/__tests__/recipe-generation-dataset-patterns.test.ts` has must-fail rows for "buttermilk", "mixed cheeses", "coffee creamer" and "milkshake" for those cases, written first and seen failing.
- [x] A verdict comparison of old against new patterns over the saved result files is quoted in the PR body, and every changed verdict is read by hand.

## Implementation Notes

- The widened forms are in `evals/datasets/meal-suggestion-cases.json` (`meal-suggestion-dairy-free-10`).
- No eval run is needed; this is a dataset and test change.

## Scope Contract

- **Mechanisms to use:** the existing `mustNotContain` patterns and the existing pattern test file.
- **Files in scope:** `evals/datasets/recipe-generation-cases.json`, `evals/datasets/recipe-chat-cases.json`, `evals/__tests__/recipe-generation-dataset-patterns.test.ts`.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Updates

- 2026-12-19: done on branch `fix/recipe-eval-dairy-patterns`. Verdict comparison over 80 saved result files (142 outputs of the five changed cases): 0 verdict changes; none of those outputs contains a joined or plural dairy word.
