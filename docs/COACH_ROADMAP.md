# Coach Roadmap

**Goal:** a Coach that can do what the whole app does from inside the chat, up to
realtime voice and camera ("rung 10"). The screens stay; the chat becomes a
universal remote that can reach every feature.

Agreed with the owner on 2026-11-23. Background study (capability ladder, other
chat apps, coverage table, mockups): https://claude.ai/artifact/FcCeoMj5m1W71JQ34sudZc

## How to use this doc

- Each item is sized to one session and one PR. Size: **S** under a session,
  **M** one session, **L** several.
- Items do not have to go in order. Work the highest-value item whose "needs"
  are ticked. Re-rank after every few items based on what actually gets used.
- An item gets its spec or todo only when it is started, not before.
- Tick the box, and add the PR number, in the same PR that ships the item.
- Every Coach feature is two things: a **tool** (`server/services/coach-tools/`)
  so the Coach can read or change the data, and a **block**
  (`shared/schemas/coach-blocks.ts` + `client/components/coach/blocks/`) so it
  can show it and let the user touch it.

## Where the Coach stood on 2026-11-23

Rungs 1-6 done: streaming, context and memory, read tools, 13 block types,
confirmed writes (write cards for food, plan, grocery, pantry). Rung 7 partly
done (mic button; photos and scans only by navigating to another screen).

## Start here

1. **S1** camera in the message box
2. **T1** form and picker block
3. **V0** realtime voice spike
4. **A1** multi-step jobs

Then re-rank.

## See: the Coach takes photos (rung 7)

- [x] **S1. Camera button in the message box.** Send a plate photo into the
      chat; the reply is an editable portion card. Reuses the photo analysis
      service. Value: high. Size: M. PR #1984. Shipped as the Coach's food log card
      (one row per food, sized to the portion seen; counts are whole portions).
      Left for later: half portions, and showing the photo in the chat.
- [x] **S2. Label and barcode in chat.** Scan without leaving the conversation.
      Value: high. Size: M. Needs S1. PR #2018. The photo button now takes a
      nutrition label or a barcode as well as a meal: the photo is classified
      first, a label is read into a one-serving food card, and a barcode
      number read from the photo is looked up into the same card (with the
      allergy check a scan gets). A follow-up (PR #2021) added a live barcode
      scanner opened from the chat's camera button: the phone decodes the
      number, so no model reads it and no photo credit is spent. Left for
      later: the label's micronutrients (the card carries calories and the
      three macros).
- [x] **S3. Receipt and menu photos.** A receipt becomes a pantry write card; a
      menu becomes a "what should I order" card. Value: medium. Size: M.
      Needs S1.
      Part 1, PR #2048: a grocery receipt photo sent to the chat becomes the
      pantry card, one row per food with its amount and shelf life (a food
      already in the pantry in the same unit is topped up). It follows the
      pantry receipt scan's plan rules and counts toward the same monthly
      scans, and spends a receipt credit as well as the photo credit.
      Part 2, PR #2049: a restaurant menu photo becomes a list of the three
      best-rated dishes, each with rough calories, protein and the reason.
      Dishes rated "avoid" and dishes whose menu text names one of the user's
      allergens are left out (the Coach says how many, naming none); if the
      allergy list cannot be read or checked, no dish is picked, and a user
      with allergies is always told to check with the restaurant. It follows
      the Menu Scanner's plan rules, spends a menu credit and saves the scan
      to the menu history; a photo with no dishes on it is read as a meal.
      The list is the existing suggestion block, so the app needed no new
      card. Left for later: tapping a dish to log it, and follow-up questions
      about the list (later turns see only message text, so the Coach does
      not see the dishes it listed).

## Touch: blocks the user can operate (rung 8)

