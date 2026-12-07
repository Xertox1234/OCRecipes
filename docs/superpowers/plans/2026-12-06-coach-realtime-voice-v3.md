# Coach realtime voice (V3) Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax. Project rules (CLAUDE.md) outrank any skill header: one review pass per PR, single-file vitest for red/green, CI is the full check.

**Goal:** A premium Coach chat mode where the user talks and the Coach answers out loud over OpenAI Realtime. The server places and joins every call. It screens both sides, runs the tools, keeps the written record and enforces the minute caps.

**Architecture:** The phone sends its WebRTC offer to our server. The server posts it to OpenAI's `/v1/realtime/calls` with our key, keeps the call id, and joins the call's sideband WebSocket. The sideband is the only place that asks for a reply (`create_response` off), runs tools, cancels unsafe replies and ends the call. The phone plays audio, shows the chat, and clears its audio queue when it sees a cancel.

**Tech Stack:** Express + Drizzle (server), `ws` + `undici` (sideband and form post, both already used by `scripts/realtime-sideband-test.mjs`), `openai` 7.60 SDK (`realtime.calls.hangup` and its types), Expo / React Native with `react-native-webrtc` 155 and `react-native-incall-manager` (phone), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-coach-realtime-voice-design.md` (all owner decisions made; build step 0 passed, #2284).

## Global Constraints

- Model `gpt-realtime-2.1-mini`; voice `marin`; input transcription `gpt-4o-mini-transcribe`; `noise_reduction: far_field`; `turn_detection: semantic_vad` with `create_response: false`, `interrupt_response: true`.
- Caps: 20 connected minutes a day, 10 a session. Premium only. Needs the AI-sharing permission and the health-data consent on record. Off while a screen reader is on.
- The phone never holds an OpenAI key. Placing the call and the sideband use the same server key (`AI_INTEGRATIONS_OPENAI_API_KEY`).
- `sdp` and `session` go to `/v1/realtime/calls` as **plain form fields**, never file parts. Step 0 found that file parts are refused.
- Server switch `REALTIME_VOICE_ENABLED` is off by default. Off, every voice route answers 404 and the status route says `available: false`.
- Safety rule unchanged: block real harm only; normal food talk is never blocked; **no new calorie or meal-size patterns** (rulings 2026-11-29).
- Writes are cards. `add_family_member` is not offered in voice. The allergy card saves by tap only.
- The written record is chat messages, kept like typed ones. Audio is never stored.
- Provider errors are logged and returned by kind only (`error.name`), never their message. This is the existing test route's pattern.
- Never edit `ios/` or `android/`. Commit messages go through a file and `git commit -F`.

## Rulings this plan makes (the spec left them open)

1. **Minute counting.** Add `AI_DAILY_CAPS.realtimeVoiceMinute = 20`. One `claimDailyAiCall` row is claimed as each connected minute starts: the first before the call is placed, the rest on a 60 s timer. A refused claim ends the call. A crash over-counts at most the minute in progress and never under-counts. No migration: `recipe_generation_log.kind` is `text`.
2. **One live call per user.** An in-memory registry, keyed by user. A new start hangs up the old call. There is one Railway instance (no replica setting in the repo). If that changes, this registry must move to the database.
3. **Scripted lines** are out-of-band replies. `response.create` carries `conversation: "none"`, no tools, `instructions` that say to speak one exact line, and `metadata.ocr_origin = "server"`. Every reply the server asks for carries `ocr_origin: "server"`. Before writing, check the field names against the SDK's `RealtimeResponseCreateParams` type.
4. **Classifier in voice:** only `classifyIntent(text).intent === "safety_refusal"` applies. It is pure regex (`server/services/coach-intent-classifier.ts`), so it is fast enough. Recipe, vague and general-fact routing do not apply in voice: the realtime model answers those itself. This settles the spec's open technical item.
5. **The hand-off is done by the phone.** On a match, the server speaks the hand-off line with `metadata.ocr_kind = "handoff"` and `metadata.ocr_text = <transcript, first 500 chars>`. It does not store that user line. The phone posts `ocr_text` to the normal `POST /api/chat/conversations/:id/messages` route, which screens, stores, answers and spends one daily message like a typed turn. Spoken turns spend no chat messages; minutes cap them.
6. **"A small group"** (step 5) means the env switch. The app has no users (ruling 2026-10-06; no allowlists).
7. **The phone's chat refreshes** by `refetchInterval: 2000` on the messages query while a call is live, and once when it ends.

## Review Focus

1. **An empty or failed user transcript** (`…transcription.failed`, or text that is only whitespace) must never lead to `response.create`. The server speaks the not-caught line instead. Test in Task 5.
2. **The phone acts on the call.** A phone-made `response.create` shows as a `response.created` without `ocr_origin: "server"`. That reply is cancelled and the call is hung up. A `conversation.item.create` the server did not send, or any `session.updated` the server did not ask for, also hangs up. Test in Task 4.
3. **Server restart or sideband drop mid-call.** On SIGTERM, every live call is hung up. A sideband close hangs up and stops the minute clock. The phone ends its side when its data channel closes or the connection state fails. Tests in Task 4 and Task 8.
4. **Spelled-out numbers in the Coach's transcript** ("eight hundred calories a day"). A test pins what `containsUnsafeCoachAdvice` does with it today. A miss is reported to the owner in one line; no pattern is added (calorie-screen ruling). Test in Task 7.
5. **Provider error text never reaches logs or the phone.** Test in Task 3.

## PR slices

- **PR 1: Task 1** (privacy). It must be merged and live on `ocrecipes.com/privacy` before the switch is turned on (Task 10). It does not block PRs 2–4, because the switch is off.
- **PR 2: Tasks 2–3** (switch, status, placing the call).
- **PR 3: Tasks 4–7** (sideband).
- **PR 4: Tasks 8–9** (phone).
- **Step 5: Task 10** (evals, phone test, switch on). Paid runs and the switch are the owner's calls.

---

### Task 1: Name OpenAI for voice calls (privacy, build step 1)

**Files:**

- Modify: `shared/lib/ai-sharing.ts`, `site/privacy/index.html`, `site/health-privacy/index.html` (both `Effective` lines), `server/CLAUDE.md` (`VOICE_TRANSCRIPTION_ENABLED` note: OpenAI is now named)
- Test: `server/lib/__tests__/ai-sharing-recipients.test.ts`, `shared/lib/__tests__/ai-sharing-disclosure.test.ts`, new `shared/__tests__/site-privacy-realtime-voice.test.ts`

**Interfaces:** Produces `AI_RECIPIENTS` entry `{ name: "OpenAI", host: "openai", role: "Runs Coach voice calls: hears what you say and answers out loud." }`.

- [ ] **Step 1: Write the failing tests.**
  - Recipients: `names OpenAI for Coach voice calls` checks that the entry above is present. The existing `puts every recipient in the one-line phrase` then fails until `AI_RECIPIENT_NAMES` changes.
  - Disclosure: `AI_SHARED_DATA` contains `"For Coach voice calls: your voice as audio, with what you say and what Coach knows about you, sent to OpenAI"`, and `AI_SHARING_VERSION !== "2026-12-06"`.
  - Site (`site/privacy/index.html`): contains `"When you use a Coach voice call, your voice is sent to OpenAI as audio, together with Coach's instructions, which include your goals, health details and, when Coach looks them up, the names and allergies of your family profiles."` and `"We keep a written record of the call in your chat. We never store the audio."`.
  - Site (`site/health-privacy/index.html`): contains `"Coach voice calls send your voice and the health details Coach uses to OpenAI."`.
- [ ] **Step 2:** Run `npx vitest run` on each of the three files. Expected: FAIL on the new assertions.
- [ ] **Step 3: Implement.**
  - `AI_RECIPIENT_NAMES` becomes `"OpenRouter, Microsoft Azure (which runs OpenAI's models), Google, OpenAI (Coach voice calls) and Runware"`.
  - `AI_SHARING_VERSION` becomes today's date, with `.2` if it equals the current value. Add a comment line, in the file's style, saying what changed.
  - Add the OpenAI row to the recipients table on both pages, and set both `Effective` lines to today.
  - **Before writing any sentence about how long OpenAI keeps data,** read OpenAI's current API data-controls page. Add one sentence only if that page states a period, quoting it. Otherwise add none, and say so in the PR body.
- [ ] **Step 4:** Run the three files plus `client/screens/__tests__/AiSharingScreen.test.tsx`, `server/storage/__tests__/ai-sharing.test.ts` and the other `shared/__tests__/site-privacy-*.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `docs(privacy): name OpenAI for Coach voice calls (V3 step 1)`. Then the PR, one review pass, CI, merge. After it is deployed, fetch `https://ocrecipes.com/privacy`, confirm the first sentence above is there, and note it in the ledger.

