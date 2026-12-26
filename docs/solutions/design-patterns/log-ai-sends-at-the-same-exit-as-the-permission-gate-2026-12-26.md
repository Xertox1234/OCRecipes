---
title: "Record what was sent to an AI at the same exit that checks the permission, with the request's own contents"
track: knowledge
category: design-patterns
module: server
tags: [api, security, architecture, ai-prompting, typescript, privacy]
applies_to: ["server/lib/ai-send-log.ts", "server/lib/ai-client.ts", "server/services/**/*.ts", "server/storage/ai-sends.ts"]
created: 2026-12-26
---

# Record what was sent to an AI at the same exit that checks the permission, with the request's own contents
## When this applies

You add an AI feature, or a new way for a request to leave for an AI company. Every one must appear in the user's "What was sent to AI" list.

## Why

A log written by each feature misses the one nobody remembered. The permission gate already sits where every request leaves, so the log belongs there too. A source-scan test keeps it to one sending function.

## Examples

- **Make the declaration a required type.** `AI_SEND_SOURCES` is a `Record` over every feature, so a new one does not compile until it says what it sends.
- **Pass the contents with the request.** `{ logged: { sent: [...] } }` comes from the code that built the prompt. A worst-case list per feature is wrong once two requests are merged into one entry.
- **One source name per caller.** A shared name hides what each caller really sends.
- **Give background work its own run** (`runForUser`). Otherwise it is filed under the chat turn beside it.
- **Group by an id the server made**, never one the client chose.
- **Merge in one statement.** Requests of one turn can leave together: a unique key with an upsert that joins the lists. `SELECT DISTINCT unnest(...)` loses the order, so sort when showing.
- **Reuse one window.** The number of earlier messages in the log comes from the function that cut them for the request.
- **Show an unknown name as "other"**, so an older app never hides an entry.
- **Promise only what is checked.** The screen must not say "everything".

## Exceptions

Work with no user (scripts, shared recipe pictures) is marked `withoutUser`. Anywhere else a missing user is reported as a fault.

## Related Files

- `server/lib/ai-send-log.ts`
- `server/lib/__tests__/ai-send-log.test.ts`
- `server/storage/ai-sends.ts`

## See Also

- [A scheduled AI call skips the request's permission gate](../logic-errors/scheduled-job-ai-call-bypasses-request-context-ai-sharing-gate-2026-11-10.md)
