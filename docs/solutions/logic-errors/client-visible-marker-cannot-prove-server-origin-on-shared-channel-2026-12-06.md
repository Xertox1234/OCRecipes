---
title: "A fixed marker the client can see cannot prove a request came from the server on a shared channel — record each request server-side and judge events by content, not by count"
track: bug
category: logic-errors
module: server
severity: high
tags: [security, architecture, realtime, sideband, tamper-guard, nonce, ai-safety]
applies_to: ["server/services/realtime-voice/**/*.ts"]
symptoms: [A guard accepts a provider event because its echoed metadata carries a constant like origin "server", The client receives every server-originated event on its own channel so it can read and copy the constant, A request kind read from echoed metadata (scripted vs model reply) decides whether a safety screen runs, A tamper check counts events (the second settings update is tamper) on an unverified assumption about what the first one is, An item filter flags only the item shapes someone thought of and passes others (assistant text or a function_call_output the server never sent)]
created: 2026-12-06
---

# A fixed marker the client can see cannot prove a request came from the server on a shared channel

## Problem

In V3 realtime voice the phone and the server share one OpenAI Realtime session: the phone holds the
WebRTC data channel, the server holds a sideband WebSocket. The server must reject replies the phone
asks for (they would skip the server's user-turn safety check). The first guard accepted any
`response.created` whose `metadata.ocr_origin === "server"`, and decided whether a reply was a
scripted line (not screened) from `metadata.ocr_kind`. Both values come back in events the phone
also receives, so a modified client could send its own `response.create` with that metadata and
its own instructions: the guard passed it, the backstop treated it as scripted and never screened
it. A reviewer drove a real `VoiceSession` and measured: the forged reply was not cancelled, not
screened, not hung up; the no-metadata control was.

Two sibling gaps in the same guard: hanging up on the *second* `session.updated` assumed the first
was the call's own setup (never observed), and the added-item filter flagged only user text/image
and system messages, so a phone-added assistant text turn or an invented `function_call_output`
steered the model without ending the call.

## Root Cause

A value the other party can observe is not a credential. On a shared channel, "the event says it is
ours" proves nothing; only the server's own record of what it asked for does. Counting events instead
of checking their content bakes in an ordering assumption nobody verified.

## Solution

- Each server `response.create` carries a one-time random nonce (`crypto.randomUUID()`), recorded
  server-side as `nonce → kind`. At `response.created`, accept only a nonce in the map and delete it;
  missing, unknown or reused → cancel and end the call. The client only ever sees a nonce after it
  has been consumed.
- Whether a reply is scripted (and its kind) comes from that server record, keyed by response id,
  never from echoed metadata.
- Judge `session.updated` by content: compare instructions, tool names and
  `turn_detection.create_response` with the session the server built; any difference is tamper.
- Treat every client-added item the server did not create as tamper: system messages, user
  text/image, assistant text parts, and any `function_call_output` whose `call_id` the server did
  not answer itself.

## Prevention

For any guard on a channel the client can also write to, ask: "could the client produce exactly
this event?" If yes, the guard needs server-held state (a nonce, an id set), not an echoed field.

## Related Files

- `server/services/realtime-voice/voice-session.ts` — nonce map, `isAddedText`, settings digest
- `server/services/realtime-voice/backstop.ts` — scripted kind from the server record

## See Also

- [count-row-from-a-forgeable-stream-can-be-counterfeited](count-row-from-a-forgeable-stream-can-be-counterfeited-2026-09-20.md) — same lesson in a bash pipeline: a check re-derived from the forgeable stream is not independent evidence
- [realtime-conversation-none-does-not-clear-model-context](realtime-conversation-none-does-not-clear-model-context-2026-12-06.md) — the other half of making scripted lines safe to leave unscreened
