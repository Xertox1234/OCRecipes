# Coach Layout Block (C5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Coach can answer "how did my week go?" with one panel it arranged from fixed pieces. Every number on the panel is filled by the server from the user's log.

**Architecture:** The model writes one `{ type: "layout" }` request naming pieces and catalogue figures. The server reads one window of intake through a reader shared with `get_intake_history`, so the same low-intake guard applies. It fills the figures, drops anything it can't fill, and swaps in a `layout_panel` block, wired exactly like `week_progress`. The app draws it with a new `LayoutPanel` component. There are two slices, server then app, because `CARD_KINDS` is a strict enum.

**Tech Stack:** TypeScript, zod 4, Express, Vitest, React Native (Expo), react-native-svg.

**Spec:** `docs/superpowers/specs/2026-12-06-coach-layout-block-design.md`

## Global Constraints

- No number, and no day name, on the panel comes from the model. Model text (`title` at most 40 characters, `label` at most 30) is used only if it contains no digit (`/\d/`). Otherwise the default is used.
- Windows: `today`, `7d`, `14d`, `28d`. There is one read per panel, and the window ends today.
- At most 6 pieces, and a `pair` counts as one. The first `layout` request in a reply wins.
- Today is still in progress (except in the `today` window):
  - it counts in `days_logged` and in series once something is logged;
  - it is never in `missed_days`;
  - it is left out of averages, `*_vs_goal` and `*_days_met`.
- Averages are over logged days only.
- A goal that is unset or 0 means there is no goal, so pieces that need it are dropped.
- When the guard is `sensitive`, only `days_logged` and `missed_days` survive.
- `best_day` (owner, option 1): among full days (`meals >= FULL_DAY_MEALS`, so never an in-progress today), take the day closest to the calorie goal with protein met. If none met protein, take the day closest to the calorie goal. With no calorie goal, or when the guard is on, there is no best day. A tie goes to the later day.
- The panel is a snapshot, with the caption "As of the Coach's reply". It has no taps.
- Decorative text is hidden on the leaf, never with a hidden wrapper `View`.
- Strict TDD. For red and green, run only the file under test: `npx vitest run <file>`. Never run `test:run`, `check:types` or `lint` ad hoc.
- The server slice merges and deploys before the app slice sends `"layout_panel"` in `cardKinds`.

## Review Focus

1. **The guard trips** (a mostly low week). Expect only `days_logged` and `missed_days` pieces, or no panel at all. No averages or rings. _(Task 3 test.)_
2. **A half-logged today.** Today is not in `missed_days`, not in averages, and can't be `best_day`. _(Task 3 test.)_
3. **No protein goal**, with a `pair` of protein and calorie rings. Expect the calorie ring alone, not a dropped pair. _(Task 3 test.)_
4. **Everything dropped** (for example a series under `today`). Expect no card, no `warn` log, and the reply text intact. _(Tasks 3 and 4 tests.)_
5. **An older app** that doesn't declare `layout_panel`. Its prompt has no layout text, and a `layout` request in the reply builds nothing. _(Task 4 test.)_

---

## Slice 1: server

### Task 1: Shared intake window reader

**Files:**

- Create: `server/services/intake-window.ts`
- Modify: `server/services/coach-tools/intake-history.ts` (the `run` body becomes a call to the reader)
- Modify: `server/services/weekly-report/facts.ts` (export `FULL_DAY_MEALS`)
- Test: `server/services/__tests__/intake-window.test.ts`. The existing intake-history tests must stay green unchanged.

**Interfaces:**

- Produces:
  ```ts
  export interface IntakeDay {
    date: string;
    meals: number;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  }
  export interface IntakeWindow {
    from: string;
    to: string;
    goals: {
      calories: number | null;
      protein: number | null;
      carbs: number | null;
      fat: number | null;
    };
    sensitive: boolean;
    days: IntakeDay[]; // exactly `count` days, oldest first, unblanked (callers blank)
  }
  export async function readIntakeWindow(
    userId: string,
    tz: string,
    to: string,
    count: number,
  ): Promise<IntakeWindow>;
  ```
  `goals` are the user's goals, and an unset or 0 goal is `null`. `sensitive` is computed exactly as the tool does today: the read covers at least `GUARD_DAYS = 7`, and both checks with `isLowIntake` are kept.
