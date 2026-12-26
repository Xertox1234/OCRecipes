---
title: "An optional foreign key still rejects the whole insert when the linked row was deleted a moment earlier"
track: bug
category: logic-errors
module: server
severity: low
tags: [database, architecture, postgres, drizzle]
symptoms: ["Foreign key violation on a nullable column", "Log rows missing for things that were deleted quickly"]
applies_to: ["server/storage/**/*.ts"]
created: 2026-12-26
---

# An optional foreign key still rejects the whole insert when the linked row was deleted a moment earlier
## Problem

An AI-send log entry can link to the chat message it came from. The column is nullable with `ON DELETE SET NULL`, so losing the link looked harmless. If the message was deleted before the entry was written, the insert failed and the entry was lost.

## Symptoms

- A foreign key violation on a column that is allowed to be null.

## Root Cause

`ON DELETE SET NULL` acts on rows that already exist. It does nothing for an insert that arrives later with a dead id.

## Solution

Look the id up inside the insert, and lock it:

```ts
messageId: send.messageId === null
  ? null
  : sql`(SELECT ${chatMessages.id} FROM ${chatMessages}
         WHERE ${chatMessages.id} = ${send.messageId} FOR KEY SHARE)`,
```

A missing row gives null. `FOR KEY SHARE` holds off a delete until this row is in. On a merging upsert, `COALESCE(existing, excluded)` lets a later request fill in a link the first one did not know yet.

## Prevention

- For any write made after the fact (logs, notes, background jobs), test it with the linked row already deleted.
- A side write inside somebody else's transaction needs a savepoint, or its failure rolls back the main write.

## Related Files

- `server/storage/ai-sends.ts`
