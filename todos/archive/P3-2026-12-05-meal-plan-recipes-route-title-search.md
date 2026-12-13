---
title: "GET /api/meal-plan/recipes takes a ?q= title search, so the web planner searches all saved recipes"
status: done
priority: low
created: 2026-12-05
updated: 2026-12-05
assignee:
labels: [deferred, api, web]
github_issue:
---

# GET /api/meal-plan/recipes takes a ?q= title search

## Summary

The web planner's recipe search only looks through the newest 50 saved recipes, because the route
sends those 50 and takes no search word. A `?q=` on the route, passed through to the storage
function that already filters by title, would let the search reach every saved recipe.

## Background

Deferred during the web planner build (slice S3, PR 2260; recorded in
`docs/superpowers/specs/2026-12-02-web-meal-planner-design.md`, "Search looks through what was
loaded"). With more than 50 recipes the pane says so, which is honest, but an older recipe can't
be found. This should have been filed when it was noticed and wasn't. It was found on 2026-12-05 while
listing what is left after S5.

## Acceptance Criteria

- [x] `GET /api/meal-plan/recipes?q=<text>` returns only the caller's live recipes whose title
      contains the text (case-insensitive), newest first, with `total` counting the filtered set.
- [x] `q` is validated (string, trimmed, bounded length); an empty `q` behaves like no `q`.
- [x] Route tests cover: a match older than the newest 50, no match, LIKE wildcards in `q` taken
      literally, and another user's recipe never returned.
- [x] The web planner's recipe picker sends the search word to the server (debounced) instead of
      filtering only the loaded 50, and its "N of M" note stays true.
- [x] `docs/API.md` documents the parameter.

## Implementation Notes

- Storage already supports it: `getUserMealPlanRecipes(userId, limit, offset, titleQuery)` in
  `server/storage/meal-plan-recipes-crud.ts` filters with `ilike` + `escapeLike` before the limit.
- The route is `server/routes/meal-plan.ts` (`app.get("/api/meal-plan/recipes", …)`), which
  currently calls `storage.getUserMealPlanRecipes(req.userId)` with no query.
- Web side: `web/src/lib/planner-data.ts` (recipes query key) and the `RecipePicker` in
  `web/src/components/PlannerAddPane.tsx`; the pure filtering lives in `web/src/lib/planner.ts`
  (`matchingRecipes`).
- The phone does not need to change; the parameter is optional.

## Scope Contract

- **Mechanisms to use:** the existing storage parameter and route helpers; a Zod query schema
  beside the route's others in `server/routes/_meal-plan-schemas.ts`.
- **Files in scope:** `server/routes/meal-plan.ts`, `server/routes/_meal-plan-schemas.ts`,
  `server/routes/__tests__/meal-plan.test.ts`, `web/src/lib/planner-data.ts`,
  `web/src/lib/planner.ts`, `web/src/lib/planner.test.ts`,
  `web/src/components/PlannerAddPane.tsx`, `docs/API.md`.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Risks

- A search request per keystroke: debounce on the web, and keep the route on `crudRateLimit`.

## Updates

### 2026-12-05

- Initial creation (deferred follow-up from the web planner spec).

### 2026-12-13

- Implemented. Criterion 3 evidence: the route tests mock storage, so "a match older than the newest 50", "LIKE wildcards literal" and "another user's recipe" are covered as pass-through (`q` and the caller's id reach `getUserMealPlanRecipes`; escaping and the `userId` filter live in storage, `escapeLike` tested in `server/storage/__tests__/helpers.test.ts`). Criterion 4 evidence: `web/src/lib/planner-data.ts` `useSavedRecipes(search)`, debounced in `PlannerAddPane.tsx`; `recipeCountNote` and `recipesPath` tested in `web/src/lib/planner.test.ts`.