- `FULL_DAY_MEALS` is exported from `weekly-report/facts.ts`.

- [ ] **Step 1: Write the failing tests.** Mock `storage.getDailySummary` and `storage.getUser` the way the intake-history tests do.
  - `"reads count days ending at to, oldest first"`: with `count` 3, `days.map(d => d.date)` equals the three dates ending `to`.
  - `"judges the guard over at least seven days even for a short window"`: with `count` 1, 6 low days before `to` and a normal `to`, expect `sensitive === true` and `days.length === 1`.
  - `"an unset or zero goal is null"`: `dailyProteinGoal: 0` gives `goals.protein === null`.
- [ ] **Step 2:** Run `npx vitest run server/services/__tests__/intake-window.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `readIntakeWindow`.** Move the read loop, `goal()` and the guard out of the tool. The tool keeps its own blanking and the `proteinMet`/`caloriesMet` mapping on top of the reader's result.
- [ ] **Step 4:** Run the new test file and `npx vitest run server/services/coach-tools/__tests__/intake-history.test.ts`. Expected: both PASS. Use the intake-history test path that exists; find it with `ls server/services/coach-tools/__tests__ | grep intake`.
- [ ] **Step 5:** Commit: `refactor(coach): share the intake window read and guard with the layout panel`.

### Task 2: Block schema, request reader and parsing

**Files:**

- Modify: `shared/schemas/coach-blocks.ts` (new `layoutPanelBlockSchema`, added to the `coachBlockSchema` union after `weeklyReportBlockSchema`)
- Modify: `server/services/day-progress-request.ts` (new `readLayoutRequest`)
- Modify: `server/services/coach-blocks.ts`: `validateBlocks` drops `type === "layout_panel"` by name, like `week_progress`; `parseBlocksFromContent` returns `layout?: LayoutRequest` (the first one wins, `??=`)
- Test: `shared/schemas/__tests__/coach-blocks.test.ts` (or the existing schema test file), `server/services/__tests__/coach-blocks.test.ts`, `server/services/__tests__/day-progress-request.test.ts`. Use the existing files. Create a test file only if none exists.

**Interfaces:**

- Produces, in `shared/schemas/coach-blocks.ts`:
  ```ts
  export const LAYOUT_WINDOWS = ["today", "7d", "14d", "28d"] as const;
  export const LAYOUT_FIGURES = [
    "days_logged",
    "calories_avg",
    "protein_avg",
    "carbs_avg",
    "fat_avg",
    "calories_vs_goal",
    "protein_vs_goal",
    "carbs_vs_goal",
    "fat_vs_goal",
    "protein_days_met",
    "calorie_days_met",
    "calories_by_day",
    "protein_by_day",
    "carbs_by_day",
    "fat_by_day",
    "missed_days",
    "best_day",
  ] as const; // 17 names: as in the spec
  export type LayoutFigure = (typeof LAYOUT_FIGURES)[number];
  // Filled values, discriminated on `kind`:
  //  count  { kind, value: int >= 0, of: int > 0 }
  //  scalar { kind, value: >= 0, unit: "kcal" | "g" }
  //  ratio  { kind, value: >= 0, goal: > 0, unit: "kcal" | "g" }
  //  series { kind, startDate: iso date, points: (number >= 0 | null)[] 1..28 }
  //  days   { kind, dates: iso date[] 1..28 }
  // A filled single piece: { piece: "headline"|"ring"|"trend"|"note", figure: LayoutFigure, label: string 1..30, value }
  // stat_row: { piece: "stat_row", items: 2..3 × { figure, label, value: scalar|count|ratio } }
  // pair:     { piece: "pair", items: 2 × single piece }
  export const layoutPanelBlockSchema = z.object({
    type: z.literal("layout_panel"),
    title: z.string().min(1).max(40),
    window: z.enum(LAYOUT_WINDOWS),
    endDate: z.iso.date(),
    pieces: z.array(/* single | stat_row | pair */).min(1).max(6),
  });
  export type LayoutPanelBlock = z.infer<typeof layoutPanelBlockSchema>;
  export type LayoutPiece = LayoutPanelBlock["pieces"][number];
  ```
- Produces, in `day-progress-request.ts`:

  ```ts
  export interface LayoutRequestPiece {
    piece: string;
    figure?: string;
    figures?: string[];
    label?: string;
    items?: LayoutRequestPiece[];
  }
  export interface LayoutRequest {
    title?: string;
    window: "today" | "7d" | "14d" | "28d";
    pieces: LayoutRequestPiece[];
  }
  export function readLayoutRequest(raw: unknown): LayoutRequest | undefined;
  ```

  The schema is not strict, like its neighbours. `type` must be `"layout"`, `window` must be one of the four, and `pieces` must be a non-empty array. Pieces are shape-checked loosely here. Names are judged in Task 3, so one bad piece never loses the request.

- [ ] **Step 1: Write the failing tests.**
  - Schema: `"rejects the model-written layout request"`: `coachBlockSchema.safeParse({type:"layout", window:"7d", pieces:[...]}).success === false`. `"accepts a filled panel"`: a hand-built panel with one count headline parses.
  - Reader: `readLayoutRequest({type:"layout", window:"7d", pieces:[{piece:"headline", figure:"days_logged"}], extra:1})` returns the window and the piece. `window:"30d"` gives `undefined`. `pieces: []` gives `undefined`.
  - Parse: a fenced block holding `{type:"layout_panel", ...}` written by the model is dropped from `blocks`. A fence holding two `layout` requests gives `layout` equal to the first.
- [ ] **Step 2:** Run each test file. Expected: FAIL.
- [ ] **Step 3:** Implement the schema, `readLayoutRequest`, and the two `coach-blocks.ts` changes.
- [ ] **Step 4:** Run the same files. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(coach): layout_panel block schema and the model's layout request`.

