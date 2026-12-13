---
title: "Adding a popular pick from meal suggestions is likely refused: it has no ingredients or steps"
status: backlog
priority: medium
created: 2026-12-05
updated: 2026-12-13
assignee:
labels: [deferred, client, server]
github_issue:
---

# Adding a popular pick from meal suggestions is likely refused: it has no ingredients or steps

## Summary

In the phone's Suggest a meal sheet, tapping a "popular pick" probably ends in "Couldn't add the suggestion to your plan". Found by reading the code while building the web planner's slice S4; **not reproduced on a device or against a server.** Reproduce first.

## Background

`MealSuggestionsModal.tsx` turns a `PopularPick` into a `MealSuggestion` with `ingredients: []` and `instructions: []` and hands it to `usePlanSuggestFlow`, which adds it with `suggestionToPlanItem` (`sourceType: "ai_suggestion"`) as an inline recipe on `POST /api/meal-plan/items`.

That route runs `prepareMealPlanRecipe`, which calls `validateRecipeQuality` (`server/lib/recipe-validation.ts`). Only `quick_entry` is excused; any other source with no ingredient and no instruction step is refused ("Recipe must have at least one ingredient or one instruction step"), a 400.

The web planner (S4) does not draw popular picks for this reason.

## Acceptance Criteria

- [ ] Reproduced (or shown not to happen) with a route test: an inline `ai_suggestion` recipe with empty ingredients and instructions on `POST /api/meal-plan/items`.
- [ ] If it does fail: a popular pick can be added from the phone's sheet (decide where: send the pick's real recipe, or excuse this case on the server).
- [ ] If fixed, the web planner may draw popular picks too (`web/src/components/PlannerAddFlows.tsx`).

## Updates

### 2026-12-05

- Filed from the web planner S4 build. Claim rests on code reading only.

### 2026-12-13

- Owner decision (triage): if the route test reproduces the refusal, **send the real recipe**. The
  popular-picks query (`getPopularPicksByMealType`, `server/storage/meal-plan-analytics.ts`) also
  returns the ingredients and instructions of one saved `ai_suggestion` copy of each pick (e.g. the
  newest), and the phone's `PopularPickCard` passes them through instead of `[]`. Do not excuse
  empty recipes on the server, and do not hide the section. These are AI-made suggestions, not
  recipes people wrote; return only ingredients and steps (no user ids or other row fields).
- With that, the web planner may draw popular picks too (third criterion).
