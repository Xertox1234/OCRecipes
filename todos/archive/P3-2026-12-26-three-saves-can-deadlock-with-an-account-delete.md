---
title: "Three saves can deadlock with an account delete at the same moment"
status: done
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, database]
github_issue:
---

# Three saves can deadlock with an account delete at the same moment

## Summary

Three saves lock one of the user's rows and then insert another row for the same user, so an account delete at that moment can deadlock with them. Found by reading the code, not reproduced.

## Background

The Coach's saves had this fault and now take the user's row first with `holdUser` (`server/storage/helpers.ts`). See `docs/solutions/logic-errors/locking-the-profile-before-the-user-row-deadlocks-an-account-delete-2026-12-26.md`. Low: it needs the same person to save and delete their account within milliseconds, and Postgres ends one of the two with an error.

## Acceptance Criteria

- [x] `addTickedGroceryItemsToPantry` (`server/storage/pantry.ts`), the change of a planned meal's source (`server/storage/meal-plan-items.ts`) and `createMealPlanConfirmLog` call `holdUser` first.
- [x] Each has a row in `WRITES` in `server/storage/__tests__/user-lock-order.concurrent.test.ts` that failed before the change.

## Implementation Notes

- Check that nothing later in those transactions asks for `FOR UPDATE` on the users row.

## Updates

### 2026-12-26

- Filed from the review of PR 2589.
- Done, with four more saves that had the same order: `addMealPlanItem`, `addGroceryItemToPantryAtomically`, `updateGroceryListItemAmountForUser` and starring a personal recipe.
