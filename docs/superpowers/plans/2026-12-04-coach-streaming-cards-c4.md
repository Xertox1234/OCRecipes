# Coach C4: Card Outlines During the Reply — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While a Coach Pro reply is still arriving, the app shows an outline for each card that is coming, and the real card takes its place.

**Architecture:** The reply generator reads the card kinds out of the held-back `coach_blocks` fence and yields them as names from a fixed list. `streamProReply` filters and orders them and sends a `cards_pending` event. The app keeps the list beside the live text, draws outlines in `StreamingBubble`, and matches the final cards to them when `blocks` arrives.

**Tech Stack:** TypeScript, Express SSE, Vitest, React Native, Reanimated 4.

**Spec:** `docs/superpowers/specs/2026-12-04-coach-streaming-cards-design.md`

## Global Constraints

- CLAUDE.md outranks this plan: strict TDD with `npx vitest run <file>` only; no `test:run`, `check:types` or `lint`; one review pass (roster, plus `/code-review medium <PR#>` if the code diff is 300 lines or more); never commit to `main`; commit messages through a file and `git commit -F`.
- Work in a fresh worktree off `origin/main`, declared with `scripts/declare-worktree.sh`.
- No card content leaves the server earlier than today. Only names from `PENDING_CARD_KINDS` travel in the new chunk and event.
- The release rules in `coach-sentence-release.ts` and the two `containsUnsafeCoachAdvice` calls in `nutrition-coach.ts` are not changed.
- `finalizeTurn`, the `blocks` event, the model's prompt and every card check are not changed.
- Coach Pro live replies only. Free tier, cached replay, photo/barcode routes and the offer path are untouched.
- Look and motion stay inside `client/constants/theme.ts` and `client/constants/animations.ts`. Shared values use `.set()`/`.get()`, never `.value` writes.
- An outline is hidden from screen readers, cannot be pressed, and is never in the card record (C1) or tap record (C2).
- Paid Coach messages need a cost quote and the owner's OK first.

## Review Focus

