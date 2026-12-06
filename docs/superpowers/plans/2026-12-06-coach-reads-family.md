# The Coach reads the family (A4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Coach looks up the user's family (names, allergies with severity) before suggesting food, and offers a Save card that adds a volunteered allergy to someone already in the family, with the privacy disclosure shipped first.

**Architecture:** A read-only Coach tool `get_family` gated per request on the plan's family feature and the user's family-planning switch. A second variant of the existing `family` write card (payload gains `profileId`) adds allergens to an existing profile, offered through a new model tool `add_family_allergy` only to apps that send the new `family_allergy` card kind. Disclosure (in-app notice + both policy pages) is its own PR and must be live before the server PR merges.

**Tech Stack:** Express + Drizzle (server), zod schemas in `shared/`, Expo/React Native client, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-coach-reads-family-design.md`

## Global Constraints

- Family data reaches the model only through `get_family` (and the card's own line). Never the profile `note`, never profile ids in `get_family` output.
- Allergies in `get_family` only while the user's health-data consent is on record; otherwise names only.
- `get_family` offered only when `features.familyProfiles` AND the user's `familyPlanningEnabled` are both true, decided per request.
- Name matching for the allergy card: trimmed, case-insensitive, exact (`sameName` in `server/services/write-cards/family.ts`).
- The Coach never picks a severity; the user picks each on the card. Only the nine allergens in `allergenIds`.
- No warnings, refusals or nags about family allergies added to any prompt text.
- AI meal plan generation is untouched (headcount only).
- `HEALTH_CONSENT_VERSION` does not move. `AI_SHARING_VERSION` becomes `"2026-12-06"`.
- Slice order: PR A (Task 1) merged and live on `ocrecipes.com/privacy` before PR B (Tasks 2–4) merges; PR C (Task 5) after PR B is deployed. OTA only on the owner's ask.
- Strict TDD, single-file `npx vitest run <file>`; never `test:run`, `check:types`, `lint`. Never edit `ios/` or `android/`.

## Review Focus

1. The user types "sam" or " Sam " for a stored "Sam": the card targets Sam; "Samuel" is never matched. (Task 4 test `matches names trimmed and case-insensitive, never a prefix`.)
2. Consent withdrawn after the card was shown: Save fails with the consent error, nothing written. (Task 4 test `save refuses when consent was withdrawn since the card was built`.)
3. Sam deleted on the Family screen before Save: card error "Sam is no longer in your family.", nothing written. (Task 4 test `save fails cleanly when the person was deleted`.)
4. Sam already has egg (mild) and the Coach proposes egg: egg is left off the card, his mild stays mild; only egg proposed → no card, refusal `nothing_new`. (Task 4 test `leaves off allergens the person already has`.)
5. An app build without `family_allergy` in `cardKinds`: `add_family_allergy` is never offered, `get_family` still is. (Task 2/4 tool-list tests.)

---

## PR A — disclosure

### Task 1: In-app notice and policy pages say the Coach reads the family

**Files:**

- Modify: `shared/lib/ai-sharing.ts` (`AI_SHARED_DATA`, `AI_SHARING_VERSION` + dated comment)
- Modify: `site/privacy/index.html` (family paragraph near line 38, OpenRouter row near line 85, `Effective` line → December 6, 2026)
- Modify: `site/health-privacy/index.html` (family row line 33, shared-categories sentence line 45, `Effective` line → December 6, 2026)
- Modify: `docs/OWNER_RULINGS.md` (append to "The Coach may read family profiles": read before suggesting; volunteered allergy → card on the profile, not a note; 2026-12-06)
- Test: `shared/__tests__/site-privacy-family-profiles.test.ts`, `shared/lib/__tests__/ai-sharing-disclosure.test.ts`

**Interfaces:** Produces the live policy text PR B's gate checks for.

- [ ] **Step 1: Change the tests first.**
  - In `site-privacy-family-profiles.test.ts`, replace `says family profiles are not sent to AI providers` with `says the AI coach receives family names and allergies when it looks them up`:
    ```ts
    expect(page).not.toContain(
      "Family profiles are not sent to the companies that run our AI.",
    );
    expect(page).toContain(
      "When it looks them up to suggest food, the AI coach receives the names of your family profiles and their allergies, with how severe each is. The note on a profile is never sent, and AI meal plans receive only the number of people.",
    );
    ```
  - Health page: replace the `We do not share this category with anyone.` assertion with `expect(page).toContain("We share this category only with the AI coach's providers, when the coach looks it up to suggest food.")` and `expect(page).not.toContain("We do not share this category with anyone.")`.
  - In `ai-sharing-disclosure.test.ts` add: `expect(AI_SHARED_DATA.join(" ")).toMatch(/names and allergies of your family profiles/)` and `expect(AI_SHARING_VERSION).toBe("2026-12-06")`.
- [ ] **Step 2:** Run both files. Expected: FAIL on the new assertions.
- [ ] **Step 3:** Edit the copy so the tests pass. `AI_SHARED_DATA` gains: `"The names and allergies of your family profiles, when Coach looks them up to suggest food"`. The OpenRouter row gains "and, when it looks them up to suggest food, the names and allergies of your family profiles". The health page's shared-categories sentence gains "family members' allergies (when the coach looks them up)".
- [ ] **Step 4:** Run both files plus `shared/__tests__/site-privacy-coach-pantry-grocery.test.ts`, `client/screens/__tests__/AiSharingScreen.test.tsx`, `server/storage/__tests__/ai-sharing.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `docs(privacy): the Coach reads family names and allergies (A4 disclosure)`. PR, one review pass, CI, merge.
- [ ] **Step 6 (gate for PR B):** After merge, fetch `https://ocrecipes.com/privacy` and confirm it contains "the AI coach receives the names of your family profiles". Record the result in the ledger; quote it in PR B's body.