- [x] **T1. Generic form and picker block.** One block that takes a field
      schema; covers goals, allergies and clarifying questions. Value: high.
      Size: M.
      Part 1, PR #1995: the form block for clarifying questions (pick one,
      pick any, a number); the answers come back as the user's next message.
      Part 2, PR #1998: the goals card (calories, protein, carbs, fat; saved on tap,
      with Undo). Part 3, PR #2002: the allergy card (the Coach's "add allergy" button
      becomes a card with a severity picker, for users who have agreed to
      store health data).
- [x] **T2. Undo for small writes.** Apply a low-risk log at once and offer
      undo; keep confirm cards for large changes. Value: medium. Size: M.
      Done (PR #2058): a food log the user types in the chat, up to three
      foods and 1000 kcal with macros that match the calories, is logged
      during the Coach's tool call and arrives saved, with Undo (open for 5
      minutes). Bigger logs, photo, label and barcode reads, and every other
      card kind still wait on Save. Left for later: the same for small
      grocery adds, and a setting to turn it off.
- [x] **T3. Living blocks.** A block stores a query instead of a snapshot and
      re-reads it, so an old card shows current numbers. Value: medium. Size: M.
      Two cards. PR #2078: the day card (`day_progress`, today or yesterday:
      calories, protein, carbs and fat against the goals). This PR: the week
      card (`week_progress`, the last seven days' calories against the
      calorie goal, with the average of the days logged before today). The
      model asks for one by name and never writes its numbers; the server
      stores the date with the numbers as they were, and the app re-reads
      them (the day card: the day summary and goals Home reads; the week
      card: `GET /api/daily-summary/week`, one request) under the day
      summary's cache key, so a log anywhere updates the card. Until
      the reads arrive (or when one fails) the card shows the reply's numbers
      and says so. Left for later: other living cards (a week of protein,
      the weight trend).
- [x] **T4. More chart kinds and a compare block.** Ring, sparkline, heatmap,
      and two scanned labels side by side. Value: medium. Size: S.
      Part 1 (the chart kinds) done: inline_chart takes "ring" (one to four
      values, each against its own target), "sparkline" (one number over
      time, with an optional goal line) and "heatmap" (one square per day,
      up to 35, a met day marked). They are offered, and kept, only for an
      app that sends the "more_charts" card kind, since an older build drops
      a chart it cannot read. Part 2 (the compare block): a read-only
      get_recent_scans tool lists the latest scans, and the Coach asks for
      `{ type: "label_compare", scanIds: [a, b] }`; the server reads both
      scans for the user and builds the card from the stored numbers, each
      per its own serving with both serving sizes shown (nothing is scaled).
      Offered only for an app that sends the "label_compare" card kind.
      Left for later: a tool that returns several days of intake at once
      (todo P2-2026-11-27), so trend charts have real data.

## Act: the Coach does more on its own (rung 9)

- [x] **A1. Multi-step jobs.** "Plan my week and build the grocery list" as one
      chained run with one combined approval. Value: high. Size: M.
      Done in PR #2005: the meal plan card takes the shopping as well (a
      ticked section naming what the kept meals need, with a list picker), so
      one Save plans the meals and adds the shopping and one Undo reverts
      both. A grocery call in the same turn is turned away in favour of that
      card. Only this one job is chained; other pairs still take two turns.
- [x] **A2. Proactive Coach.** The Coach starts a conversation by push
      notification. One trigger first (expiring pantry items), with a strict
      daily cap. Value: high. Size: L. PR #2045. At 16:00 the user's time,
      a user with pantry tracking whose food expires within a day gets one
      push ("Use it before it goes"); tapping it opens a new conversation
      that starts with the Coach's message. The push only counts the items;
      their names are in the conversation, not on the lock screen. The wording is fixed (no model
      call). At most one a day, none on a day the Coach already pushed a
      commitment follow-up, and each item is named once. A switch in Coach
      reminders turns it off. Left for later: more triggers, and the
      notification spec's quiet hours and one-nudge-a-day choice across all
      categories (this trigger enforces its own cap).
