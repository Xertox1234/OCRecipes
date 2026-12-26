---
title: "Locking user_profiles first and inserting a user-owned row second deadlocks with an account delete"
track: bug
category: logic-errors
module: server
severity: medium
tags: [database, architecture, security, postgres, concurrency]
symptoms: ["deadlock detected when an account is deleted while a background job runs"]
applies_to: ["server/storage/**/*.ts"]
created: 2026-12-26
---

# Locking user_profiles first and inserting a user-owned row second deadlocks with an account delete
## Problem

The day-note writer locked the profile row (`FOR UPDATE`) so that consent could not change under it, then inserted a `chat_day_summaries` row. An account delete at the same moment could deadlock with it.

## Symptoms

- `deadlock detected` when an account is deleted during background work for that user.

## Root Cause

An insert with a foreign key to `users` takes `FOR KEY SHARE` on the user row, although the code never mentions `users`. The writer's real order was profile, then user. A delete takes the user row first and reaches the profile through the cascade.

## Solution

Take the hidden lock openly, and first, with `holdUser` (`server/storage/helpers.ts`):

```ts
await holdUser(tx, userId); // users row, FOR KEY SHARE
const [profile] = await tx.select({ /* … */ }).from(userProfiles)
  .where(eq(userProfiles.userId, userId)).for("update");
```

The order to use is `users`, then the row that is locked, then the inserts. The locked row need not be the profile: the Coach's save cards locked the card row or the chat message first, and had the same fault.

`FOR KEY SHARE` can be held by two transactions at once, so nothing later in them may ask for `FOR UPDATE` on the users row: in a double tap each would wait for the other. `getUserGoals` takes `FOR NO KEY UPDATE`, which is enough to change columns that are no key.

The order is not the same for every row. `deleteUser` changes some rows before the users row: the user's own community recipes and their store purchases. A write to those must not hold the users row first. Starring one's own community recipe did, for one review round, and then the account delete could be the side Postgres ended.

## Prevention

- Read the real delete from the top before choosing an order, and test against it. A test that only does `SELECT … FROM users FOR UPDATE` misses the rows it takes earlier.
- Postgres may end either side of a deadlock, so a race test must check that both finish.
- A change of a row takes a lock too: search for an update followed by an insert, not only for `FOR UPDATE`.
- Before adding a row lock, list the locks taken by foreign keys on the later inserts too.
- An update that must see a claim made by another transaction takes the claim's lock. Without it, "forget all" missed a row that was not committed yet.
- Tie a lock-wait test to its own connection with `pg_blocking_pids`, then swap the order and watch the test fail.

## Related Files

- `server/storage/helpers.ts`, `server/storage/coach-write-cards.ts`, `server/storage/day-notes.ts`
- `server/storage/__tests__/user-lock-order.concurrent.test.ts`
- `server/storage/__tests__/day-notes.concurrent.test.ts`

## See Also

- [A foreign key does not serialize a parent update](foreign-key-does-not-serialize-a-parent-update-and-a-child-insert-2026-11-18.md)