### Task 3: Figure catalogue and panel builder

**Files:**

- Create: `server/services/layout-panel.ts`
- Test: `server/services/__tests__/layout-panel.test.ts`

**Interfaces:**

- Consumes: `IntakeWindow` and `readIntakeWindow` (Task 1); `LayoutRequest` and `LayoutPanelBlock` (Task 2); `proteinMet`, `inRange` and `FULL_DAY_MEALS` from `weekly-report/facts.ts`; `civilDateString` and `addCivilDays` from `server/lib/civil-date`.
- Produces:

  ```ts
  /** Pure: fills the request from one window read; null when no piece is left. */
  export function fillLayout(
    req: LayoutRequest,
    data: IntakeWindow,
    today: string,
  ): LayoutPanelBlock | null;
  /** Reads the window (count: today 1, 7d 7, 14d 14, 28d 28) ending today in tz, then fillLayout. */
  export async function buildLayoutPanelBlock(
    req: LayoutRequest,
    ctx: { userId: string; tz: string },
  ): Promise<LayoutPanelBlock | null>;
  ```

  Default titles: `today` "Today", `7d` "Your week", `14d` "Last 2 weeks", `28d` "Last 4 weeks". The default labels per figure are the builder's choice, with no digits.
  `ratio.value` is the average and `goal` is the goal; the app shows `round(value / goal * 100)%`. For `missed_days` the app shows weekday names when there are at most 7 dates, and otherwise "Not logged on N days".
  An empty `missed_days` or `best_day` is dropped.
  `today`-window rules: only scalar, ratio and count figures, and `days_logged` is "1 of 1" or "0 of 1".

