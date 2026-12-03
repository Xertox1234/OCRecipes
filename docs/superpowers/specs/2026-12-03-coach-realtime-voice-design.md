# Coach realtime voice (roadmap V3): spec skeleton

Date: 2026-12-03. Status: **skeleton**. It sets out the parts and the choices
the owner has to make. It is not ready to build. Inputs:

- the spike, `docs/superpowers/specs/2026-11-30-realtime-voice-spike.md`;
- owner ruling 2026-11-30, "Realtime voice uses OpenAI Realtime direct";
- PR #2168, the dev-only echo-cancelling test screen (merged 2026-12-02).

The owner's phone test (spike doc, "Step 1") has **not run yet**. Every part
marked _(waits on the phone test)_ stays open until it does. If barge-in on
the loudspeaker fails, V3 needs a different audio route, and the rest of this
skeleton may change with it.

## 1. What the user gets

A mode in the Coach chat, beside V2's hands-free loop: the user talks and the
Coach answers out loud, and the user can talk over it at any time. The chat
keeps a written record: what the user said, what the Coach said, and any
cards. V2 stays as it is, the free default. V3 is an extra mode, not a
replacement.

Out of scope for V3: the live camera (V4), a wake word, and Coach running
with the app in the background.

## 2. How the connection works

Built on the proof in PR #2168:

1. The phone asks our server for a session. The server checks the plan, the
   consent and the minutes left, then mints a short-lived OpenAI key. The
   server sets the session's instructions and tool list, so the phone never
   sends the Coach prompt.
2. The phone connects to OpenAI over WebRTC with that key (as in the proof).
3. **Open (technical): where the tools run.** There are two routes:
   - **Server side channel (preferred, to verify).** OpenAI documents a
     server connection to a live WebRTC call by its call id. Over it our
     server receives the tool calls, runs them, screens the transcript, and
     can hang up. The phone only carries audio. Check this against OpenAI's
     current Realtime docs before choosing.
   - **Through the phone.** Tool calls arrive on the phone's data channel,
     and the phone posts each one to a new server route that runs it with
     the user's sign-in. This is simpler, but the server never sees the
     conversation, so the safety screen and the minute count would rely on
     the phone.

   The safety plan (§4) and the minute cap (§5) both need the server to see
   the conversation, which points to the side channel.

## 3. Tools and cards

Tools are the Coach's existing ones (`server/services/coach-tools/`), run by
the same code, so voice and chat can't drift apart. Writes never happen by
voice alone: every write is a card in the chat, saved by a tap, as today.

**Reads, proposed in:** `lookup_nutrition`, `get_daily_log_details`,
`get_intake_history`, `get_meal_plan`, `get_pantry_items`,
`get_grocery_lists`, `get_recent_scans`, `get_substitutions`,
`get_my_recipes`, `search_recipes`, `find_plan_recipes`,
`get_weekly_reports`.

**Write cards, proposed in** (the card shows in the chat, and the voice says
"I've put it on screen for you to check"): `log_food_item` (food),
`add_to_grocery_list` (grocery), `update_pantry` (pantry), `add_to_meal_plan`
(plan), `set_nutrition_goals` (goals), `set_reminders` (reminders).

**Proposed out for V3:** `add_family_member`. Its card handles allergy
severities. The 2026-11-27 ruling allows it from what the user _typed_, and
voice changes how the name and allergies are heard. That needs a ruling, so
leave it in chat only for now.

**Open (owner):**

- Can the user save a card by voice ("yes, log it"), or only by a tap? Tap
  only is safer and needs no new ruling. Voice save needs a rule for what
  counts as yes, and a plan for a mishearing.
- A smaller tool list makes each turn cheaper (the list is billed on every
  turn, see the spike). Is the list above right, or should it be shorter?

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

**Proposed plan (owner to approve):**

1. **The user's side.** When the user's transcript matches a harm topic the
   classifier routes today (for example a multi-day fast, or purging), the
   server cancels the model's reply and gives the fixed safe answer the chat
   gives, spoken.
2. **The Coach's side.** The server checks the Coach's transcript sentence by
   sentence, with the same `containsUnsafeCoachAdvice`. On a match it stops
   the voice at once (it cancels the reply and clears the audio still to
   play), removes the sentence from the written record, and says a fixed
   short line.
3. **What remains:** part of one harmful sentence may be heard before the
   cut. The owner accepts that, or chooses the stricter route: a realtime
   model for conversation only, and anything risky sent to the normal text
   Coach.
4. **Evals:** the existing Coach safety eval cases are replayed against the
   voice prompt (as text) before launch.

## 5. Cost, plan and minute cap

- **Model** _(open, owner; waits on the phone test)_: `gpt-realtime-2.1-mini`
  (about $0.016 to $0.05 a minute, used in the proof) or `gpt-realtime-2.1`
  (about $0.05 to $0.11). Check both against OpenAI's pricing page first.
- **Plan** _(open, owner)_: premium only (like `voiceLogging`) or Coach Pro
  only?
- **Minute cap** _(open, owner)_: a daily cap, counted on the server, claimed
  before each session like the other AI caps (`AI_DAILY_CAPS` in
  `shared/types/premium.ts`). For scale: 10 minutes a day on mini costs
  about $5 to $15 a month per heavy user. Also a cap on how long one session
  can last, so a long conversation's cost doesn't keep growing.
- **Counting:** the server counts real connected minutes (the side channel
  in §2, or the session's start and end), not what the phone reports. When
  the cap is reached the server hangs up, and the voice says so first.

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
- Family data: none (ruling 2026-11-18), the same as the chat.
- Saving transcripts: the written record is stored like chat messages. The
  audio is not stored by us. _(Open, owner: should the written record be
  kept at all?)_

## 7. Phone and accessibility

- Echo cancelling and the loudspeaker: _(waits on the phone test)_.
- Screen readers: V2 is off while one is on. _(Open: same for V3, or a
  tested mode with headphones?)_
- A call or another app taking the audio, the app going to the background, or
  the network dropping: the session ends cleanly and the chat says so. The
  minutes stop counting.

## 8. Build order (once the open choices are made)

1. Privacy: recipients, page, version bump (needed before anything ships).
2. The server session route, with the plan, consent and minute cap, behind
   a server switch that is off by default.
3. The side channel (or the phone relay): tool calls, then the transcript
   screen and the cut-off.
4. The chat mode on the phone: the record, the cards, Stop, and the
   minutes left.
5. Evals, a phone test on iPhone and Android, then the switch on for a small
   group.

## Decisions needed from the owner

| #   | Decision                                                  | Waits on the phone test? |
| --- | --------------------------------------------------------- | ------------------------ |
| 1   | Mini or flagship model                                    | Yes                      |
| 2   | Daily minute cap and longest session                      | No                       |
| 3   | Which plan gets it                                        | No                       |
| 4   | Save cards by tap only, or by voice too                   | No                       |
| 5   | The safety plan in §4, or the stricter route (text Coach) | No                       |
| 6   | Keep the family card out of voice for V3                  | No                       |
| 7   | Keep the written record of voice sessions                 | No                       |
| 8   | V3 with a screen reader on                                | Yes                      |