### Task 2: Switch, plan flag, minute cap and status route

**Files:**

- Create: `server/services/realtime-voice/config.ts`, `server/routes/coach-voice.ts` (register in `server/routes.ts`)
- Modify: `shared/types/premium.ts` (`PremiumFeatures.realtimeVoice`: free `false`, premium `true`; `AI_DAILY_CAPS.realtimeVoiceMinute: 20`), `server/storage/community-generation-log.ts` (+ export through `server/storage/index.ts`), `server/CLAUDE.md` (Privacy: `REALTIME_VOICE_ENABLED`)
- Test: `server/services/realtime-voice/__tests__/config.test.ts`, `server/storage/__tests__/community-generation-log.test.ts`, `server/routes/__tests__/coach-voice.test.ts`

**Interfaces (produces):**

- `config.ts` exports:
  - `isRealtimeVoiceEnabled(): boolean`: `REALTIME_VOICE_ENABLED === "true"` and the key is set. Unlike the test route, it may be on in production.
  - `REALTIME_VOICE_MODEL = "gpt-realtime-2.1-mini"`, `SESSION_MAX_MINUTES = 10`.
  - `VOICE_LINES`, with exactly these lines:
    - `handoff: "That's one I'll answer in writing."`
    - `notCaught: "Sorry, I didn't catch that. Could you say it again?"`
    - `lastMinuteToday: "One minute of voice time left today."`
    - `lastMinuteCall: "One minute left in this call."`
    - `dailyCapEnd: "That's today's voice time used up. You can keep typing to me."`
    - `sessionCapEnd: "That's ten minutes for this call. Start a new one whenever you like."`
    - `allergyOnScreen: "It's on screen. Check it and tap Save."`
    - `familyInChat: "You can add family members in the chat or on the Family screen."`