---

## PR B — server

### Task 2: `get_family` read tool and its per-request gate

**Files:**

- Modify: `server/services/coach-tools/family.ts` (new `getFamilyTool`, add to `FAMILY_TOOLS`)
- Modify: `server/services/coach-tools.ts` (`TOOL_ORDER` gains `"get_family"` beside `add_family_member`; `getToolDefinitions` opts gain `familyRead?: boolean`; doc comment)
- Modify: `server/services/coach-tools/types.ts` (`ExecuteToolOptions.familyRead?: boolean`)
- Modify: `server/services/chat-turn.ts` (compute `familyRead`), `server/services/coach-pro-chat/types.ts`, `server/services/nutrition-coach.ts` (thread `familyRead` exactly as `familyCard` is threaded, including the tool-definition cache key at line ~69)
- Test: `server/services/coach-tools/__tests__/family.test.ts` (create if absent, else extend), `server/services/__tests__/coach-tools.test.ts`, `server/routes/__tests__/chat.test.ts`

**Interfaces:**

- Produces: tool `get_family`, no args (`argsSchema` = `z.object({}).strict()`), result
  `{ family: { name: string; allergies?: { name: AllergenId | string; severity: "mild" | "moderate" | "severe" }[] }[] }`, or `{ family: [], message: "The user has no family profiles." }`.
- Produces: `familyRead: boolean` on the per-turn options, `= !!features.familyProfiles && familyPlanningEnabled`. Find where `chat-turn.ts` can read `familyPlanningEnabled` (the user profile row, `server/storage/user-profiles.ts`); read it per request.

- [ ] **Step 1: Failing tests.**
  - `family.test.ts`: `get_family returns names and allergies in sort order` (two profiles from `getFamilyProfiles`, consent on → `[{name:"Sam",allergies:[{name:"sesame",severity:"severe"}]},{name:"Mia",allergies:[]}]`, and no `note` / `id` key anywhere in the result); `get_family returns names only without health consent` (consent off → no `allergies` key); `get_family says so when there is no family`; `names pass through sanitizeUserInput` (a name containing a prompt-injection marker comes back sanitised, matching what `sanitizeUserInput` returns).
  - `coach-tools.test.ts`: `get_family is offered only with familyRead` (`getToolDefinitions({familyRead:true})` names include `get_family`; `{}` does not; `executeToolCall("get_family", {}, uid, {})` throws `Unknown tool`).
  - `chat.test.ts`: `familyRead needs the family feature and the user's family-planning switch` (feature on + switch off → `familyRead` false; both on → true), asserted the way the existing `familyCard` test at line ~1015 asserts.
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3: Implement.** Description (wording may be tuned, meaning fixed): "List the people the user plans meals for, with each person's allergies and how severe each is. Call this before suggesting food, a recipe or a meal plan when the user cooks for their family, and before add_family_allergy. Use each name exactly as stored." Consent via `getProfileAllergies(userId)?.hasHealthConsent`, as `buildFamilyPayload` does.
- [ ] **Step 4:** Run the same files. Expected: PASS.
- [ ] **Step 5:** Commit `feat(coach): get_family, the Coach reads the family before suggesting (A4)`.

