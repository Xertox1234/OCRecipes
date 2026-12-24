---
title: "Split server/storage/community-recipes.ts: it is over the 500-line limit"
status: done
priority: low
created: 2026-12-23
updated: 2026-12-23
assignee:
labels: [deferred, architecture]
github_issue:
---

# Split server/storage/community-recipes.ts: it is over the 500-line limit

## Summary

`docs/rules/architecture.md` says a storage module over 500 lines must be split by sub-domain. This one reached 511 lines.

## Background

Found in the review of #2487, which added the clean-up of a deleted recipe's "saved" mark. Deferred because another branch (`claude/recipe-takedown-followups`) was changing the same file.

## Acceptance Criteria

- [x] `server/storage/community-recipes.ts` is under 500 lines.
- [x] Callers still go through `storage`; no behaviour changes.
- [x] The existing storage and route tests pass, with only their import paths changed.

## Implementation Notes

Move `deleteCommunityRecipe` and its clean-up of linked rows into a sibling module, exported through `server/storage/community.ts` and `server/storage/index.ts`. `server/storage/user-deletion.ts` repeats part of the same clean-up; sharing it is optional.

## Scope Contract

- `server/storage/community-recipes.ts`
- a new sibling module in `server/storage/`
- `server/storage/community.ts`
- `server/storage/index.ts`
- `server/storage/__tests__/`

## Updates

### 2026-12-24

- `deleteCommunityRecipe` moved unchanged to `server/storage/community-recipe-delete.ts`; `community-recipes.ts` is now 407 lines.
- Criterion 2 evidence: `server/storage/community.ts` re-exports the new module; `server/storage/index.ts` is unchanged; `server/storage/__tests__/community.test.ts` imports `deleteCommunityRecipe` from `../community`.
- Criterion 3 evidence: only the import paths changed in `community-recipes-image-cleanup.test.ts` and `tx-sequential-queries.test.ts`.
