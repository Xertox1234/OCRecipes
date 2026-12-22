---
title: "Recipe search results are never invalidated after a change"
status: done
priority: low
created: 2026-12-22
updated: 2026-12-22
assignee:
labels: [deferred, client-state]
github_issue:
---

# Recipe search results are never invalidated after a change

## Summary

No pantry, allergy or recipe mutation invalidates `["/api/recipes/search"]`, so a cached search can
be up to 5 minutes out of date after the user changes something it depends on.

## Background

Until 2026-12-22 the recipe browser refetched on every mount by accident
(`staleTime: undefined`), which hid this. It now inherits the app's 5-minute
default, except pantry and "Safe for me" searches, which still refetch on mount
(`client/hooks/useRecipeSearch.ts`). What remains:

- The Discover feed's "From your pantry" row sets its own 5 minutes
  (`DISCOVERY_STALE_TIME_MS`). An empty pantry returns no results, so after the
  first pantry item is added the row can stay hidden until that runs out.
- A created, imported or deleted recipe can be missing from, or linger in, a
  search the user already ran.

Deferred because each invalidation refetches every mounted search (up to three
Discover rows) against the 20/min limit on this endpoint, so where to
invalidate is a choice, not a mechanical edit.

## Acceptance Criteria

- [x] Adding the first pantry item makes the Discover pantry row refetch
- [x] Creating or importing a recipe makes it findable in a search run just before
- [x] The mount-time exception in `useRecipeSearch` is dropped if invalidation covers pantry and allergy changes

## Implementation Notes

Start from the places that already invalidate `["/api/pantry"]` and
`["/api/recipes/browse"]`: `usePantry.ts`, `useReceiptScan.ts`,
`useBatchConfirm.ts`, `useGroceryList.ts`, `useMealPlanRecipes.ts`,
`useMealPlan.ts`, `useInspiredSuggestions.ts` (all in `client/hooks/`) and
`client/lib/write-card-refresh.ts`. Allergy changes go through every write that
invalidates `QUERY_KEYS.dietaryProfile`.

## Risks

- The 20/min search budget, shared with the Discover rows.

## Updates

### 2026-12-22

- Initial creation
- Fixed: each write invalidates only the searches it affects (`RECIPE_SEARCH_KEYS`
  in `client/lib/query-keys.ts`), shown by
  `client/hooks/__tests__/recipe-search-refresh.test.ts`.
- `useInspiredSuggestions` is left out: its recipes are private community
  recipes, which are never in the search index. The app has no recipe delete.
