---
title: "An Undo that restores rows under ids the client sends back lets anyone claim freed ids — sign the removed ids and restore only with the receipt"
track: bug
category: logic-errors
tags: [security, api, database, undo, idor, hmac]
module: server
applies_to: ["server/routes/**/*.ts", "server/storage/**/*.ts", "server/lib/**/*.ts"]
symptoms: ["a restore route takes ids from the request body and inserts rows with those ids", "the only id check on restore is 'not already taken'", "a deleted row's id can be re-used by a different user's restore request", "Undo state lives on the phone, not in a server-side record"]
created: 2026-12-15
severity: medium
---

# Restoring under client-held ids needs a signed receipt

## Problem

Grocery slice 2 (PR #2358) keeps original ids on Undo, as the pantry-card
lesson asks. Unlike the pantry card, the Undo state lives on the phone: remove
returns the deleted rows, and Undo posts them back. The first version of
`POST …/items/restore` accepted any ids that weren't taken. Another signed-in
user could post a freed id (ids are sequential, so they are easy to guess)
and take it on their own list first. The real owner's Undo then found the id
taken and silently skipped the row. A user could also restore ids they never
removed.

## Symptoms

- The restore body carries `id` per row, and the server's only guards are
  ownership of the target list and `onConflictDoNothing`.
- No server record links "this user removed these ids" to the restore call.

## Root Cause

"Restore the original id" is correct for identity (see the pantry doc below).
But when the server keeps no record of the removal, the id in the request is
a claim nobody has checked. The list-ownership check proves the target list is
yours. It doesn't prove the rows were.

## Solution

Sign what was removed, and restore only with that signature:

- Remove and clear return `{ items, receipt }`. The receipt is
  `HMAC-SHA256(subkey, "userId:listId:sortedIds")`. The subkey comes from
  `JWT_SECRET` with its own domain label, so this HMAC never shares a key with
  JWT signing (`server/lib/grocery-undo-receipt.ts`).
- Restore validates `receipt: z.string().length(64)` and recomputes the HMAC
  over the posted ids. It compares with `timingSafeEqual` after a length
  check, and answers 403 `UNDO_EXPIRED` on a mismatch.
- A second guard: accept only ids the sequence has already handed out
  (`id <=` the sequence's `last_value`, minus one when `is_called` is false;
  not `currval`, which needs a `nextval` in this session), so a valid receipt
  still can't plant a future id.
- Insert with the explicit id, `onConflictDoNothing`, under the same list lock
  and item cap as any add.

There is no expiry because the Undo has no timer (owner ruling 2026-11-22).
The receipt only ever puts the user's own rows back on the user's own list.

## Prevention

- Any restore, replay or "put back" that takes ids from a request needs proof
  that the server issued them to this user: a signed receipt, or a
  server-side tombstone keyed by user.
- Sign every field the restore trusts for identity (user, list, the sorted
  ids). Fields the server re-validates anyway (name, category) can stay
  unsigned. The route still maps an unknown category to `other`.

## Related Files

- `server/lib/grocery-undo-receipt.ts` — sign / match
- `server/routes/grocery-items.ts` — remove, clear, restore
- `server/storage/grocery-list-removals.ts` — `restoreGroceryListItemsForUser`
- `server/routes/__tests__/grocery-items.test.ts` — no receipt → 400; another user's or other ids → 403

## See Also

- [Undo re-inserting under new ids breaks a second apply](undo-reinserting-under-new-ids-breaks-a-second-apply-2026-11-16.md) — why the ids are kept at all; there the ids come from a server record
