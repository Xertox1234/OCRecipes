---
title: "Recipe search: the Difficulty filter never matches a recipe"
status: done
priority: medium
created: 2026-12-22
updated: 2026-12-22
assignee:
labels: [deferred, api]
github_issue:
---

# Recipe search: the Difficulty filter never matches a recipe

## Summary

Every Difficulty chip in the recipe browser returns no recipes, because the
filter compares a lowercase value with a capitalised one.

## Background

Found 2026-12-22 while fixing the curated and pantry filters, and outside that
task's scope. Confirmed on a local server: `difficulty=medium` returned 0
recipes although the database holds recipes stored as `Medium`.

- `client/components/meal-plan/RecipeFilterBar.tsx` sends `d.toLowerCase()`.
- `searchQuerySchema` (`shared/schemas/recipe.ts`) accepts only `easy`,
  `medium`, `hard`.
- Stored recipes hold `Easy` / `Medium` / `Hard` (every generator's schema, and
  the local dev database).
- `server/services/recipe-search.ts` tests `r.difficulty === difficulty`.

The existing service test passes a capitalised value, which the route rejects,
so it does not catch this.

## Acceptance Criteria

- [x] A service test with `difficulty: "medium"` finds a recipe stored as `Medium`, and fails before the fix
- [x] The comparison ignores case, as the cuisine, diet and meal type filters already do

## Implementation Notes

Lowercase both sides in the difficulty predicate in
`server/services/recipe-search.ts`.

## Scope Contract

- **Mechanisms to use:** the lowercase comparison the neighbouring predicates use
- **Files in scope:** `server/services/recipe-search.ts`, `server/services/__tests__/recipe-search.test.ts`
- No new mechanisms, files, or abstractions beyond those listed.

## Updates

### 2026-12-22

- Initial creation
- Fixed: the difficulty predicate lowercases both sides; checked on a local server.
