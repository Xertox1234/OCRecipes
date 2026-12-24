---
title: "Cap remembered grocery amounts per user"
status: done
priority: low
created: 2026-12-15
updated: 2026-12-24
assignee:
labels: [deferred, database]
github_issue:
---

# Cap remembered grocery amounts per user

## Summary

`user_grocery_defaults` (migration 0055, grocery slice 3a) has no row limit per user. Give it one, as the other per-user grocery data has.

## Background

Found by `/code-review medium` on the grocery amounts PR (slice 3a, 2026-12-15). It was deferred because it needs its own small design for what to drop. Each `PUT …/items/:itemId` with `remember: true` on a differently named item adds a row, and deleting the item leaves the row behind. A script working within `crudRateLimit` could grow the table without bound, and every row is carried in that user's data export. Grocery list items are capped at 500 per list (`MAX_GROCERY_LIST_ITEMS`, security audit 2026-11-18, C2). The remembered amounts have no such cap.

## Acceptance Criteria

- [x] A user can hold at most N remembered amounts. N is a named constant in `shared/constants/grocery.ts`.
- [x] Saving one past the cap drops the least recently updated row (by `updated_at`) in the same transaction as the upsert. It does not refuse the save: the picker must keep working.
- [x] A real-Postgres storage test fills to the cap, saves one more, and checks the oldest row is gone and the new one is kept.

## Implementation Notes

- The write is the `onConflictDoUpdate` in `updateGroceryListItemAmountForUser`, `server/storage/grocery-list-amounts.ts`.
- Take a per-user advisory lock before count-then-delete, or two saves at once can both go past the cap (`docs/rules/database.md`).

## Scope Contract

- `server/storage/grocery-list-amounts.ts`
- `server/storage/__tests__/grocery-list-amounts.concurrent.test.ts`
- `shared/constants/grocery.ts`

## Updates

### 2026-12-24

- Cap set to 500 (`MAX_REMEMBERED_GROCERY_AMOUNTS`), matching the grocery list item cap. The todo gave no value, so this is the implementer's pick.