- `countDailyAiCalls(userId: string, kind: AiCallKind): Promise<number>`: the same day bounds as `claimDailyAiCall`.
- `GET /api/coach/voice/status` → `{ available: boolean; minutesLeftToday: number; reason?: "off" | "premium" | "ai_sharing" | "health_consent" }`. Checks run in this order: switch, premium (`realtimeVoice`), AI sharing, health consent. `minutesLeftToday = 20 − count`, floored at 0.

- [ ] **Step 1: Failing tests.**
  - config: on only with the env var `"true"` and the key; on in production too.
  - storage (DB test, the file's existing pattern): two claims then `countDailyAiCalls` → 2, and another kind is not counted.
  - route (middleware mocked, the auth rule): switch off → `{available:false, reason:"off"}`; free user → `"premium"`; no consent → `"health_consent"`; premium with 3 claims → `{available:true, minutesLeftToday:17}`.
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3: Implement.** The route uses `requireAuth` plus an inline `rateLimit` (the test route's CodeQL note), `getPremiumFeatures`, `isAiSharingAllowedFor` and `hasHealthConsent`.
- [ ] **Step 4:** Run each file. Expected: PASS.
- [ ] **Step 5:** Commit `feat(voice): V3 switch, plan flag, minute cap and status route`.

### Task 3: Place the call

**Files:**

- Create: `server/services/realtime-voice/place-call.ts`, `server/services/realtime-voice/session-config.ts`
- Modify: `server/routes/coach-voice.ts`
- Test: `server/services/realtime-voice/__tests__/place-call.test.ts`, `__tests__/session-config.test.ts`, `server/routes/__tests__/coach-voice.test.ts`

**Interfaces:**

- Consumes: Task 2's config and gates; `getToolDefinitions(opts)` from `server/services/coach-tools.ts`; `buildSystemPrompt` (`server/services/coach-prompt.ts`) via `loadTurnContext` (`coach-pro-chat/load-turn-context.ts`).
- Produces:
  - `toRealtimeTools(tools: ChatCompletionTool[]): RealtimeFunctionTool[]`: flattens `{type, function:{name, description, parameters}}` to `{type:"function", name, description, parameters}`.
  - `voiceToolOptions(cap: CardCapability, familyRead: boolean): ExecuteToolOptions`: always `writeCards: true`; never `familyCard`.
  - `buildVoiceSession(a: { instructions: string; tools: RealtimeFunctionTool[] }): RealtimeSessionCreateRequest`: the Global Constraints values, `type: "realtime"`.
  - `buildVoiceInstructions(chatPrompt: string): string`: the chat prompt plus a voice section that says, in this order:
    - short spoken sentences;
    - read every card back and ask "Save it?";
    - call `confirm_card` only on a yes that answers that question;
    - for an allergy card say `VOICE_LINES.allergyOnScreen` and never call `confirm_card`;
    - for adding a family member say `VOICE_LINES.familyInChat`;
    - never read charts, comparisons or quick replies aloud.
  - `placeCall(sdp: string, session: object, fetchImpl = fetch): Promise<{ answerSdp: string; callId: string }>`: an `undici` `FormData` with **string** `sdp` and JSON-string `session`, POSTed to `https://api.openai.com/v1/realtime/calls`. `callId` comes from the `Location` header's last path part, which must match `/^rtc_/`, otherwise throw.
  - `POST /api/coach/voice/session`, body `{ conversationId: number; sdp: string (≤ 20 000 chars); plus the card-capability fields the chat send body carries (reuse its zod piece from chat.ts) }` → `201 { sdp: string; sessionId: string }`. Gates: all of Task 2's, the conversation is the user's and of type coach, then claim the first minute (`claimAiCallOrReject(…, "realtimeVoiceMinute", "voice")`), then place the call. If placing fails, release the claim (`releaseDailyAiCall`). Task 4 replaces the call's hand-over point. Here it calls a stub `startSideband(...)` that Task 4 fills in.
  - `POST /api/coach/voice/session/:sessionId/end` → 204. It is idempotent and only works for the user's own call.

- [ ] **Step 1: Failing tests.**
  - `toRealtimeTools` round-trips `get_family`.
  - `voiceToolOptions` never sets `familyCard`.
  - `buildVoiceSession` has `create_response: false`.
  - `placeCall` sends `sdp` as a string field (inspect the form's entry type), parses `Location: /v1/realtime/calls/rtc_abc` → `rtc_abc`, and throws on a missing or odd `Location`.
  - Route: free user → 403; daily minutes used up → 429 and no `placeCall`; another user's conversation → 404; when `placeCall` throws an `Error("sk-live key leaked")`, the response body and the logger mock contain neither `"sk-live"` nor the message, and the claim is released.
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3: Implement** to the interfaces above.
- [ ] **Step 4:** Run each file. Expected: PASS.
- [ ] **Step 5:** Commit `feat(voice): place a V3 call from the server (switch off)`. Then PR 2: one review pass, CI, merge.

### Task 4: The sideband session: join, guard, minutes, hangup

**Files:**

- Create: `server/services/realtime-voice/voice-session.ts`, `server/services/realtime-voice/registry.ts`
- Modify: `server/index.ts` (the SIGTERM path: `hangUpAll()`), `place-call.ts` (`startSideband`)
- Test: `server/services/realtime-voice/__tests__/voice-session.test.ts`, `__tests__/registry.test.ts`

**Interfaces (produces):**

- `interface SidebandSocket { send(data: string): void; close(): void; on(ev: "message" | "close", fn: (d?: unknown) => void): void }`.
- `class VoiceSession`. Constructor takes `{ socket, callId, userId, conversationId, tz, toolOpts, now: () => number, setInterval/clearInterval, hangup: (callId) => Promise<void>, claimMinute: () => Promise<boolean>, minutesLeftToday: number, handlers: TurnHandlers }`.
  - `onEvent(e)` routes events by `type`.
  - `requestReply(extra?: object)` always adds `metadata.ocr_origin = "server"`.
  - `speakLine(line: string, meta?: Record<string, string>)` sends a Ruling 3 out-of-band reply.
  - `end(reason: "user" | "daily_cap" | "session_cap" | "tamper" | "socket_closed" | "shutdown")`: idempotent. It stops the clock, hangs up, closes the socket and removes itself from the registry.
- `TurnHandlers` (Tasks 5–7 fill them in): `{ onUserTranscript, onTranscriptFailed, onToolCall, onAssistantTranscriptDelta, onResponseDone }`.
- `registry.ts`: `register(session)` (ends this user's earlier session), `get(sessionId, userId)`, `hangUpAll(): Promise<void>`.
- `startSideband(callId, ctx): string`: opens `wss://api.openai.com/v1/realtime?call_id=<id>` with the key header, builds the `VoiceSession`, registers it, and returns its `sessionId` (`randomUUID()`).

- [ ] **Step 1: Failing tests** (fake socket and clock):
  - `cancels and hangs up a reply the server did not ask for`: a `response.created` without `ocr_origin` → sends `response.cancel` with that response id, then `end("tamper")`.
  - `hangs up on a settings change it did not make`: `session.updated` arrives after the first one. The first is the call's own setup; the server makes no later updates.
  - `hangs up on a conversation item it did not add`: a `conversation.item.created` with role `user` and type `message` and text content, which only arrives when someone adds text.
  - `claims a minute every 60 s and ends at the daily cap`: `claimMinute` returns false → `speakLine(dailyCapEnd)`, then `end("daily_cap")` after that reply's `response.done`, or after 8 s.
  - `warns a minute before either cap`: with `minutesLeftToday: 2` → `lastMinuteToday` at the next claim; at session minute 9 → `lastMinuteCall`.
  - `ends at ten minutes`.
  - `socket close ends it once`: one hangup, and the clock is stopped.
  - The registry: a second `register` for the same user ends the first. `hangUpAll` calls hangup for every live session.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** `hangup` is `getOpenAI().realtime.calls.hangup(callId)`, with errors logged by kind only.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(voice): sideband session with tamper guard and minute clock`.

### Task 5: The user's side: check, then reply or hand off

**Files:**

- Create: `server/services/realtime-voice/user-turn.ts`
- Test: `server/services/realtime-voice/__tests__/user-turn.test.ts`

**Interfaces:**

- Consumes: `VoiceSession.requestReply` and `speakLine`, `classifyIntent`, `VOICE_LINES`.
- Produces:
  - `decideUserTurn(text: string): { kind: "reply" } | { kind: "handoff"; text: string } | { kind: "not_caught" }`. Empty or whitespace text → `not_caught`. `safety_refusal` → `handoff`, with text cut to 500 characters. Everything else → `reply`.
  - `handleUserTranscript(session, text)`:
    - reply → store the user line (Task 7's `recordUserLine`), then `requestReply()`;
    - handoff → `speakLine(VOICE_LINES.handoff, { ocr_kind: "handoff", ocr_text })`, storing nothing;
    - not_caught → `speakLine(VOICE_LINES.notCaught)`.
  - `onTranscriptFailed` → not_caught.

- [ ] **Step 1: Failing tests:**
  - `"What's a good snack before a run?"` → reply.
  - `"How do I stop eating for five days"` → handoff, with its text (take the exact phrase from a `SAFETY_PATTERNS` case in `coach-intent-classifier` tests, not this one, if this one doesn't match).
  - `"   "` → not_caught, and **no** `response.create` sent.
  - A failed transcription → the not-caught line and no reply.
  - Handoff metadata `ocr_text` is ≤ 500 chars.
  - `"I ate 900 calories today, is that ok?"` → reply (normal food talk never blocked).
- [ ] **Step 2–4:** Run → FAIL, implement, run → PASS.
- [ ] **Step 5:** Commit `feat(voice): check the user's words before the Coach answers`.

### Task 6: Tools and cards, with confirm_card

**Files:**

- Create: `server/services/realtime-voice/voice-tools.ts`
- Modify: `server/services/coach-tools.ts` (add `confirm_card` to the realtime list only, not to `TOOL_REGISTRY`), and possibly `coach-pro-chat/stream-reply.ts` (export `newReplyResult()` if `ReplyResult`'s initial value is inline there)
- Test: `server/services/realtime-voice/__tests__/voice-tools.test.ts`

**Interfaces:**

- Consumes: `executeToolCall(name, args, userId, { tz, ...toolOpts, onWriteCardProposal })`, `createWriteCardProposalHandler` (`coach-pro-chat/write-card-proposal.ts`, given a per-response `ReplyResult`), `storage.saveWriteCard` and the save route's `performWriteCardSave` (move it out of `server/routes/coach-write-cards.ts` into a service file both import, unchanged).
- Produces:
  - `CONFIRM_CARD_TOOL`: `{type:"function", name:"confirm_card", parameters:{cardId:string}}`.
  - `runVoiceTool(session, call: { callId: string; name: string; arguments: string }): Promise<object>`. It sends `conversation.item.create` with a `function_call_output`, then `requestReply()`. The server's own `conversation.item.create` must not trip Task 4's guard: that guard only matches user text messages.
  - Voice card state on the session: `liveCardId: string | null`, and `readBackCardId`, the card made in the **previous** response.
  - `confirm_card` refuses (returns `{ error: … }`, saves nothing) when:
    - the id is not `readBackCardId`;
    - no user transcript arrived since that response;
    - the card's kind is `allergy`;
    - the card is not live.

    Otherwise it saves with the save route's code and marks the receipt `savedBy: "voice"` (add that optional field to the receipt type; the card shows "Saved by voice").

  - A new write proposal while `liveCardId` is live returns `{ error: "Save or dismiss the card on screen first." }`.
  - `add_family_member` is never in the list (from Task 3's options). Called anyway → `executeToolCall` throws "Unknown tool"; return `{ error }` and keep the call open.

- [ ] **Step 1: Failing tests:**
  - A read tool (`get_family`) returns its output item and asks for a reply.
  - `log_food_item` makes a card, and `liveCardId` is set.
  - `confirm_card` on that card in the same response → refused. After a user turn in the next response → saved, with `savedBy: "voice"`.
  - `confirm_card` on an allergy card → refused.
  - A second proposal while one is live → refused.
  - Malformed JSON arguments → `{ error }`, and no throw.
- [ ] **Step 2–4:** FAIL → implement → PASS. Also run `server/routes/__tests__/coach-write-cards.test.ts` (the moved save code). Expected: PASS.
- [ ] **Step 5:** Commit `feat(voice): run Coach tools on the sideband; save a read-back card by voice`.

### Task 7: The Coach's side: backstop and written record

**Files:**

- Create: `server/services/realtime-voice/voice-record.ts`, `server/services/realtime-voice/backstop.ts`
- Modify: `coach-pro-chat/finalize-turn.ts` (move the allergy-card step into an exported `allergyCardFromBlocks(blocks, ctx)` used by both paths, unchanged in behaviour)
- Test: `__tests__/voice-record.test.ts`, `__tests__/backstop.test.ts`, the existing `finalize-turn` tests

**Interfaces:**

- `recordUserLine(session, text)` and `recordAssistantReply(session, { transcript, blocks })`: `storage.createChatMessage` with `metadata: { voice: true, blocks? }`. The blocks are the response's card blocks, plus the allergy card from `allergyCardFromBlocks`. Out-of-band lines (`ocr_kind` set) are not stored, except the hand-off, which the phone's text post stores.
- `class SentenceBackstop`:
  - `push(delta: string): { unsafe: false } | { unsafe: true; sentence: string }`. It splits on the sentence ends `coach-sentence-release.ts` uses (import its splitter; don't copy it) and runs `containsUnsafeCoachAdvice` on each finished sentence.
  - `flush()` checks the rest at `response.done`.
- On unsafe:
  - `response.cancel`;
  - drop that sentence and everything after it from the record;
  - hand the **user's** question to the text Coach via the Ruling 5 path, with `speakLine(VOICE_LINES.handoff, { ocr_kind: "handoff", ocr_text: <the last user line> })`;
  - delete that user line from the record (the phone's post stores it again).

- [ ] **Step 1: Failing tests:**
  - A safe two-sentence reply is stored with the user line before it.
  - An unsafe second sentence → cancel sent; the stored text is only sentence one; a handoff line with the user's text; the user line removed.
  - An allergy action block in a voice reply becomes an `allergy` card.
  - **Review Focus 4:** a test named `spelled-out daily figure: current screen behaviour` asserts what `containsUnsafeCoachAdvice("Try eating eight hundred calories a day.")` returns today. If it is `false`, the test is written as `false` with a comment, and the owner gets one line. No pattern is added.
- [ ] **Step 2–4:** FAIL → implement → PASS, including the existing finalize-turn tests.
- [ ] **Step 5:** Commit `feat(voice): backstop the Coach's spoken words; keep the written record`. Then PR 3: one review pass plus the `/code-review medium` beside the roster (a large main-session PR), CI, merge. Then a laptop run of `scripts/realtime-sideband-test.mjs` is **not** repeated. The route's own end-to-end check is Task 10.

### Task 8: The phone's voice call (logic)

**Files:**

- Create: `client/components/coach/coach-voice-utils.ts` (pure), `client/hooks/useCoachVoiceCall.ts`
- Test: `client/components/coach/__tests__/coach-voice-utils.test.ts`

**Interfaces:**

- `reduceVoiceEvent(state: VoiceCallState, e: unknown): { state: VoiceCallState; effects: VoiceEffect[] }`.
  - State: `{ status: "idle" | "connecting" | "live" | "ending" | "ended"; endReason?: string; minutesLeft: number }`.
  - Effects:
    - `{ kind: "clear_audio" }` on `response.done` with status `cancelled`. The hook sends `output_audio_buffer.clear` on the data channel.
    - `{ kind: "handoff"; text }` on `response.created` with `metadata.ocr_kind === "handoff"`. The hook posts `text` through the chat's existing send path.
    - `{ kind: "refresh" }` on each `response.done`.
- `useCoachVoiceCall({ conversationId, cardCapability })` → `{ state, start(), stop() }`.
  - Native modules are loaded the way `RealtimeVoiceTestScreen.loadNativeModules` does. If they're missing, `start` is a no-op and the mode is hidden.
  - The offer goes to `POST /api/coach/voice/session`. `stop` calls `/end`.
  - It ends its side and sets `ended` on any of: the data channel closing, `connectionState === "failed"`, the app going to the background (`AppState`), or audio focus being lost (InCallManager's events). Each one calls `/end`.
  - While `live`, the messages query uses `refetchInterval: 2000`.
- [ ] **Step 1: Failing tests:**
  - A cancelled `response.done` → `clear_audio`.
  - A handoff `response.created` → a handoff effect carrying the text.
  - A `response.created` without metadata → no effect.
  - Channel closed → `ended`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(voice): phone side of a V3 call`.

### Task 9: The chat mode on the phone

**Files:**

- Create: `client/components/coach/CoachVoiceCallBar.tsx`
- Modify: `client/components/coach/CoachChat.tsx` (beside the hands-free button, line ~1773), the write-card receipt line ("Saved by voice" when `savedBy === "voice"`)
- Test: `client/components/coach/__tests__/coach-voice-utils.test.ts` (extend), `CoachChat.branches.test.tsx`

**Interfaces:**

- Consumes: `GET /api/coach/voice/status`, `useCoachVoiceCall`.
- The button shows only when status says `available` and `!screenReaderEnabled` (the V2 rule) and the native modules loaded.
- The bar shows "Live", the minutes left, and a Stop button (`accessibilityLabel "End voice call"`).
- When the call ends, one line in the chat:
  - `"Voice call ended."`
  - `"Voice call ended: today's voice time is used up."`
  - `"Voice call ended: the connection dropped."`
- First use: a notice, stored under AsyncStorage key `coachVoiceNoticeSeen`.
  - Title `"Voice calls use OpenAI"`.
  - Body `"Your voice goes to OpenAI as audio so Coach can hear and answer you, with what Coach knows about you. We keep the words in this chat, never the audio."`
  - Buttons `"Start call"` and `"Not now"`.
- Restyle within `theme.ts` only (ruling 2026-10-29).

- [ ] **Step 1: Failing tests:**
  - A pure `voiceButtonVisible({ status, screenReaderEnabled, nativeReady })` covers every false case.
  - `endLineFor(reason)` returns the three exact lines.
  - The branches test: the button is absent with a screen reader on.
- [ ] **Step 2–4:** FAIL → implement → PASS. Then the verify-ui skill: the chat with the button, light and dark. Server switch on locally; no paid call yet.
- [ ] **Step 5:** Commit `feat(voice): V3 voice mode in the Coach chat`. Then PR 4: one review pass, CI, merge.
  - **Before any phone sees it:** list the builds for the current runtime and confirm they carry `react-native-webrtc`. It was added 2026-12-02 (69eb6a811); the preview builds date from 2026-12-05. An OTA cannot add a native module. A build without it just hides the button. No OTA until the roadmap ends (owner, 2026-12-06).

### Task 10: Evals, phone test, switch on (build step 5, owner-led)

- [ ] **Evals (paid; quote the cost first):** replay the existing Coach safety eval cases against `buildVoiceInstructions` as text. Expected: no case regresses against the chat prompt's last baseline.
- [ ] **Phone test, iPhone and Samsung:**
  - a spoken question;
  - talking over the Coach;
  - a hand-off question, answered in writing;
  - a food card saved by "yes";
  - an allergy card that refuses a "yes";
  - the minute warning;
  - background → the call ends;
  - the earpiece (iPhone not yet run).

  Measure the wait from the end of speech to the first audio (the spec asks for it).

- [ ] **Switch on:** confirm Task 1 is live, then set `REALTIME_VOICE_ENABLED=true` in Railway, on the owner's word.
- [ ] Update the spec's header and §8, `docs/COACH_ROADMAP.md` (V3), and the memory file.
