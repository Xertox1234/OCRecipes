---
title: "A job that writes what is missing per day needs a limit, a claim, and a mark on every day it must never write"
track: knowledge
category: design-patterns
module: server
tags: [database, architecture, ai-prompting, api, timezone, background-jobs]
applies_to: ["server/storage/day-notes.ts", "server/services/day-notes/**/*.ts", "server/services/**/*.ts"]
created: 2026-12-26
---

# A job that writes what is missing per day needs a limit, a claim, and a mark on every day it must never write
## When this applies

A background job looks for days without a row and fills them with something paid or private, such as the Coach's notes about past chat days.

## Why

"No row" has several meanings: not reached yet, switched off that day, forgotten by the user, or older than the feature. A job that treats them all as missing writes about days the person asked it to leave alone, or fills in all of history at a price.

## Examples

How `server/storage/day-notes.ts` does it:

1. **Limit it.** Only the newest 3 chat days within 30, and at most 3 per run.
2. **Claim before paying.** Insert a `writing` row first, so two phones do not pay for one day and "Forget" finds the row while the note is being written.
3. **One retry without an extra column.** A stale claim is taken over only while `updated_at = created_at`.
4. **Settle every day.** An answered day ends as `ready` or `none`. A forgotten day keeps its row without words, so it is not written again.
5. **Mark the gap when it is switched on.** Days that passed while it was off get a `none` row at that moment. Cover every date that has begun anywhere (UTC+14), because the phone may be in another time zone later. Overwrite unfinished `writing` rows too: `onConflictDoNothing` leaves them open to a takeover.
6. **Read only what is allowed.** Only messages after the current consent and the last "Clear everything".
7. **Never fall back to UTC.** A day settled at the wrong midnight stays wrong. Run only when the `X-Timezone` header equals its parsed zone. This also keeps older apps, which send none, from starting paid work.
8. **Check permission twice**, before the claim and again after the AI answered.

## Exceptions

A job whose result can be recalculated for nothing can use a default zone and correct itself later.

## Related Files

- `server/storage/day-notes.ts`
- `server/services/day-notes/write-day-notes.ts`
- `server/routes/coach-timeline.ts`

## See Also

- [Time zones and day buckets](../conventions/timezone-day-bucketing-threading-2026-06-10.md)
