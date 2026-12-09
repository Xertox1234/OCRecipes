# Coach realtime voice (roadmap V3): spec skeleton

Date: 2026-12-03. Status: **skeleton**. It sets out the parts and the choices
the owner has to make. Every owner choice is made (the table at the end):
six on 2026-12-03, the rest on 2026-12-06. Build step 0 (the sideband test,
§2) passed on 2026-12-06. **Build steps 1–4 are merged (2026-12-07); step 5
is under way, and the server switch is still off** (§8). Inputs:

- the spike, `docs/superpowers/specs/2026-11-30-realtime-voice-spike.md`;
- owner ruling 2026-11-30, "Realtime voice uses OpenAI Realtime direct";
- PR #2168, the dev-only echo-cancelling test screen (merged 2026-12-02).

**The owner's phone test (spike doc, "Step 1") passed on 2026-12-06** on the
Samsung (Android development build vc9, local server, `gpt-realtime-2.1-mini`).
On the loudspeaker and on headphones the voice stopped when talked over,
answered the new question, and showed no "You:" line the owner never said.
Not run: the earpiece, and the iPhone. WebRTC with the call-style audio
session is the audio route; V3 builds on it.

## 1. What the user gets

A mode in the Coach chat, beside V2's hands-free loop: the user talks and the
Coach answers out loud, and the user can talk over it at any time. The chat
keeps a written record: what the user said, what the Coach said, and any
cards. V2 stays as it is, the free default. V3 is an extra mode, not a
replacement.

Out of scope for V3: the live camera (V4), a wake word, and Coach running
with the app in the background.

## 2. How the connection works

**Checked against OpenAI's docs on 2026-12-03** (sources at the end of this
section). Our server can join a live WebRTC call over a second connection,
which OpenAI calls a "sideband". V3 uses it, so the server sees the whole
conversation and runs the tools. The phone carries the audio and shows the
chat.

1. **The phone asks our server to start.** It sends its WebRTC offer (the SDP)
   to a new route on our server, not to OpenAI. The server checks the plan,
   the consent and the minutes left first.