- [ ] **Step 1: Write the failing tests.** These are pure `fillLayout` tests on hand-built `IntakeWindow` data, with `today = "2026-12-06"`.
  - `"fills the agreed week example"`: the week example's pieces, with 5 logged days, give a headline `{kind:"count", value:5, of:7}`, a pair of two ratios, two series of 7 points with `null` on unlogged days, and notes `best_day` and `missed_days`.
  - `"today in progress is not missed, not averaged, never best"`: today has 0 meals, so it is absent from `missed_days.dates`. Today has 1 meal at 300 kcal, so `calories_avg` equals the mean of the other logged days, and `best_day` is never `"2026-12-06"`.
  - `"guard on keeps only days_logged and missed_days"`: with `sensitive: true` and the full example request, the pieces' figures are exactly `["days_logged", "missed_days"]`.
  - `"no protein goal turns the ring pair into the calorie ring alone"`: `goals.protein = null` gives `pieces[1]` as a single `ring` for `calories_vs_goal`.
  - `"best day prefers protein met, then closest to calories, later on a tie"`: build three full days where the day closest to calories missed protein, and assert the protein-met day wins. Build two equal days and assert the later one wins. With `goals.calories = null` there is no `best_day` piece.
  - `"drops unknown pieces, unknown figures and wrong kinds"`: the requests `{piece:"ring", figure:"days_logged"}`, `{piece:"spinner"}` and `{piece:"headline", figure:"weight"}` are all dropped.
  - `"a digit in title or label falls back to the default"`: `title:"Week 49"` gives `"Your week"`.
  - `"series under today is dropped; nothing left is null"`: `{window:"today", pieces:[{piece:"trend", figure:"protein_by_day"}]}` gives `null`.
  - `"keeps at most six pieces, a pair counting as one"`.
- [ ] **Step 2:** Run `npx vitest run server/services/__tests__/layout-panel.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `fillLayout` and `buildLayoutPanelBlock`. The result must pass `layoutPanelBlockSchema.parse`; assert that in one test.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(coach): fill the layout panel from one intake read`.

### Task 4: Wire it through the turn, and tell the model

**Files:** Every place `week_progress` / `weekProgress` / `weekProgressCard` is wired gets a `layout_panel` / `layoutPanel` / `layoutPanelCard` sibling:

- `server/routes/chat.ts` (`CARD_KINDS`)
- `server/services/chat-turn.ts` (the union near line 81, and the flag near line 496)
- `server/services/coach-pro-chat/types.ts` (`layoutPanelCard?: boolean`)
- `card-capability.ts`, `load-turn-context.ts`, `write-card-context.ts`
- `server/services/coach-blocks.ts`: the `getBlocksSystemPrompt` option `layoutPanel?: boolean`, plus a `withLayoutPanel(prompt)` splice applied after `withWeeklyReport`
- `server/services/coach-pro-chat/finalize-turn.ts`: a branch after the weekly report; `withProgressCard`'s `build` widens to `() => Promise<CoachBlock | null>`, where `null` returns `blocks` unchanged without logging; `what` gains `"Layout panel"`
- Tests: the existing `coach-blocks.test.ts`, `finalize-turn` tests, `chat.test.ts` and `card-capability` tests

**Interfaces:**

- Consumes: `buildLayoutPanelBlock` (Task 3) and `parseBlocksFromContent(...).layout` (Task 2).

- [ ] **Step 1: Write the failing tests.**
  - Prompt: with `getBlocksSystemPrompt(false, {writeCards:true, layoutPanel:true})`, the result contains `"layout"` and each name in `LAYOUT_FIGURES`. Without `layoutPanel` it contains neither `'"layout"'` nor `"best_day"`. The added text is at most 1300 characters (measure as the length difference between the two prompts), and `"\n\nExample response"` still appears exactly once.
  - Prompt rule text, checked as substrings: a panel is for a review over a stretch; never a panel and `week_progress` in one reply; for a past week, use `weekly_report`.
  - Finalize: with `layoutPanelCard: true`, a reply holding a `layout` request gets a `layout_panel` block placed before `quick_replies`. With `layoutPanelCard: false` it gets none. When the builder returns `null` there is no block and `log.warn` is not called.
  - Route: `cardKinds: ["layout_panel"]` is accepted (not 400).
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3: Implement the wiring and write the prompt text.** It covers pieces, windows, figure names, one example request and the three rules. The model writes only the title and labels, without digits. The spec's anchors must stay intact.
- [ ] **Step 4:** Run the same files. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(coach): offer the layout panel to apps that declare it`.

### Task 5: The Coach sees its panel (C1)

**Files:**

- Modify: `server/services/coach-pro-chat/card-lines.ts` (`lineFor` gets a `layout_panel` case)
- Test: `server/services/coach-pro-chat/__tests__/card-lines.test.ts`

- [ ] **Step 1: Write the failing test.** For the week example block,
      `lineFor(block)` equals
      `Panel "Your week" (7d to 2026-12-06): 5 of 7 days logged; protein 82% of goal; calories 96% of goal; protein by day 120, 95, -, 140, 110, -, 60; calories by day ...; best day Thursday 2026-12-03 (closest to the calorie goal with protein met); not logged Wednesday 2026-12-02, Saturday 2026-12-05`.
      Use a `-` for a null point. The exact separators are the builder's choice, but the test pins the values and the best-day reason.
- [ ] **Step 2:** Run it. Expected: FAIL (the case falls to `default`).
- [ ] **Step 3:** Implement it with the file's own `clean`/`num` helpers. Titles and labels go through `clean`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(coach): the Coach's history line for a layout panel`.