### Task 3: Tool descriptions point at the family

**Files:**

- Modify: `server/services/coach-tools/recipes.ts` (both descriptions quoted below), `server/services/coach-tools/family.ts` (`add_family_member` description)
- Test: `server/services/coach-tools/__tests__/recipes.test.ts` (or wherever the recipe tool definitions are asserted; find with grep), `family.test.ts`

**Interfaces:** none new.

- [ ] **Step 1: Failing tests.** `search_recipes` and the plan finder descriptions contain `"read with get_family"`; `add_family_member`'s description no longer contains `"You cannot see the user's existing family profiles"` and contains `"get_family"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** In both recipe descriptions, "an allergy or dislike mentioned in this conversation or listed in USER CONTEXT" becomes "an allergy or dislike mentioned in this conversation, listed in USER CONTEXT, or read with get_family for the people the meal is for". In `add_family_member`, replace the "You cannot see…never guess." sentence with: "If you are not sure the person is new, call get_family first; for someone already in the family, use add_family_allergy instead."
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(coach): recipe and family tools point at get_family (A4)`.

### Task 4: The add-an-allergy card (server)

**Files:**

- Modify: `shared/schemas/coach-write-cards.ts` (`familyCardPayloadSchema` gains `profileId: z.number().int().positive().optional()`; savedRefs gain `familyAllergiesAdded?: { id: number; name: string; allergies: Allergy[] }`)
- Modify: `server/services/write-cards/tool-args.ts` (`addFamilyAllergyCardArgsSchema = { name, allergens (min 1) }`; `FamilyCardRefusal` becomes `"limit" | "consent" | "no_match" | "ambiguous" | "nothing_new"`; proposal union gains `{ kind: "family"; args: AddFamilyAllergyCardArgs; existing: true }`)
- Modify: `server/services/write-cards/family.ts` (build, save, undo, describe branch on `profileId`)
- Modify: `server/storage/family-profiles.ts` (two helpers below)
- Modify: `server/services/write-cards/results.ts` (refusal messages for the three new reasons; card-shown line)
- Modify: `server/services/coach-tools/family.ts` (new tool `add_family_allergy`), `server/services/coach-tools.ts` (`TOOL_ORDER`, opts `familyAllergyCard?: boolean`)
- Modify: `server/services/coach-pro-chat/card-capability.ts` (`OptionalCardKind` gains `"family_allergy"`, same calm-turn rule as `family`), `server/services/chat-turn.ts` (`familyAllergyCard: !!cardKinds?.includes("family_allergy") && !!features.familyProfiles`), and thread it like `familyCard`
- Test: `server/services/write-cards/__tests__/family.test.ts`, `server/storage/__tests__/family-profiles.test.ts`, `server/services/__tests__/coach-tools.test.ts`, `server/services/coach-pro-chat/__tests__/card-capability.test.ts`, `server/services/coach-pro-chat/__tests__/card-lines.test.ts`

**Interfaces:**

- Produces (storage):
  - `addFamilyAllergiesIn(tx, userId: string, profileId: number, add: Allergy[]): Promise<"added" | "gone">` — locks the row, appends `add` (none already present by name), `"gone"` if no such profile for the user.
  - `removeFamilyAllergiesIfUnchanged(tx, userId: string, profileId: number, added: Allergy[]): Promise<"removed" | "kept" | "gone">` — removes each `added` entry only if the row still holds that name with that severity; `"kept"` when none could be removed.
- Produces (payload): `{ profileId?: number; name: string; allergens: AllergenId[] }`; with `profileId` it is the add-an-allergy variant.
- Produces (C1 line): `describeFamily` for the variant returns `"Sam: add sesame, egg"`.
- Consumed by Task 5: payload shape above, card kind `"family"`, capability string `"family_allergy"`, Save edits = the existing `familyEditsSchema` (`severities`, one per allergen).

- [ ] **Step 1: Failing tests** (write-cards `family.test.ts` unless noted):
  - `matches names trimmed and case-insensitive, never a prefix` (stored "Sam": args " sam " → payload `profileId` = Sam's id; args "Samuel" → refusal `no_match`).
  - `two people with the same name → ambiguous`.
  - `leaves off allergens the person already has` (Sam has egg mild; args `[egg, sesame]` → payload allergens `[sesame]`; args `[egg]` → refusal `nothing_new`).
  - `needs consent to build` (consent off → refusal `consent`).
  - `save adds the allergies with the picked severities` (edits `{severities:["severe"]}` → Sam's row gains `{name:"sesame",severity:"severe"}`, existing entries untouched; savedRefs `familyAllergiesAdded`).
  - `save refuses when consent was withdrawn since the card was built` (error "Agree to store health details in your dietary profile first.", row unchanged).
  - `save fails cleanly when the person was deleted` (error "Sam is no longer in your family.").
  - `save refuses without the family feature` (same message as today's family save).
  - `undo removes only the allergies this card added, while unchanged` (after save, change sesame to mild on the row → undo keeps it; untouched case → removed).
  - `describeFamily names the person and what is added` → `"Sam: add sesame"`.
  - `coach-tools.test.ts`: `add_family_allergy needs writeCards and familyAllergyCard`.
  - `card-capability.test.ts`: `family_allergy is offered only on calm turns, like family`.
  - `family-profiles.test.ts` (storage, DB tests as that file already does): the two helpers' `"gone"`, `"added"`, `"removed"`, `"kept"` cases.
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3: Implement.** Tool `add_family_allergy` description: "Show the user a card that adds allergies to one person already in their family profiles. Call get_family first and use the name exactly as stored. Only the nine listed allergens; the user picks each severity on the card, never ask for or guess one. Nothing is saved until the user taps Save." Build resolves the name with `sameName` over `getFamilyProfiles(userId)`. Save, under the same plan and consent checks the existing family save makes, calls `addFamilyAllergiesIn` in the nested-transaction pattern `performFamilySave` already uses; `"gone"` → `WriteCardEditError(`${name} is no longer in your family.`)`. Refusal messages tell the model nothing changed and, for `no_match`/`ambiguous`, to ask the user which person they mean or point them to Profile, Family.
- [ ] **Step 4:** Run the same files. Expected: PASS.
- [ ] **Step 5:** Commit `feat(coach): a card that adds an allergy to someone in the family (A4)`.

**End of PR B:** one review pass (code-reviewer + server-reviewer + ai-reviewer; `/code-review medium` too if 300+ code lines), PR body quotes the Task 1 Step 6 live-page check, CI, merge, confirm the Railway deploy.

---

## PR C — app

### Task 5: The family card draws the add-an-allergy variant

**Files:**

- Modify: `client/components/coach/blocks/write-cards/FamilyWriteCard.tsx`, `WriteCard.tsx` (the `case "family"` branches at ~110, ~150, ~211)
- Modify: `client/lib/coach-stream-body.ts` (`"family_allergy"` appended to `EXTRA_CARD_KINDS` + doc line)
- Test: `client/components/coach/blocks/write-cards/__tests__/FamilyWriteCard.test.tsx`, `client/lib/__tests__/coach-stream-body.test.ts`, the `WriteCard` test that covers labels

**Interfaces:** Consumes Task 4's payload (`profileId` present = variant) and edits (`severities`).

- [ ] **Step 1: Failing tests.** With payload `{profileId: 3, name:"Sam", allergens:["sesame"]}`: title reads `"Add to Sam's allergies"`; one severity picker row per allergen; Save disabled until each has a severity; the accessibility label from `WriteCard` reads `"Sam, add allergies"`. Without `profileId` the existing "add a family member" rendering is unchanged (existing tests stay green). The exact `cardKinds` array ends with `"family_allergy"`.
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3:** Implement with theme tokens only, reusing the existing severity row component in `FamilyWriteCard`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(coach): draw the add-an-allergy family card (A4)`.
- [ ] **Step 6:** Simulator check (verify-ui), light and dark: ask "Sam is allergic to sesame" with a demo family profile Sam on a local server — a paid Coach message, ask the owner first. VoiceOver reads the card once.

**End of PR C:** one review pass (code-reviewer + mobile-reviewer), PR, CI, merge. OTA only on the owner's ask. Then `docs/COACH_ROADMAP.md` marks A4 done.