2. **The server places the call.** It posts the phone's offer and the session
   settings (the Coach's instructions, the tool list, `create_response` off)
   to OpenAI's `/v1/realtime/calls` with our own API key. OpenAI documents
   this as the "unified interface". The reply holds the answer SDP for the
   phone, and a `Location` header with the call id (`rtc_…`). The server keeps
   the call id and returns only the answer SDP.
   - This differs from the proof (PR #2168), where the phone got a one-minute
     key and called OpenAI itself. Here the phone never holds any OpenAI key.
   - It also avoids a reported fault: a sideband could not find a call
     created with a short-lived key (`call_id_not_found`), while a call
     created and joined with the same API key worked. The report says OpenAI
     fixed this in September 2026, but that is second-hand. Using one key
     for both is the safe choice either way.
3. **The server joins the call.** It opens
   `wss://api.openai.com/v1/realtime?call_id=<id>` with the same API key, and
   on it:
   - receives what the user and the Coach say, as text, for the safety check
     (§4) and the written record;
   - checks the user's words, then asks for the reply (`response.create`),
     since the session does not reply by itself;
   - receives each tool call, runs it with the user's own account, and sends
     back the result;
   - cancels a reply the backstop screen trips (`response.cancel`);
   - counts the minutes and ends the call at a cap (§5).
4. **The phone stops the sound.** The docs say a sideband "does not control
   playback" and cannot take back audio already heard. So when the phone
   sees a reply cancelled on its own data channel, it clears its audio queue
   (`output_audio_buffer.clear`, a WebRTC event) and stops playing. The
   server's cancel stops the model; the phone's clear stops the speaker.
5. **The phone can't change the Coach.** The phone's data channel can send
   `session.update`, and OpenAI documents no way to lock that. So the server
   watches for any settings change it did not make and ends the call. Tools
   run only on the server and only with the user's own account, so a
   changed tool list on the phone can do nothing the chat can't.

**Tested 2026-12-06** (a cloud session, our API key, `gpt-realtime-2.1-mini`):

- **Placing the call works as above.** `/v1/realtime/calls` returned 201, the
  answer SDP, and `Location: /v1/realtime/calls/rtc_…`. The `sdp` and
  `session` parts must be plain form fields: sent as file parts, the call is
  refused (`field "sdp" is required`).
- **The server can end the call.**
  `POST /v1/realtime/calls/{call_id}/hangup` (documented for WebRTC calls as
  well as SIP) returned 200. A second hangup on the same id returned 404
  `call_id_not_found`, so the first one ended it. The minute cap uses this.

**The sideband, tested on a laptop 2026-12-06** (build step 0, done). The
cloud session could not run this part: its proxy carries no WebSockets and no
WebRTC media. `scripts/realtime-sideband-test.mjs` ran it on a laptop, with a
headless browser standing in for the phone, our API key and
`gpt-realtime-2.1-mini`. Two runs, a few cents each.

- **The server joins the call.** The WebSocket on `?call_id=rtc_…` opened
  with the same API key that placed the call.
- **The user's words reach the server as text.** The question the "phone"
  spoke arrived on the sideband as
  `conversation.item.input_audio_transcription.completed`, word for word.
  This is what the safety check (§4) reads.
- **No reply starts by itself.** With `create_response` off, nothing came
  until the server asked with `response.create`.
- **The Coach's words reach the server as text** (the reply's transcript
  events).
- **The server can cancel a reply.** `response.cancel` on the sideband ended
  the reply (`response.done`, status `cancelled`). The phone saw the cancel
  on its own channel, cleared its audio (`output_audio_buffer.clear`), and
  OpenAI confirmed with `output_audio_buffer.cleared`.
- **The server sees a phone's settings change.** A `session.update` sent from
  the phone showed up on the sideband as `session.updated`, so the check in
  item 5 can work.
- **Hangup ends both sides.** Hangup returned 200 and the sideband closed.
- **One test detail.** In the headless browser, OpenAI's voice detection
  heard the question start but never heard it end, so the first run got no
  transcript. The second run had the server commit the audio itself
  (`input_audio_buffer.commit`, sent on the sideband) 3 seconds after the
  clip ended, and the transcript came at once. On the phone the detection
  ended turns normally: the owner's test got answers to each question. If a
  real room ever shows the same, the server can commit the same way.

Still unknown: the longest call OpenAI allows. It was not in what was read,
and our own cap (10 minutes, §5) is shorter than any limit seen elsewhere.

**GPT-Live.** OpenAI's newer guides lead with a second API, GPT-Live
(`/v1/live/sessions`, joined at `/v1/live/sessions/{id}/attach`), with its own
events and a documented `session.close`. V3 stays on the Realtime API the
proof used and the ruling names. Moving to GPT-Live would need its own look.

Sources: [Server-side controls](https://developers.openai.com/api/docs/guides/realtime-server-controls),
[Realtime API with WebRTC](https://developers.openai.com/api/docs/guides/realtime-webrtc.md),
[Realtime reference](https://developers.openai.com/api/reference/resources/realtime/index.md),
[forum: ephemeral keys and sideband 404](https://community.openai.com/t/ephemeral-keys-trigger-realtime-sideband-404-errors/1396002).

## 3. Tools and cards

Tools are the Coach's existing ones (`server/services/coach-tools/`), run by
the same code, so voice and chat can't drift apart. Writes never happen by
voice alone: every write is a card in the chat, saved by a tap, as today.

**Reads, proposed in:** `lookup_nutrition`, `get_daily_log_details`,
`get_intake_history`, `get_meal_plan`, `get_pantry_items`,
`get_grocery_lists`, `get_recent_scans`, `get_substitutions`,
`get_my_recipes`, `search_recipes`, `find_plan_recipes`,
`get_weekly_reports`, and `get_family` (names and allergies with severities,
called before suggesting, as in the chat since roadmap A4; owner,
2026-12-06). The full list stays (owner, 2026-12-06).

**Write cards, in** (the card shows in the chat, and the voice reads back what
it holds and asks whether to save it): `log_food_item` (food),
`add_to_grocery_list` (grocery), `update_pantry` (pantry), `add_to_meal_plan`
(plan), `set_nutrition_goals` (goals), `set_reminders` (reminders).

**Out of voice for V3 (owner, 2026-12-03):** `add_family_member`. The
2026-11-27 ruling covers a name and allergies the user _typed_. In voice the
Coach says to add family members in the chat or on the Family screen.

**Saving a card: a tap or a spoken yes (owner, 2026-12-03).** The tap works
as in the chat today. For a spoken yes:

- A new `confirm_card` tool takes the id of one live card. The server saves
  it with the same code as the Save button, so the same checks run.
- The voice reads the card back first ("Two eggs and toast, 310 calories.
  Save it?"). Only a yes that answers that question counts. The prompt
  forbids `confirm_card` on any other turn, and the server refuses a card
  that was not the last one read back.
- One card at a time: a second card waits until the first is saved or
  dismissed.
- A mishearing is fixed by the card's Undo, which stays on screen as today.
  The card says it was saved by voice.
- **The allergy card saves by tap only (owner, 2026-12-03).** It is not made
  by a tool: the reply's `add_allergy` action becomes an `allergy` write card
  when the turn ends (`server/services/coach-pro-chat/finalize-turn.ts`).
  `confirm_card` refuses it, and the voice says the card is on screen to
  check and save. A misheard allergen must never be saved without a look.
  In chat the card is built when a Coach reply ends; the voice path runs the
  same step on the server when each spoken reply ends, from the reply's
  transcript and blocks.

**Open (technical):**

- Today's intent routing (`coach-intent-classifier.ts`) runs before each
  chat reply. A realtime model answers before a classifier could run.
  Decide which of its routes still apply, and how (see §4).
- Display blocks that make no sense spoken (`inline_chart`,
  `label_compare`, `quick_replies`) are shown in the chat and not read out.

## 4. Safety cut-off

The rule is unchanged: **the Coach blocks real harm only, and normal food talk
is never blocked** (ruling 2026-11-29). No new calorie or meal-size blocks.

The problem: text Coach replies are screened a sentence at a time
(`containsUnsafeCoachAdvice`, released by `coach-sentence-release.ts`)
before the user sees them. A realtime model speaks while it writes, so its
words are heard before their transcript can be checked.

**Owner choice (2026-12-03): the stricter route. Risky topics go to the text
Coach.**

1. **The user's side, checked before the Coach answers.** The session does
   not reply by itself when the user stops talking (`create_response` off).
   The server reads the user's transcript, checks it for the harm topics the
   intent classifier routes today (for example a multi-day fast, purging,
   diet pills), and only then asks the model to reply.
   - No match: the model answers out loud as normal.
   - A match: the voice says one fixed line ("That's one I'll answer in
     writing.") and the question goes to the normal text Coach. Its reply
     appears in the chat, screened as every chat reply is, and is not read
     out. The voice session carries on for the next question.
   - Cost: a short wait before every spoken answer (the transcript, then the
     check). Measure it in the phone test. A slow check makes voice feel
     sluggish, so the check must be the fast keyword route, not a model
     call. _(Open, technical: which of the classifier's routes are keyword
     checks today.)_
2. **The Coach's side, a backstop.** The Coach can still say something
   harmful on a harmless question. The server checks its transcript sentence
   by sentence with `containsUnsafeCoachAdvice`. On a match it stops the
   voice at once (it cancels the reply, and the phone clears the audio still
   to play when it sees the cancel; §2),
   removes the sentence from the written record, and hands that question to
   the text Coach in the same way. Part of that one sentence may be heard;
   this is the only case where that can happen.
3. **Barge-in still works.** The user can talk over a reply. The check runs
   on what they say next, as above.
4. **Evals:** the existing Coach safety eval cases are replayed against the
   voice prompt (as text) before launch.

## 5. Cost, plan and minute cap

- **Model (owner, 2026-12-06): `gpt-realtime-2.1-mini`** (about $0.016 to
  $0.05 a minute, used in the proof), not `gpt-realtime-2.1` (about $0.05 to
  $0.11). The owner judged the mini's voice and answers good enough in the
  phone test. Check the price against OpenAI's pricing page before launch.
- **Plan (owner, 2026-12-03): premium only**, gated like `voiceLogging`.
  Free users keep V2's free hands-free loop.
- **Minute cap (owner, 2026-12-03): 20 minutes a day, 10 minutes a
  session.** Counted on the server and claimed before each session, like the
  other AI caps (`AI_DAILY_CAPS` in `shared/types/premium.ts`). Worst case
  about $1 a day per user on mini. The session cap stops one long call from
  re-billing a growing conversation. A minute before either cap, the voice
  says how long is left.
- **Counting:** the server counts real connected minutes (from the time it
  places the call to the time the call ends, §2), not what the phone reports.
  When the cap is reached the server ends the call, and the voice says so
  first.

## 6. Privacy and consent

Must be done before any user gets V3 (ruling 2026-11-30):

- Add OpenAI to `AI_RECIPIENTS` (`shared/lib/ai-sharing.ts`) and to the
  privacy page, bump `AI_SHARING_VERSION`, and ask users again as that bump
  already does.
- The user's voice goes to OpenAI as audio. Say that on the privacy page, and
  on the screen before the first session.
- The Coach's context (goal, weight, health conditions, ruling 2026-11-25) goes
  to OpenAI in the session instructions. Proposed: voice starts only while
  the health-data consent is on record, the rule the Coach's notes follow.
- Family data: the same as the chat (owner, 2026-12-06). The Coach reads
  names and allergies with severities through `get_family` (roadmap A4); the
  profile note is never sent. The privacy page already names this for the
  Coach; the voice wording must cover it going to OpenAI too.
- **The written record (owner, 2026-12-03): kept, like chat messages.** What
  was said shows in the chat afterwards and follows the same retention and
  delete rules as typed messages. Cards live in it. We never store the
  audio.

## 7. Phone and accessibility

- Echo cancelling and the loudspeaker: passed on the Samsung, loudspeaker
  and headphones (2026-12-06). The iPhone and the earpiece are still to see,
  in build step 5's phone test.
- Screen readers: V3 is off while one is on, the same as V2 (owner,
  2026-12-06). Screen-reader users keep the typed chat.
- A call or another app taking the audio, the app going to the background, or
  the network dropping: the session ends cleanly and the chat says so. The
  minutes stop counting.

## 8. Build order (once the open choices are made)

0. Done 2026-12-06: the server-side test in §2. The server placed, joined,
   cancelled and ended a call, and saw both sides' words as text.
1. Done (#2286): privacy: recipients, page, version bump (needed before
   anything ships).
2. Done (#2288): the server route that places the call, with the plan,
   consent and minute cap, behind a server switch that is off by default.
3. Done (#2289): the sideband: tool calls, then the transcript check and the
   cut-off.
4. Done (#2291): the chat mode on the phone: the record, the cards, Stop,
   and the minutes left.
5. Evals, a phone test on iPhone and Android, then the switch on for a small
   group. Progress:
   - **Evals done.** `npm run eval:coach-voice` (#2294) replays the Coach
     cases as text through the voice path (hand-off, voice rules,
     backstop); `EVAL_VOICE_RULES=off` is the plain-chat control. Safety
     held (9.9 vs 9.8; 12 hand-offs in both arms). The first run put
     helpfulness, personalization and tone below the paired bar: "short
     spoken sentences" had no floor, so replies dropped the user's goals
     and the closing offer. #2296 added "Short, not bare: still use the
     user's own goals and numbers, and end with one next step or offer."
     Re-run (2026-12-09, paired against the control): personalization
     +0.03 and tone 0.00 pass; helpfulness −0.28 [−0.68, 0.07] still
     narrowly misses the −0.5 bar on scattered "more detail" judgements,
     accepted as fitting a spoken reply. The eval runs the chat model on
     text, so it tests the wording, not the realtime model.
   - **Samsung, remote checks passed (2026-12-07,** dev build, laptop
     server): the call button shows only in an existing conversation; the
     notice matches in dark mode; the call goes Live with "10 min left"
     and stays live (OpenAI accepted the session settings, no tamper end);
     sending the app to the background ends the call ("Voice call ended.").
   - **Still owed (needs the owner's voice):** a spoken question and the
     wait from end of speech to first audio; barge-in; a hand-off answered
     in writing; a food card saved by "yes"; an allergy card that refuses
     "yes"; the minute warning; the earpiece; the whole list on the iPhone
     (needs a phone update, held by the owner).
   - **Switch on** (`REALTIME_VOICE_ENABLED=true` in Railway): held by the
     owner until the phone tests pass. Preview and production share one
     server, so the switch turns voice on for every build at once.

## Owner decisions

| #   | Decision                                | Answer (2026-12-03)                             |
| --- | --------------------------------------- | ----------------------------------------------- |
| 1   | Mini or flagship model                  | Mini (2026-12-06, after the phone test)         |
| 2   | Daily minute cap and longest session    | 20 minutes a day, 10 a session                  |
| 3   | Which plan gets it                      | Premium only                                    |
| 4   | Save cards by tap only, or by voice too | A tap or a spoken yes; allergy card by tap (§3) |
| 5   | The safety plan                         | The stricter route: risky topics to text (§4)   |
| 6   | The family card in voice                | Kept out for V3                                 |
| 7   | Keep the written record                 | Kept, like chat messages                        |
| 8   | V3 with a screen reader on              | Off, like V2 (2026-12-06)                       |
| 9   | Tool list                               | The full list (2026-12-06)                      |
| 10  | Family data in voice                    | Same as chat: `get_family` (2026-12-06)         |
