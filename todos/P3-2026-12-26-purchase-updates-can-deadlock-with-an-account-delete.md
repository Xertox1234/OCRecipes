---
title: "Purchase updates can deadlock with an account delete at the same moment"
status: backlog
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, database, payments]
github_issue:
---

# Purchase updates can deadlock with an account delete at the same moment

## Summary

The purchase, renewal, refund and expiry writes in `server/storage/subscriptions.ts` lock the `transactions` row and then change the user's row. An account delete takes the user's row first and then clears the user on their `transactions` rows. At the same moment the two can deadlock. Found by reading the code, not reproduced.

## Background

The other writes with this order now call `holdUser` first (`server/storage/helpers.ts`; see `docs/solutions/logic-errors/locking-the-profile-before-the-user-row-deadlocks-an-account-delete-2026-12-26.md`). These are left out because the user is only known once the `transactions` row has been read, and because it is payment code. Low: Postgres ends one of the two with an error, and it needs a store notice and an account delete within milliseconds.

## Acceptance Criteria

- [ ] A multi-connection test shows the deadlock for each of the five locks, or shows it cannot happen.
- [ ] Where it can, the write takes the user's row before the `transactions` row, or retries once after a deadlock error.
- [ ] A refund that lands at the same time as a renewal is still never overwritten.

## Implementation Notes

- `holdUser` takes `FOR KEY SHARE`. These writes update the user's row afterwards, so check that two of them at once cannot wait for each other.

## Updates

### 2026-12-26

- Filed after checking every row lock in `server/storage`.