1. A card kind named inside a nested object or a string (an action's `"type":"navigate"`, a quick reply whose message contains `{"type":"inline_chart"`) must not produce an outline. Test in Task 1.
2. A reply that is stopped, fails, or is replaced by the safety message after an outline showed must leave no outline behind. Tests in Tasks 3 and 4.
3. A second reply must not start with the first reply's outlines. Test in Task 4.
4. An event from a newer server naming a kind this app build does not know, or a malformed list, must be ignored, not crash. Test in Task 4.
5. The model writing `"type"` last, or with escaped quotes or spaces around the colon, must only delay an outline, never mis-name one. Test in Task 1.

## File Structure

- Create `shared/lib/coach-pending-cards.ts`: the fixed list of kinds and its type. Shared by server and app.
- Modify `server/services/coach-reply-text.ts`: the kinds scanner, next to the fence scanner.
- Modify `server/services/nutrition-coach.ts`: one new chunk type, yielded in the delta loop.
- Create `server/services/coach-pro-chat/pending-cards.ts`: filter and order for one turn.
- Modify `server/services/coach-pro-chat/types.ts`, `stream-reply.ts`, `server/services/chat-turn.ts`: the event.
- Modify `client/components/coach/coach-chat-utils.ts`: read the event safely.
- Create `client/components/coach/blocks/pending-card-utils.ts`: outline size and card matching.
- Modify `client/hooks/useCoachStream.ts`: keep and clear the list.
- Create `client/components/coach/blocks/PendingCardOutline.tsx`; modify `client/components/coach/StreamingBubble.tsx` and `client/constants/animations.ts`.

> **Status, 2026-12-04:** Task 0 is done and its result changed the build
> (spec: "Measured" and "What is built instead"). Tasks 1 to 3 (the server
> half) are **not built**. Tasks 4 and 5 are replaced by the app-only build
> described in the spec; their file list still roughly holds, their
> interfaces do not. Task 6 applies with no server reviewers.

---

### Task 0: Measure the empty moment (gate)

Nothing from this task is committed except the numbers in the spec.

- [ ] **Step 1: Ask the owner.** Quote: 5 Coach Pro messages on the local server with the demo account, a few cents at most. Wait for the OK. Without it, stop here.
- [ ] **Step 2: Add three temporary timing logs (uncommitted)** with `logger.info({ t: Date.now() }, "<label>")`: `c4_first_backtick` in the delta loop of `generateCoachProResponse` the first time `contentInThisRound` contains a backtick; `c4_model_done` right after that loop's `try/catch`; `c4_blocks_sent` before `yield { type: "blocks", blocks }` in `finalize-turn.ts`.
- [ ] **Step 3: Run the server** as `/verify` does (own port 3101, local DB check first) and send 5 messages that produce cards: dinner ideas, a day check ("how is my day going"), a meal plan for 3 days, a food log, a 7-day chart. A script in the scratchpad records the arrival time of every SSE event and its content length.
- [ ] **Step 4: Work out what a person would see.** Replay each recorded content arrival through `nextReveal` (`client/components/coach/stream-reveal-utils.ts`, with `coachRevealPacing`) at 16 ms ticks to get the time the typing finishes, `typed_done`. For each reply report: (a) `c4_model_done − c4_first_backtick`, (b) `c4_blocks_sent − c4_model_done`, and seen wait = `blocks event arrival − typed_done` (zero if negative), split into its (a) and (b) share.
- [ ] **Step 5: Decide, using the spec's rule,** and write the five rows and the decision into the spec's "Not known yet" section:
  - seen wait usually under 250 ms: **stop**. Tell the owner the feature is not worth building. No further tasks.
  - only the (b) share matters: **narrow build**. Skip Task 2; in Task 3 read the kinds with `pendingCardKinds(reply.fullResponse)` in `streamProReply`.
  - the (a) share matters: **full build**, all tasks.
- [ ] **Step 6: Remove the three logs** (`git status --porcelain` shows only the spec), stop the server, commit the spec change.

### Task 1: The fixed list and the kinds scanner

**Files:**

- Create: `shared/lib/coach-pending-cards.ts`
- Modify: `server/services/coach-reply-text.ts`
- Test: `server/services/__tests__/coach-reply-text.test.ts`

**Interfaces:**

- Produces: `PENDING_CARD_KINDS` = `["action_card","suggestion_list","inline_chart","commitment_card","form","recipe_card","meal_plan_card","day_progress","week_progress","label_compare","weekly_report","write_card"] as const`; `type PendingCardKind`; `isPendingCardKind(v: unknown): v is PendingCardKind`.
- Produces: `pendingCardKinds(raw: string): PendingCardKind[]` in `coach-reply-text.ts`.

- [ ] **Step 1: Write the failing tests** (`describe("pendingCardKinds")`):
  - a finished reply with `[{"type":"suggestion_list",…},{"type":"quick_replies",…}]` → `["suggestion_list"]` (`quick_replies` is not in the list);
  - two charts → `["inline_chart","inline_chart"]`;
  - prose with no fence, and prose that mentions `"type":"inline_chart"` outside a fence → `[]`;
  - a nested `"action":{"type":"navigate"}` and a string value containing `{"type":"inline_chart"` add nothing;
  - `{"title":"x","type":"recipe_card"}` (type last), `"type" : "recipe_card"`, and an escaped quote in an earlier string all → `["recipe_card"]`;
  - `"type":"write_card"` in a fence → `[]` (a model-written write card is always dropped);
  - an unknown type → `[]`;
  - **prefix property:** for each of six sample replies (one per family, one with two cards, one with a fence cut off mid-string), for every prefix length `n`, `pendingCardKinds(raw.slice(0, n))` is a prefix of `pendingCardKinds(raw)`. Assert the loop ran at least 200 prefixes.
- [ ] **Step 2: Run** `npx vitest run server/services/__tests__/coach-reply-text.test.ts`. Expected: FAIL, `pendingCardKinds` is not exported.
- [ ] **Step 3: Implement.** One linear pass from each `FENCE_OPEN`: track string state and escapes, bracket depth; at array depth 1 and object depth 1, when the key `type` has a complete string value, push it if `isPendingCardKind` and it is not `write_card`. An open fence is scanned to the end of the text; a value still being written is not reported.
- [ ] **Step 4: Run the same file.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(coach): read the kinds of the cards in a reply's fence (C4)`.

### Task 2: The generator yields kinds (full build only)

**Files:**

- Modify: `server/services/nutrition-coach.ts` (type at ~108, delta loop at ~410)
- Test: `server/services/__tests__/nutrition-coach.test.ts`

**Interfaces:**

- Consumes: `pendingCardKinds`, `PendingCardKind`.
- Produces: `CoachProChunk` gains `{ type: "cards_pending"; kinds: PendingCardKind[] }` (the whole list so far).

- [ ] **Step 1: Write the failing tests**, using the file's existing stream mock:
  - deltas `"Here you go. "`, then the fence in four pieces → the chunks include one `cards_pending` with `["suggestion_list"]`, and it comes **before** the `content` chunk that carries the fence;
  - the `content` chunks, joined, equal today's output exactly (compare against the same deltas with the kinds chunks filtered out);
  - a reply whose full text fails `containsUnsafeCoachAdvice` → `safety_override` is the last chunk and no `cards_pending` follows it;
  - a reply with no fence → no `cards_pending` chunk.
- [ ] **Step 2: Run** `npx vitest run server/services/__tests__/nutrition-coach.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In the delta loop, after the sentence release, when `contentInThisRound` contains a backtick, call `pendingCardKinds(contentInThisRound)`; if it is longer than the last list yielded this round, yield the chunk. Nothing else in the loop changes.
- [ ] **Step 4: Run the same file.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(coach): the reply generator names the cards it is writing (C4)`.

### Task 3: The `cards_pending` event

**Files:**

- Create: `server/services/coach-pro-chat/pending-cards.ts`
- Modify: `server/services/coach-pro-chat/types.ts`, `server/services/coach-pro-chat/stream-reply.ts`, `server/services/chat-turn.ts` (serializer at ~532)
- Test: create `server/services/coach-pro-chat/__tests__/pending-cards.test.ts`; extend `server/services/__tests__/chat-turn.test.ts`

**Interfaces:**

- Consumes: Task 2's chunk (narrow build: `pendingCardKinds(reply.fullResponse)` instead).
- Produces: `announcedKinds(fenceKinds: PendingCardKind[], writeCards: number, cap: CardCapability, notesPaused: boolean): PendingCardKind[]`.
- Produces: `CoachChatEvent` gains `{ type: "cards_pending"; kinds: PendingCardKind[] }`; on the wire `{"cards_pending":[…]}`.

- [ ] **Step 1: Write the failing tests for `announcedKinds`:**
  - drops `commitment_card` when `notesPaused`;
  - drops `day_progress`, `week_progress`, `label_compare`, `weekly_report` unless `cap.enabled` and that card's flag is on; keeps only the first of each;
  - order: other kinds in fence order, then `day_progress`, `week_progress`, `label_compare`, `weekly_report`, then `write_card` repeated `writeCards` times (0, 1 or 2);
  - `inline_chart` is kept whatever `cap.moreCharts` is;
  - result is capped at 6.
- [ ] **Step 2: Write the failing wire test** in `chat-turn.test.ts`: a service that yields `{ type: "cards_pending", kinds: ["inline_chart"] }` writes `{"cards_pending":["inline_chart"]}`, not a `blocks` payload.
- [ ] **Step 3: Run both files.** Expected: FAIL.
- [ ] **Step 4: Implement.** `announcedKinds` as tested. In `streamProReply`: keep the latest fence kinds; after each chunk compute `announcedKinds(fenceKinds, (reply.loggedAtOnce ? 1 : 0) + (reply.writeCardProposal ? 1 : 0), cards, turn.context.notesPaused)`; when it differs from the last one sent, the client is still there and no safety replacement has happened, yield the event. Add the serializer branch.
- [ ] **Step 5: Add a `streamProReply` test** (next to the existing stream tests; if none drive the generator, mock `generateCoachProResponse`): a write-tool proposal set during a `tool_calls` chunk yields `cards_pending: ["write_card"]` before any `content`; nothing is yielded after `safety_override`.
- [ ] **Step 6: Run the three files.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(coach): tell the app which cards are coming (C4)`.

### Task 4: The app keeps the list

**Files:**

- Modify: `client/components/coach/coach-chat-utils.ts`, `client/hooks/useCoachStream.ts`
- Create: `client/components/coach/blocks/pending-card-utils.ts`
- Test: `client/components/coach/__tests__/coach-chat-utils.test.ts`, `client/hooks/__tests__/useCoachStream.test.ts`, create `client/components/coach/blocks/__tests__/pending-card-utils.test.ts`

**Interfaces:**

- Produces: `readPendingKinds(raw: unknown): PendingCardKind[] | null` (null when the field is absent or not an array; unknown names dropped; capped at 6).
- Produces: `StreamTextSnapshot` gains `pendingCards: PendingCardKind[]`; the store gains `setPendingCards(kinds)`.
- Produces: `outlineSize(kind: PendingCardKind): "short" | "medium" | "tall"` and `matchPendingToBlocks(pending: PendingCardKind[], blocks: CoachBlock[]): { replaced: boolean[]; orphans: number }` (`replaced[i]` is true when block `i` takes an outline's place).

- [ ] **Step 1: Write the failing tests:**
  - `readPendingKinds`: `["inline_chart","nope",3]` → `["inline_chart"]`; `"x"` and `undefined` → `null`; 9 valid names → 6.
  - `matchPendingToBlocks`: `["suggestion_list"]` against `[checked_trail, suggestion_list, quick_replies]` → `replaced` `[false,true,false]`, `orphans` 0; `["inline_chart"]` against `[quick_replies]` → `orphans` 1; `["action_card"]` against `[write_card]` → replaced (the allergy card); two `inline_chart` against one → `orphans` 1; matching is by kind, not position.
  - `outlineSize`: every member of `PENDING_CARD_KINDS` returns one of the three sizes.
  - `useCoachStream`: a `cards_pending` event sets `pendingCards` on the store; it is `[]` after `safety_override`, after an error, after `abortStream`, after the reply finishes, and at the start of the next `startStream`; `CoachOverlayContent`'s use (no blocks drawn) is unaffected.
- [ ] **Step 2: Run the three files.** Expected: FAIL.
- [ ] **Step 3: Implement.** In `onEvent`, read `data.cards_pending` with `readPendingKinds` and commit it to the store; clear it at the five points tested. Sizes: short = `action_card`, `commitment_card`, `recipe_card`; tall = `meal_plan_card`, `week_progress`, `weekly_report`; medium = the rest.
- [ ] **Step 4: Run the three files.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(coach): the app tracks the cards a reply is bringing (C4)`.

### Task 5: The outline and the swap

Before code: invoke the `interaction-feel` and `crafting-ui` skills (the existing design is kept; restyle within `theme.ts` only).

**Files:**

- Create: `client/components/coach/blocks/PendingCardOutline.tsx`
- Modify: `client/components/coach/StreamingBubble.tsx`, `client/constants/animations.ts`
- Test: `client/components/coach/__tests__/StreamingBubble.test.tsx`

**Interfaces:**

- Consumes: `pendingCards` from the store snapshot (through `LiveStreamingBubble`), `outlineSize`, `matchPendingToBlocks`.
- Produces: `pendingCardOutline` in `animations.ts`: `{ showDelayMs: 150, fadeMs, heights: { short, medium, tall } }` with a doc comment; heights taken from the real cards on the simulator.

- [ ] **Step 1: Write the failing tests:**
  - streaming with `pendingCards: ["inline_chart","write_card"]` and no blocks → two outlines (`testID="pending-card-outline"`), each with `accessibilityElementsHidden` and `importantForAccessibility="no-hide-descendants"`, none pressable;
  - `pendingCards: []` → none;
  - blocks present → no outline is drawn, and a block that `matchPendingToBlocks` marks as replaced gets `entryDelayMs` 0;
  - not streaming and no blocks → none.
- [ ] **Step 2: Run** `npx vitest run client/components/coach/__tests__/StreamingBubble.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The outline: a card-shaped frame using the theme's card surface and border, at its size's height, fading in after `showDelayMs`; a slow pulse unless reduced motion, when it is still. `StreamingBubble` remembers the last non-empty pending list in a ref so that, on the render where blocks arrive, replaced blocks start at once in the outline's place and an orphan outline closes (height to zero with `collapseTimingConfig`). Outlines sit under the text and above the status row.
- [ ] **Step 4: Run the same file,** then `node scripts/check-react-compiler-bailouts.js`. Expected: PASS, no new bailout.
- [ ] **Step 5: Commit** `feat(coach): a card's outline shows while the reply arrives (C4)`.

### Task 6: See it, review it, land it

- [ ] **Step 1: Simulator check** with `/verify-ui` and the C3 recipe (own server on 3101, Metro on 8081, iPhone 17 simulator). It needs live replies with cards: quote the cost (about 4 messages) and get the owner's OK. Record across a reply; cut frame strips; check light, dark and Reduce Motion: outline appears, card takes its place with no blank frame and no double entrance, an orphan closes quietly. Stop a reply mid-fence and confirm no outline is left.
- [ ] **Step 2: Update docs.** Reword the roadmap's C4 line to what was built ("a card's outline shows while the reply arrives") and tick it with what was and was not seen; list in the PR body what is not verified (Android, a phone).
- [ ] **Step 3: Push, open the PR, one review pass:** `code-reviewer`, `server-reviewer`, `mobile-reviewer`, `security-auditor` (the generator's safety loop is touched), plus `/code-review medium <PR#>` at 300 changed code lines or more. Fix findings in place; at most one `code-reviewer` confirmation pass.
- [ ] **Step 4: `/land`:** wait on CI pinned to the head SHA, merge, pull, sweep, ledger note. Then `/codify`.
