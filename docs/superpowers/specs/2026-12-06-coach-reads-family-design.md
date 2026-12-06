# The Coach reads the family (Coach roadmap A4)

Date: 2026-12-06. Status: draft for the owner's approval.

## Intent

The owner ruled on 2026-12-04 that the Coach may read the stored family profiles (names and
allergens), refer to people by name, and note an allergy the user volunteers in the chat
(`docs/OWNER_RULINGS.md` → "The Coach may read family profiles").

In this brainstorm (2026-12-06) the owner set how:

- "The only time the coach needs to know about allergens is when making suggestions to the user."
- "The coach should read up on things before making any suggestions."
- When the user volunteers a family member's allergy, it goes onto that person's profile through
  a Save card (owner picked B: one place for allergies, so the app's recipe and plan warnings
  stay right). It does not go into the Coach notebook.

What the feature is _not_ for: protecting a family member from the Coach. The user entered the
allergy and knows it ("They are NOT going to accidentally cook or search for something the CHILD
is allergic to"). This is about the Coach knowing the family the way it knows the user.

## Goals

1. The Coach can look up the family (names, allergens with severity) and does so before it
   suggests food, whenever the user has family planning on.
2. The Coach calls people by their stored names.
3. "Sam is allergic to sesame" for someone already in the family leads to a Save card that adds
   the allergy to Sam's profile; the user picks the severity.
4. The privacy page and the in-app AI sharing notice say what now goes to the AI provider, and
   ship before the read does.

## Non-goals

- AI meal plan generation: still headcount only (ruling 2026-11-18, unchanged).
- The profile's free-text note: not sent. The ruling names names and allergens only.
- Removing an allergy, changing a severity, renaming or deleting someone from the chat: stays in
  Profile → Family.
- A server-side family filter on recipe search: the Coach reads the family and drops clashing
  results itself, as it already does for allergies said in the conversation.
- Family data in every message: it goes out only when the Coach looks it up.

## Anti-goals

- Safety theatre: no warnings, refusals or nags about family allergies in the Coach's replies.
  It uses what it read to make good suggestions, and that's all.
- The Coach guessing who is in the family without looking.

## Approaches considered

1. **Always in the Coach's context.** The family is a line in every message. Rejected: the owner
   wants allergens only when suggesting food, and data sent with every message for that is more
   than needed.
2. **A read tool the Coach calls before suggesting (chosen).** Same shape as the pantry and
   grocery reads. The family goes out only when the Coach looks.
3. **Server-side filter on recipe search ("who's eating").** Keeps allergens off the model
   entirely, but covers only searches, not ideas the Coach writes itself, and the owner asked
   that it "read up" first. Not built.

## Design

### 1. Disclosure first (ships before the read is live)

- `shared/lib/ai-sharing.ts`: add a line to `AI_SHARED_DATA` — "The names and allergies of your
  family profiles, when Coach looks them up to suggest food" (wording is the builder's within that
  meaning) — and bump `AI_SHARING_VERSION` with a dated comment like the existing ones.
- `site/privacy/index.html`: the family paragraph's "Family profiles are not sent to the companies
  that run our AI" becomes the new truth (names and allergies, with severity, go to the AI coach
  when it looks them up to suggest food; notes are never sent; AI meal plans get only the number of
  people). The OpenRouter row gains the same item.
- `site/health-privacy/index.html`: the "Family members' allergies" row's "We do not share this
  category with anyone" and the shared-categories sentence change to match.
- Order: this disclosure merges and is live (site deployed, notice version bumped) before the
  server slice that turns the read on. The builder confirms what a version bump does to users who
  already agreed (re-asked or not) and states it in the PR.

### 2. The read tool (server)

- New Coach tool `get_family` in `server/services/coach-tools/family.ts`, beside
  `add_family_member`.
- Offered only when the user's plan has family profiles and the user has family planning on
  (the same gate the Family screen uses). No app capability needed: it draws nothing.
- Returns each person's name and allergies with severity, in sort order; never the note or ids.
  Names and allergen names pass through the same sanitising as other user text sent to the model.
  An empty family returns a plain "no family profiles" result.
