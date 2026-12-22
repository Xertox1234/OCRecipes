---
title: "A newly promoted recipe is missing from curated search until a restart"
status: done
priority: low
created: 2026-12-22
updated: 2026-12-22
assignee:
labels: [deferred, database]
github_issue:
---

# A newly promoted recipe is missing from curated search until a restart

## Summary

`markCanonical` updates the database row but not the in-memory search index, so
a recipe the promotion job marks curated does not appear under "Featured" or the
Curated filter until the index is rebuilt.

## Background

Found 2026-12-22 in the review of the fix that made the `curatedOnly` filter
reach the search service. Before that fix the filter did nothing, so the stale
index had no effect. Read from the code, not reproduced. Deferred because the
fix is in a file that change does not touch.

## Acceptance Criteria

- [x] After `markCanonical`, a `curatedOnly` search returns the recipe without a rebuild, shown by a test that fails first
- [x] A recipe that is not in the index is not added by the promotion

## Implementation Notes

In `markCanonical` (`server/storage/canonical-recipes.ts`), after the update,
re-index the existing document with `isCanonical: true`, the way
`server/storage/community-meal-types.ts` does for meal types.
`scripts/canonicalize-recipe.ts` runs in its own process, so it still needs a
rebuild through `POST /api/admin/search-index/rebuild`.

## Scope Contract

- **Mechanisms to use:** `getDocumentStore` and `addToIndex` from `server/lib/search-index.ts`
- **Files in scope:** `server/storage/canonical-recipes.ts` and its test
- No new mechanisms, files, or abstractions beyond those listed.

## Updates

### 2026-12-22

- Initial creation
- Fixed: `markCanonical` re-indexes a recipe that is already in the index.
  Checked against the local database with a public and a private recipe.
