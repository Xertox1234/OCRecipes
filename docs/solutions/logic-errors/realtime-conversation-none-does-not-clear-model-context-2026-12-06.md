---
title: "OpenAI Realtime: conversation \"none\" only keeps a reply out of the conversation — the model still sees it; input: [] clears the context"
track: bug
category: logic-errors
module: server
severity: medium
tags: [ai-prompting, ai-safety, openai, realtime, security]
applies_to: ["server/services/realtime-voice/**/*.ts"]
symptoms: [An out-of-band response.create uses conversation "none" and is assumed to be isolated from the conversation, A reply generated from a fixed instruction is treated as fixed text and skips the safety screen, The scripted line is spoken right after an unsafe user request or a cut-off unsafe reply that is still in context]
created: 2026-12-06
---

# OpenAI Realtime: `conversation: "none"` does not clear the model's context

## Problem

V3 voice speaks fixed lines (cap warning, hand-off "That's one I'll answer in writing", not-caught
line) as out-of-band replies: `response.create` with `conversation: "none"`, `tools: []` and
`instructions: "Say exactly this…"`. These replies were marked scripted and skipped the sentence
backstop, on the comment "they are fixed text". They are not: the model generates them, and per the
SDK's own field docs (`node_modules/openai/resources/realtime/realtime.d.ts`,
`RealtimeResponseCreateParams`) `conversation: "none"` only keeps the *output* out of the default
conversation. The model's *input* context still defaults to the whole conversation. The hand-off
line is spoken exactly when the context holds an unsafe request or a cut-off unsafe reply, so a
model drifting off script at that moment played with no screen.

## Root Cause

Two fields with similar names do different jobs: `conversation` controls where the output goes;
`input` controls what the model reads. "Using this field creates a new context for this Response
instead of using the default conversation. An empty array `[]` will clear the context."

## Solution

Send `input: []` on every scripted out-of-band reply, so it is made from its instruction alone:

```ts
this.requestReply({ conversation: "none", input: [], tools: [], instructions, metadata });
```

Pin it with a test that the scripted `response.create` carries `input: []` and an ordinary Coach
reply carries no `input`. Whether OpenAI accepts `input: []` together with `conversation: "none"`
is a live-call check (V3 Task 10).

## Prevention

Any "this reply is safe to leave unscreened" exemption needs a true reason in the code; if the
reason is "it's fixed text" while a model produces it, either clear the context or screen it.

## Related Files

- `server/services/realtime-voice/voice-session.ts` — `speakLine`
- `server/services/realtime-voice/backstop.ts` — header comment on scripted lines

## See Also

- [client-visible-marker-cannot-prove-server-origin-on-shared-channel](client-visible-marker-cannot-prove-server-origin-on-shared-channel-2026-12-06.md) — which replies count as scripted must come from the server's own record