- Description tells the model: call it before suggesting food, a recipe or a meal plan when the
  user has a family, and before proposing an allergy card for a family member; use the names as
  stored. It does not tell the model to warn about allergies.
- The `search_recipes` and plan-finder descriptions change "an allergy or dislike mentioned in
  this conversation or listed in USER CONTEXT" to include allergies the Coach read with
  `get_family`, for the people the meal is for.
- `add_family_member`'s description drops "You cannot see the user's existing family profiles…"
  and instead says to read the family first when it isn't sure the person is new.

### 3. The add-an-allergy card (server + app)

- When the user says a family member already in the family has an allergy, the Coach proposes a
  card that adds allergens to that person. The user picks a severity for each and taps Save.
- The builder's call on shape, with a preference: reuse the existing `family` card kind with a
  second variant (the target person plus allergens), which avoids a migration of the
  `coach_write_cards.kind` check. A new kind is acceptable if the variant makes the code worse;
  then it needs a migration file.
- The card names the person by the id the server resolved from the name the Coach gave; if the
  name matches no one, or two people, no card is made and the Coach hears why (as the family card
  already reports "limit" and "consent").
- Rules carried from the existing family card: needs health-data consent (checked at build and
  again at Save), needs the plan's family feature at Save, only the nine common allergens, the
  user picks each severity, the Coach never picks one.
- An allergen the person already has is left off the card; if none are left, no card.
- Undo removes only the allergens this card added, and only while each is still exactly as saved.
- The card's history line (C1 card records) reads like the existing family line, e.g.
  "Sam: add sesame".
- App: the existing family write card component draws the new variant ("Add to Sam's allergies"),
  behind the same capability flag pattern as other cards, so old app builds are never offered it.

### 4. The notebook

No change. A family member's allergy is not saved as a Coach note; the profile is the one place.

## Constraints

- Owner rulings in `docs/OWNER_RULINGS.md` (family, Coach cards) and the review policy in
  `docs/AI_WORKFLOW.md`.
- New family surfaces only for users with family planning on.
- Strict TDD with single-file vitest; one review pass per PR.
- After it ships: `docs/OWNER_RULINGS.md` gets a line recording the "read before suggesting" and
  "volunteered allergy → card on the profile" decisions, and `docs/COACH_ROADMAP.md` marks A4.

## Slices

1. Disclosure: notice + privacy pages (+ rulings line). Merged and deployed first.
2. Server: `get_family`, description changes, the add-an-allergy card's server side.
3. App: the card variant and its capability flag. OTA only on the owner's ask.

## Settled after the builder check (my calls, for the owner to check)

1. **Consent.** `get_family` returns allergies only while the user's health-data consent is on
   record; without it, names only. (Family allergies can only be added under consent and are
   deleted when it is withdrawn, so this is a belt-and-braces check, not a new rule.)
2. **Notice version bump.** `setAiSharing` keeps an already-granted user's recorded version
   (`server/storage/ai-sharing.ts`), so the bump re-asks no one; new grants record the new
   version. `HEALTH_CONSENT_VERSION` does not move. The app has no users (ruling 2026-10-06).
3. **"Live" gate for slice 1.** Slice 2 does not merge until the deployed
   `ocrecipes.com/privacy` page shows the new family wording (a fetch of the live page, quoted in
   slice 2's PR).
4. **Tool gate.** `get_family` uses the same per-request plan + family-planning check the Coach
   already applies to the family card (the builder traces where `familyCard` is decided and
   reuses it), so a mid-session toggle takes effect on the next message.
5. **Name matching** for the add-an-allergy card: trimmed, case-insensitive, exact (the
   `sameName` rule in `server/services/write-cards/family.ts`). "Sam" never matches "Samuel";
   no match or two matches → no card, and the Coach hears why.
6. **Save revalidates the target** by id: a person deleted since the card was made fails the
   Save with a card error ("Sam is no longer in your family."); a rename since is fine (the id
   still points at them).

## Left to the builder

- Exact wording of tool descriptions and disclosure lines, within the meaning above.
- Card variant vs new kind (preference stated above).
- Test layout and file split.
