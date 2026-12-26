# Owner rulings

Decisions the owner has already made. They are final: don't re-ask them, don't re-propose the
rejected options, and don't raise the "not unprompted" items unless the owner brings them up.
Each line gives the date it was decided, so a newer ruling wins over an older one.

This file exists so cloud and fresh sessions (which don't see local agent memory) stop re-opening
settled questions. When the owner makes a new lasting ruling, add a line here in the same PR or the
next one. This repo is public: write the decision and its reason, never account names, keys, IDs or
user data.

## Standing working rules

- **Always roll forward** (2026-09-17). A defect found after merge gets a fix PR. Never revert a
  merged commit and don't offer to. Say plainly the defect is live until the fix lands.
- **One review pass per PR, plus at most one confirmation pass** after in-place fixes
  (2026-09-22, refined 2026-10-30). Details: `docs/AI_WORKFLOW.md` → Review Policy.
- **`/code-review medium` runs beside the reviewer roster on large main-session PRs**
  (2026-12-04, after a five-PR trial). It is part of the one pass, not a second one, and the
  roster is not cut down. Details: `docs/AI_WORKFLOW.md` → Review Policy.
- **Harness freeze covers only guard changes that add real CI time** (2026-10-16, restated
  2026-10-30). Other hook/guard edits are not frozen. Guard bypasses go to
  `docs/harness-residuals.md`, never a todo.
- **OTA updates are published only when the owner asks.** Offer once when relevant, never publish
  unasked.
- **Eval runs and other paid AI calls need the owner's OK first**, with a quoted cost.
- **Unused is not removable** (2026-11-05). Code that looks unused may be unfinished work: record
  it, report built-but-unwired code as "confirm intent", never delete a feature.
- **No paid CI runners** (2026-11-12). E2E must work on the free macOS runner. Running E2E
  overnight on the owner's Mac is deferred; raise only if asked.
- **Never edit `ios/` or `android/`** (Expo CNG, 2026-10-16). Native config lives in `app.json`
  and `plugins/`; `npx expo prebuild --clean` is safe.
- **The app has no users yet** (2026-10-06). Don't design allowlists, staging or
  old-binary compatibility gates "to protect users". Prod flag flips still need the owner's yes.
  Re-check after public launch.

## Product and safety

- **Oats are a gluten (wheat) risk everywhere** (2026-10-16), as a derived keyword (moderate and
  severe flag, mild doesn't). No "certified GF oats" carve-out. After any allergen keyword change:
  OTA, then the prod allergen backfill, then a server restart.
- **The coach blocks real harm only; normal food talk is never blocked** (2026-11-29). The coach
  output screen reads no calorie figure: a meal or a whole-day number passes at any size. Still
  blocked: multi-day fasts (48 hours, two days or longer), dry fasts and water-only fasts; purging,
  making yourself vomit, pro-ana; laxatives or diet pills for weight loss; DNP; a diagnosis or a
  medication change. A 24-36 hour fast and diet styles ("zero-carb", "eliminate all carbs") pass.
  The coach's system prompt no longer tells it to refuse plans under 1,200 a day. Kept as they are:
  the refusal of a user's own request for a whole-day plan under 1,200 (the intent classifier's `calorie_restriction_below_1200` routes it to the prompt's DECLINE case, which names it),
  the 1,200 goal minimum, and the notebook rule. Replaces the same day's "not the food police"
  meal rule and the 1,200 output floor. Don't propose new calorie or meal-size blocks.
- **"Possible allergen" level** (2026-11-15): ambiguous foods (cookies, chocolate, pesto…) warn for
  all nine allergens. A possible match is hidden from "Safe for me" for moderate/severe allergies
  and shown with the warning for mild. A possible match never removes a diet icon; only a definite
  match does.
- **Family members' allergens are not sent to the AI** (2026-11-18; for the Coach, replaced on
  2026-12-04 by "The Coach may read family profiles" below; still current for AI meal plans). Family meal plans send only the
  headcount; the client's per-person clash warning is the safety net. Grocery items derived from
  family-only meals reaching the coach's grocery tool is accepted. Any new AI reader of family
  data needs a fresh ruling.
- **Coach family card** (2026-11-27; its "never sent to the AI" and "never learns which names
  exist" parts are replaced on 2026-12-04 by the entry below): the Coach may propose adding ONE new family member from what
  the user typed in the chat (a name and the nine common allergens; the user picks each severity and
  taps Save). Stored family profiles are still never sent to the AI; the Coach hears only why no
  card was made (the family is full, or allergies need health-data consent). A name already taken
  is refused at Save, on the card, so the Coach never learns which names exist. Editing or reading
  existing profiles from the chat needs another ruling.
- **The Coach may read family profiles** (2026-12-04; owner: "Allergens should be sent to the
  coach. If they are volunteered in the chat by the user the coach can make a note. Store profile
  list should be readable." and "If the name is entered in the profile and on the card the coach
  use it and refer to it by name"). For the Coach, this replaces the 2026-11-18 and 2026-11-27
  lines above: the Coach may read the stored family profiles (names and allergens), refer to
  people by name, and save a note when the user volunteers a family member's allergy in the chat.
  Not changed by this ruling: AI meal plan generation still gets only the headcount. Before the
  stored-profile read reaches users, the privacy page and the AI sharing notice
  (`shared/lib/ai-sharing.ts`) must say that family members' names and allergens go to the AI
  provider. Work: Coach roadmap A4 (own spec); the family card's history line is in
  `docs/superpowers/specs/2026-12-04-coach-sees-its-cards-design.md`.
  2026-12-06: the Coach reads the family with a lookup tool before it suggests food. A family
  member's allergy the user volunteers in the chat becomes a Save card that adds it to that
  person's profile, never a Coach note. The profile note is never sent, and the Coach's replies
  carry no allergy warnings.
- **Coach food card** (2026-11-15): counted units ("egg", "slice") keep the coach's own estimate;
  don't add a per-unit weight to the `log_food_item` tool.
- **The app is redesigned as "Line"** (2026-12-24; owner approved the spec). Replaces "Keep the current
  design" below, "Not a redesign" and the "stage" in "The Coach becomes the app", and the message box,
  user bubble, greeting lockup and coach mark lines of 2026-12-14 and 2026-12-15. No cream, no Poppins. A Coach card is
  one row that opens a part at a time. People choose from seven colours; orange (`#B5451C`) is the
  starting one. Text stays small. Controls hidden in rolling sentences are rejected: don't propose them
  again. **Picked 2026-12-24 and 25:** calm motion (no bounce, no confetti); one line that waits, fills
  and ticks, with solid small controls; food is logged with a slide; the logo is "Words" (two lines above
  a bowl) with the name in Lexend; pages have a Coach button, not a message line; scanning is
  an icon, not a wide button; the recipe page keeps a full-width photo and all of today's functions; each
  person's avatar is a different colour; the rebuilt Coach's cards are restyled, not rebuilt. Order:
  colours, lettering and logo, then the shared controls, the chat, the cards, new mini apps, then the other
  screens. Spec: `docs/superpowers/specs/2026-12-24-line-redesign-design.md`.
- **Keep the current design** (2026-10-29; REPLACED 2026-12-24 by the line above). No identity pass or redesign; don't borrow ideas from
  the old direction boards. Restyle within `client/constants/theme.ts` and existing shared
  components, matching neighbouring screens.
- **Coach chat: five held-back changes approved** (2026-12-14), partly overriding the line above
  for these items only: starter prompts on every empty chat (the opening brief's short form keeps
  its chips, overriding the 2026-11-08 brief spec; REVERSED later the same day: the empty chat
  shows no starter prompts, and the brief is a plain bubble with only its answer chips); one composer capsule with the camera and
  headphones inside the field; a softer user bubble and a real coach mark instead of the avatar
  dot; a lighter focus ring app-wide (REPLACED 2026-12-25 by the approved Line plan: a grey outline
  at rest and a thicker ring while typing; chat composers keep the light one); the tab bar hides
  while the iOS keyboard is up.
- **Coach empty chat: greeting lockup** (2026-12-14, after chat-app research): the coach mark
  above the centred greeting, the day's recap as a grey line under it; the bubble holds only the
  check-in question, white with a hairline (never the user's tan), right on the composer with its
  chips; the header's thread chips hide on the empty chat behind a Conversations icon.
- **Coach chat as a full-height sheet** (2026-12-15, after ChatGPT/Mobbin research and mockups;
  owner: "Ok I like C"). Replaces the header parts of the two lines above. The Coach opens as a
  full-height sheet over the current tab and closes with a swipe down (or a Close button, or back)
  to that tab; the Coach button stays in the tab bar. Header: menu left, new chat right, small
  thread title; no "Coach" title, no thread chips, no Conversations icon (they move to the menu).
  Composer: "+" (photo, barcode), mic in the field, one orange button. The check-in bubble keeps
  only its question; its answer buttons show only while the text field is focused (owner: "they
  can appear when I click the text area"). Plan: `docs/superpowers/specs/2026-12-15-coach-chat-sheet-design.md`.
- **The Coach becomes the app** (2026-12-15, after research, mockups and a build plan; owner:
  "ok, ready", then on the mockups "I like it"). Replaces the header, "new chat" button and thread
  list of the line above once the new home ships. The Coach is one continuous chat (day dividers, a
  day pill with jump-to-date, search; recipe chat and remix stay as side chats; old conversations
  merge into the timeline by date; chat is kept forever by default, with a setting). The tab bar
  goes away; other areas open from a side drawer (Today, Recipes, Plan, Grocery, Pantry, Family,
  Progress, then Search, Side chats, Settings). The newest rich card shows large on a "stage" and
  older cards shrink to one-line receipts with Undo. Mini apps are hand-built hero cards plus cards
  the Coach composes from a fixed kit of parts (no AI-written code; buttons only from a fixed action
  list; the server fills every number). **Not a redesign:** the owner said "we are not redesigning
  the app. please base mockups on the current look and feel", so the "Keep the current design" line
  above stands; the new layouts, controls (sliders, steppers, chips), motion and haptics use today's
  tokens. No animated Coach character for now (owner: needs more practice making them). Built
  beside today's Coach behind a `coachV2` switch, in phases. Mockups:
  https://claude.ai/artifact/5joqVHP3Fd5SdBh4rV9ATj; plan: https://claude.ai/artifact/BhgNVLTriAC2xyTcwSqFXQ.
- **Free gets everything that makes no AI call** (2026-12-22). Owner: "Free can see and use anything
  that does not use or make AI calls." Gate a feature on Pro only when using it costs AI money.
- **Launch ships only the new Coach, on cloud AI** (2026-12-22). Owner: "When I launch there won't
  be a switch. There will only be the new chat interface." The `coachV2` switch is temporary, and
  launch waits for the new Coach. Owner, same day: "On device AI in the chat is not viable just
  yet." It is a later goal, not launch scope. Cloud and on-device scope:
  `docs/coach-chat-v2/README.md`; the build follows the Coach v2 phase specs in
  `docs/superpowers/specs/`.
- **Coach day notes: yes, with Coach Pro only** (2026-12-24). The Coach writes a short AI note about
  each day the user chatted. It runs under the existing AI permission and health-data consent, with a
  switch to turn it off and a delete button for every note.
- **The AI notice is built into the new Coach** (2026-12-24, for Washington's HB 2225, in force
  2027-01-01): "this is AI, not a person", at the start and every three hours, for everyone, and every hour for
  users known to be under 18. Whether
  the law applies, and its other duties, wait for a lawyer. Spec for both:
  `docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md`.
- **Auth** (2026-10-12): password minimum is 8 for everyone (breach check stays); no forced stop at
  sign-in, ever; two-step is optional and by emailed code only. Don't re-propose authenticator
  apps, recovery codes or a 15-character policy. A wrong identity-token key keeps the server running
  and alerts; it never refuses to start. Judge new auth friction by "would a first-time user
  delete the app?"
- **Scan cost cap** (2026-11-05): unconfirmed analyses get a separate claim-first cap (photo
  analysis 100, receipt scan 20); the daily scan limit is unchanged. Cook-mode round-then-sum is
  accepted.
- **Coach's notes are used only while the health-data consent is on record** (2026-11-24, coach
  chat audit). Owner: "If consent is withdrawn we should not do it"; for the existing notes, "Ask
  the user what they want to do with it". At withdrawal the app asks whether to delete the notes or
  keep them. Until the consent is given again Coach reads none, saves none and sends no commitment
  reminders; the user can still see and delete kept notes. A user who never answered the consent
  question is paused the same way (owner, later the same day: "Pause them too").
- **Coach's notes hold no medical conditions and no medications** (2026-11-25, coach chat audit).
  Owner: "I don't think it is appropriate to keep info like that in the notes, if the user is
  diabetic it should be known from onboarding, as for the meds I would say do not keep." Enforced
  in code for the notes Coach extracts and the ones a user types
  (`server/lib/health-note-screen.ts`). The onboarding conditions stay on the profile.
- **Launch includes a log of what was sent to AI companies** (2026-12-25). Settings → What was sent to
  AI. It lists kinds of data, never the words or photos, keeps 90 days and is free for everyone. Spec:
  `docs/superpowers/specs/2026-12-25-ai-send-log-design.md`. Built before Coach day notes, whose
  privacy-page wording the owner approved the same day.
- **Coach is told the profile's health conditions** (2026-11-25). Owner: "Coach needs access to
  on-boarding info to function properly." The conditions go into Coach's context beside the goal,
  weight and activity level (`buildAboutUser` in `server/services/coach-context-builder.ts`), which
  sends them to the AI companies that run Coach. The privacy pages already name health conditions
  for AI coaching. The GLP-1 profile fields are still not read (owner, same day: "leave GLP-1 out").
  Coach does not add "check with your doctor" to an ordinary food answer because of a condition on
  the profile (owner, same day: "I don't like the repitition").
- **Privacy page date, not the consent version** (2026-11-24). The notes wording change moved the
  pages' effective date to November 24, 2026. `HEALTH_CONSENT_VERSION` stays at `2026-11-10`:
  nobody is asked to agree again (owner: "Date only").
- **Coach cards as mini apps** (2026-12-09, roadmap "Grow" M1 to M7). One pinned card at a
  time; a new pin replaces the old. The Coach may change an unsaved card only if the user has not
  edited it by hand; otherwise it sends a new card. The composed layout stays the project's
  own spec, not the json-render library (as C5 was built).
- **Lock Screen cook mode, home screen widgets and the Android live notification are in launch**
  (2026-12-26, owner: "No this cannot wait. Add missing pieces then delete"). Replaces the 2026-12-09
  ruling that Lock Screen cook mode waits for M1 to M3. The same answer sets the order for the old
  Coach: add what the new one is missing first, then delete the old one, after the owner has seen the list.
  iPhone cooking timers ring through silent and Focus with Apple's alarm (AlarmKit, iOS 26 and up; owner,
  same day).

## AI providers

- **Backup route is Vertex direct, Gemini 3.8 Flash, for every row** (2026-11-02). OpenRouter stays
  primary for text rows. No OpenAI-direct fallback anywhere. The privacy page must say Google may
  keep data for a limited period; never claim zero retention for Vertex (2026-10-20).
- **Stay on `gemini-3.8-flash`** (2026-11-15). No trial of or switch to newer Gemini models; don't
  raise new Gemini releases unprompted.
- **The gpt-4o/mini primary migration (Azure deadline 2027-04-14) waits** for the owner's own
  research (2026-11-03). Don't start it or push for it.
- **Realtime voice uses OpenAI Realtime direct** (2026-11-30; owner: "Open AI real time"). An
  exception for realtime voice (Coach roadmap V3) only: text rows stay on OpenRouter with the
  Vertex backup, and "no OpenAI-direct fallback" still holds for them. Before it reaches users,
  OpenAI must be named in `AI_RECIPIENTS` and on the privacy page (see server/CLAUDE.md,
  `VOICE_TRANSCRIPTION_ENABLED`). Still open: the mini or the flagship model (after the phone
  test).
- **Realtime voice product rules** (2026-12-03, answers to the V3 spec skeleton,
  `docs/superpowers/specs/2026-12-03-coach-realtime-voice-design.md`): premium only; 20 minutes a
  day and 10 a session, counted on the server; a card saves by a tap or by a spoken yes to the card
  the voice just read back (Undo stays), except the allergy card, which saves by tap only; the
  family card stays out of voice; the written record is kept like chat messages (the audio is never
  stored). Safety takes the stricter route: the user's words are checked before the voice answers,
  and a harm topic goes to the text Coach in writing; the Coach's own speech is screened as a
  backstop. The 2026-11-29 rule (block real harm only) is unchanged.
- **Image generation is Runware only** (2026-10-18).
- **Spoonacular is discovery only** (2026-10-12/19): its results are never shown; only recipe
  titles feed inspired-recipe prompts. Any cache of Spoonacular data needs their written permission
  first; storing anything beyond id/title/image is a licensing question for the owner.

## Architecture

- **Storage modules delete their own R2 images** (2026-11-06): write first, delete after commit,
  fire-and-forget. Don't re-raise "external I/O in the data layer" for these sites
  (`docs/rules/architecture.md` records the exception).
- **zod 4 + drizzle-zod 0.8 migration is sanctioned** (2026-11-09). Keep the body-shape guard
  regardless.
- **`@expo/cli` runtime-version cache patch stays** (2026-11-02). Regenerate it at each SDK bump.

## Web app

- **The web app is its own product, centred on Cookbook Creation** (2026-10-12). It does not mirror
  the mobile app. Stack locked: Astro + React islands, our own cookbook editor, the existing
  Express/Postgres as the single source of truth and the only auth. No CMS (EmDash, Payload and Puck
  were rejected).
- **The web app also gets a Meal Plan tab** (2026-12-02): the phone's planner, a few days (not the
  full week) with a right-hand pane that stays open and shows the clicked day, meal or add menu.
  The pane holds the app's existing interfaces; the meal pane is for changing the meal, not the
  whole recipe. Spec: `docs/superpowers/specs/2026-12-02-web-meal-planner-design.md`.
- **The landing page is in the build plan; the Cookbook Studio is a placeholder only for now**
  (2026-12-02). Owner: "placeholder only for the studio. thats a big project and is out of scope."
  Don't plan or start editor, PDF, print or pricing work until the owner reopens it. Spec:
  `docs/superpowers/specs/2026-12-02-web-landing-page-design.md`.
- **Web sign-in** (2026-12-03): a cookie page scripts cannot read, set by the API host; email or
  username and password first, Google and Apple on the web later. The web app lives at
  `ocrecipes.com` (not `app.`). Web "Sign out" ends that browser's sign-in only. No account creation
  and no "trust this browser" on the web in the first release. The privacy page gains one sentence
  about the cookie; no consent banner. Spec:
  `docs/superpowers/specs/2026-12-03-web-sign-in-design.md`.
- **Books contain only the user's own recipes and OCRecipes-authored ones** (2026-10-12),
  server-enforced.
- **The website is hosted on Railway** (2026-12-04), as a second service in the same project as
  the API, not on Cloudflare as the earlier web specs say. Setup: `web/README.md` → Hosting.
- **pen.dev is deferred until the web work starts** (2026-09-27). Don't pitch it for the native app.

## Don't raise unprompted

- Store launch-prep gaps (agreements, ratings, listings, Google OAuth consent screen
  publishing): not until the owner says launch is near (2026-10-31).
- Nightly E2E failures: the owner considers the E2E work done (2026-11-06). Mention only if a
  required check on a PR you're landing fails because of it.
- The recipe-quality prompt experiment: parked until the owner says to resume (2026-11-15).
- On-device recipe import device checks: parked until the owner brings it up (2026-11-09).
- Simulator-only visual glitches with no device sighting: mention once at most.