- [x] **A3. Fill the coverage gaps.** Family profiles, reminders, and the
      weekly report as a block. Value: medium. Size: M each. Needs T1.
      Part 1, the weekly report as a block: a `get_weekly_reports` tool
      (the latest six reports, and one in detail) and a `weekly_report`
      card the server builds from the stored report (the week, its
      headline, the days logged, the meals and the protein goal days); a
      tap opens the full report on the Profile tab.
      Part 2, reminders: a `set_reminders` tool and a `reminders` write card
      that switch the four Coach Reminders types (meal logging nudges,
      commitment follow-ups, the daily check-in, expiring food) on and off,
      as the settings screen does; nothing changes until Save, and Undo puts
      them back. Reminders the user sets for a time of their own are not in
      the app yet, so the Coach says so.
      Part 3, family profiles (owner ruling 2026-11-27): an
      `add_family_member` tool and a `family` write card that adds one
      person the user named, with the nine common allergens; the user picks
      each severity and taps Save, and Undo removes the person. Stored
      profiles are never sent to the model, which hears only why no card was
      made (the family is full, the allergies need consent, or the name is
      taken). Editing someone stays on the Family screen.

- [x] **A4. The Coach reads the family.** The Coach can read the stored
      family profiles (names and allergens), refer to people by name, and
      note an allergy the user volunteers in the chat (owner ruling
      2026-12-04, which replaces "never sent to the AI" for the Coach).
      Value: high. Size: M. Spec:
      `docs/superpowers/specs/2026-12-06-coach-reads-family-design.md`.
      Done in three PRs: the privacy page and AI sharing notice first
      (#2274), then the server (#2276), then the app (#2277). A `get_family`
      read tool the Coach calls before suggesting food returns each
      person's name and allergies with their severities; the note on a
      profile is never sent. An allergy the user volunteers for someone
      already in the family becomes a Save card that adds it to that
      profile ("Add to Ivy's allergies"); the user picks the severity, and
      Undo takes it back. It is never stored as a notebook note. The Coach
      gives no allergy warnings: the user stays in charge of what is safe.
      AI meal plan generation still gets only the headcount. Seen on the
      iOS simulator only, not yet on a phone.

## Speak: the road to rung 10

- [x] **V0. Realtime voice spike.** Research only, no feature. Answer: which
      provider carries realtime audio (models go through OpenRouter today, which
      may not), which React Native native module it needs, and what a minute
      costs. Value: de-risks the goal. Size: S. PR #2164. Findings:
      `docs/superpowers/specs/2026-11-30-realtime-voice-spike.md`. OpenRouter has no
      realtime session, so V3 needs OpenAI Realtime (a new direct route) or
      Gemini Live on Vertex (the backup provider, but a new model); either
      needs an owner ruling. The phone needs `react-native-webrtc` (or
      LiveKit's SDK with a server agent); echo cancelling on the speaker is
      the riskiest part and needs a real-phone proof first. A conversation
      minute costs roughly $0.01 to $0.11 depending on the model, more as a
      conversation grows, so V3 needs a minute cap. A realtime model speaks
      before its transcript can be screened, so V3 also needs a safety plan.
- [x] **V1. Cook mode.** Step cards with timers, read aloud with `expo-speech`.
      Value: high. Size: M. PR #2030. A full-screen cook view opened from the
      Coach's recipe card ("Cook") and from the recipe page ("Start Cooking"):
      the ingredients, then one step per card, read aloud, with timers read
      from the step's own wording. Left for later: an alarm while the app is
      in the background, and the Coach offering cook mode itself (its prompt
      does not describe the link yet).
- [x] **V2. Hands-free turn-taking.** Listen, transcribe, reply, speak, with no
      tapping. Value: high. Size: M. Needs V1. PR #2037. A headset button in
      the chat starts a loop: the Coach listens, sends what it heard, reads
      the reply aloud, then listens again. It stops on a tap, on typing, when
      nothing is heard, on an error, or when the app leaves the screen. The
      microphone is closed while the Coach speaks (the phone has no echo
      cancelling here), so the user cannot talk over a reply; that is V3.
      Off when a screen reader is on. Left for later: a wake word, and
      answering a card (a form, a food log) by voice.
- [ ] **V3. Realtime voice.** Interruptible spoken conversation. Value: high.
      Size: L. Needs V0. Provider: OpenAI Realtime direct (owner ruling
      2026-11-30). Step 1, the echo-cancelling proof (PR #2168): a dev-only
      test screen (Settings, development builds) that talks to OpenAI
      Realtime over WebRTC, with a server route that mints a one-minute key;
      no Coach features. Owner's phone test passed 2026-12-06 on the
      Samsung (loudspeaker and headphones: barge-in clean, no phantom
      speech); not run on the iPhone or the earpiece. Model: mini. The
      server-side test (join, transcripts, cancel, hangup) passed on a
      laptop 2026-12-06. Build (plan
      `docs/superpowers/plans/2026-12-06-coach-realtime-voice-v3.md`):
      privacy #2286, server route #2288, sideband #2289, phone chat mode
      #2291, all merged by 2026-12-07; voice eval #2294 and the voice-rule
      fix #2296 (safety held; personalization and tone level with chat).
      Samsung remote checks passed 2026-12-07. Still owed: the voice checks
      on the Samsung and the iPhone (spec §8, step 5); the server switch
      stays off until then. Spec (tools and cards, the safety cut-off, the model and the
      minute cap, the owner's decisions):
      `docs/superpowers/specs/2026-12-03-coach-realtime-voice-design.md`.
- [ ] **V4. Live camera while talking.** Point at a shelf and ask about it.
      Value: high. Size: L. Needs V3 and S1.
- [x] **V5. On-device OCR pre-read.** Read label text on the phone before
      upload, for speed, cost and privacy. Value: medium. Size: M. Needs S2.
      PR #2055. Before a chat photo uploads, the phone's own text reader
      (ML Kit, as on the Scan screen) reads it. When the text is plainly a
      nutrition panel (its "Nutrition Facts" heading, and calories, protein,
      carbs, fat and a serving in grams or millilitres all read off the
      print), only those numbers are sent: the photo stays on the phone, no
      model is called and no photo credit is spent. The reply is the same
      one-serving food card a label photo gets, named "Packaged food" (the
      panel shows no name), with the same allergy reminder. Anything less
      certain uploads the photo as before. Left for later: the label's
      micronutrients, and the other photo kinds (a receipt or a menu read on
      the phone).

## Converse: the chat and its cards become one conversation

Agreed with the owner on 2026-12-04. Today a later turn sends the model only
a reply's text, so the Coach cannot see the cards it showed.

- [x] **C1. The Coach sees its cards.** Each card in the recent history is
      described to the model in one short line: what it showed and its state
      now (saved, undone, changed). Server only. Value: high. Size: M.
      Spec: `docs/superpowers/specs/2026-12-04-coach-sees-its-cards-design.md`.
      Built in #2245.
- [x] **C2. The Coach knows what was tapped.** The app reports taps on a
      card with the next message; the server checks each against the stored
      card. The Coach never replies to a tap by itself. Value: high. Size: M.
      Needs C1. Same spec. Built in #2246; the app half needs an OTA.
- [x] **C3. Saved animation.** A write card folds into its receipt on Save.
      App only, no model call. Value: medium. Size: S. Same spec. Built in
      #2247 and seen on the iOS simulator (light, dark, reduced motion); not
      yet seen on Android or a phone; needs an OTA.
- [x] **C4. Card outlines while the reply types.** Narrower than first
      written ("a card fills in as the reply arrives"): a measurement showed
      the finished cards reach the app 1.3 to 2.8 s before the text has
      typed out, so the app holds each card's place with an outline during
      that time and the card takes its place when the typing ends. App only,
      no server change, no model call. Value: medium. Size: S. Spec:
      `docs/superpowers/specs/2026-12-04-coach-streaming-cards-design.md`.
      Seen on the iOS simulator (light, dark, reduced motion) with the day
      card and a food receipt; not seen with a list, a chart or a card
      waiting for Save, nor on Android or a phone; needs an OTA.
- [x] **C5. Composed layout block.** The model arranges components from a
      fixed set and names the data; the server fills the numbers. Value:
      high. Size: L. Spec:
      `docs/superpowers/specs/2026-12-06-coach-layout-block-design.md`.
      Built in #2269 (server) and #2272 (app). The `layout_panel` card is
      offered only to an app that sends it in its card kinds. Seen on the
      iOS simulator (light and dark); not yet on a phone.

## Grow: cards become mini apps

Agreed with the owner on 2026-12-09. Today a card belongs to one message: it
scrolls away with it, changes only through a new model turn, and stays in the
chat. These items let a card grow, stay in view, act on its own, change in
place and leave the app. Background study (what MCP Apps, the OpenAI Apps SDK,
A2UI and AG-UI standardised in 2026, and why native cards from a fixed set stay
the right choice here): `docs/cowork/coach-mini-apps.md` on the owner's machine
(not in git). Owner choices of 2026-12-09 are in `docs/OWNER_RULINGS.md`.

- [ ] **M1. Open a card full height, and pin one card.** A card that has more
      to show opens in a sheet over the chat; a living card can be pinned in a
      slim strip above the message box, one pin at a time. App only, no model
      call. Value: high. Size: M. Spec:
      `docs/superpowers/specs/2026-12-11-coach-card-sheet-and-pin-design.md`.
- [ ] **M2. Card actions that skip the model.** Ticking a grocery item,
      scaling a recipe, swapping a plan day: a named action on the card goes
      straight to the server, which checks it against the stored card and
      returns the card's new state. The model never sees these actions, so the
      Coach's tool list does not grow; the result joins the C2 tap report.
      Real writes still go through Save and Undo. Value: high. Size: M. Needs
      its own spec.
- [ ] **M3. The Coach changes a card already on screen.** "Make it 3 eggs"
      edits the unsaved card instead of sending a new one, with Undo to the
      card as it was. Only cards the user has not edited by hand (owner,
      2026-12-09); for an edited card the Coach sends a new one. Saved cards
      stay as receipts. Value: high. Size: M to L. Needs C1. Needs its own
      spec.
- [ ] **M4. Cook mode on the Lock Screen.** The current step and its timer
      as a Live Activity, so the timer keeps going with the phone locked
      (V1's "left for later"). Adds `expo-widgets`, a new native target that
      ships in a build, not an OTA. In launch scope, no longer after M1 to M3
      (owner, 2026-12-26; spec 2026-12-26-coach-v2-phase6-finish-design.md). The
      same work can put the day card on the home screen. Value: high.
      Size: M.
- [ ] **M5. Picked items become chips in the message box.** Lists get
      checkboxes; picked items show as chips above the message box and go
      with the next message as references, so "compare these" needs no
      retyping. Closes S3's "tapping a dish to log it". Value: medium.
      Size: S.
- [ ] **M6. Cards that can be worked by voice.** Each card kind gives a short
      spoken summary and the actions that are safe by voice, for V2 and V3.
      Cards that save by tap only stay so. Value: medium. Size: M.
- [ ] **M7. Card use numbers.** Per card kind: shown, opened, pinned, acted
      on, saved, undone, ignored, rolled up weekly, to decide which cards to
      grow or cut. Value: medium. Size: S.

## Deliberately out of chat

Account, password, two-step sign-in and payments stay on their screens, out of
the model's reach.

## Standing cautions

- Every added tool lengthens the prompt and makes tool choice less reliable;
  keep routing tools by intent (`coach-intent-classifier.ts`).
- Images cost far more tokens than text; realtime voice costs the most.
- Proactive messages need rate limits or they become nagging.
