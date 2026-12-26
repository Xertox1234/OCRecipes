---
title: "When a save gets no answer, say it is unknown and read again: a dropped connection or a 502 does not mean nothing changed"
track: knowledge
category: conventions
module: client
tags: [client-state, react-native, hooks, error-handling, coach]
applies_to: ["client/components/coach/blocks/write-cards/**/*.tsx", "client/hooks/**/*.ts"]
created: 2026-12-26
---

# When a save gets no answer, say it is unknown and read again: a dropped connection or a 502 does not mean nothing changed
## Rule

Treat a write as failed only when the server refused it (4xx). After a dropped connection, a timeout, or a 502, 503 or 504, the result is unknown. Do not say "nothing was saved", and do not offer a fresh Save until the server was read again.

## Why

The request can finish on the server after the connection is gone. "Not saved, try again" then logs a meal twice.

`apiRequest` never throws an offline error of its own, so a network failure and a lost answer look the same to the caller.

## Examples

`WriteCard.tsx` keeps `unsure`: what the card said when the save failed. It is cleared only once the chat was really read again.

- Drop what the phone remembers only after that read. A refresh that never rejects must report whether it read anything.
- Notice an identical answer through query-cache events. The reread keeps the same object, so comparing data shows nothing.
- An Undo refused with "not saved" means the Undo already happened.
- An Undo clears the earlier save's error too.
- An Undo that deletes a whole thing first checks that nobody changed it since.
- A general error sentence must not name a cause it does not know.

## Exceptions

A write the server deduplicates by a client key can simply be sent again.

## Related Files

- `client/components/coach/blocks/write-cards/WriteCard.tsx`
- `client/components/coach/blocks/write-cards/write-card-session.ts`