**End of slice 1:** one review pass (code-reviewer and ai-reviewer; `/code-review medium` as well if 300 or more code lines changed). Then PR, CI and merge. The server deploys on merge.

---

## Slice 2: app (after slice 1 is deployed)

### Task 6: LayoutPanel component, render case, outline slot, card kind

**Files:**

- Create: `client/components/coach/blocks/LayoutPanel.tsx`
- Create: `client/components/coach/blocks/layout-panel-utils.ts` (pure: percent, weekday names, spoken summaries)
- Modify: `client/components/coach/blocks/index.tsx` (a `layout_panel` case)
- Modify: `client/components/coach/blocks/pending-card-utils.ts` (`case "layout_panel": return "tall"`)
- Modify: `client/lib/coach-stream-body.ts` (`"layout_panel"` appended to `EXTRA_CARD_KINDS`)
- Tests: `client/components/coach/blocks/__tests__/layout-panel-utils.test.ts`, `__tests__/LayoutPanel.test.tsx`, plus the existing `pending-card-utils.test.ts` and `client/lib/__tests__/coach-stream-body.test.ts` (whose exact `cardKinds` array gains the kind)

**Interfaces:**

- Consumes: `LayoutPanelBlock` and `LayoutPiece` (Task 2), and the math and spoken helpers in `inline-chart-utils.ts`.
- Produces: `export default function LayoutPanel({ block }: { block: LayoutPanelBlock })`, plus these in the utils file:

  ```ts
  export function ratioPercent(v: { value: number; goal: number }): number; // Math.round(value / goal * 100)
  export function weekdayList(dates: string[]): string; // "Saturday, Sunday"
  export function noteText(
    figure: "missed_days" | "best_day",
    label: string,
    dates: string[],
  ): string;
  export function pieceSummary(p: LayoutPiece): string; // the one spoken string per piece
  ```

- [ ] **Step 1: Write the failing tests.**
  - Utils: `ratioPercent({value:82, goal:100}) === 82`. `weekdayList(["2026-12-05","2026-12-06"]) === "Saturday, Sunday"`. For more than 7 missed dates, `noteText` returns "Not logged on 9 days". `pieceSummary` of a protein ring is "Protein, 82 percent of goal", and of a series it names the highest day.
  - Component: rendering the week example shows the title, "5 of 7 days logged", "As of the Coach's reply", and one accessible element per piece whose label is its `pieceSummary`. No ancestor of any text has `aria-hidden="true"`. A pair renders both halves.
  - `slotFor` returns `"tall"` for a `layout_panel`, and the exact `cardKinds` array ends with `"layout_panel"`.
- [ ] **Step 2:** Run each file. Expected: FAIL.
- [ ] **Step 3: Implement.** Theme tokens only (`useTheme`, `Spacing`), with no new colours. The rings and sparklines either adapt the existing `RingChart`/`SparklineChart` or use smaller parts extracted from them (builder's choice, per the spec). A pair is a row of two at equal width.
- [ ] **Step 4:** Run the same files. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(coach): draw the layout panel`.
- [ ] **Step 6:** Simulator check with the `verify-ui` skill. Asking the Coach "How did my week go?" is a paid message, so get the owner's OK first. Capture light and dark. The panel shows, VoiceOver stops once per piece, and nothing overlaps.

**End of slice 2:** one review pass (code-reviewer and mobile-reviewer; `/code-review medium` as well if 300 or more code lines changed). Then PR, CI and merge. The OTA goes out only when the owner asks.
