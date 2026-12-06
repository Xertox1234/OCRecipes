# Coach layout block (roadmap C5): design

Status: draft for the owner's approval. Roadmap: `docs/COACH_ROADMAP.md`, Converse → C5
("The model arranges components from a fixed set and names the data; the server fills the
numbers").

## Intent

The Coach answers a question like "How did my week go?" with one panel it put together for
that question: a headline, a ring, a trend line or two, and a few short notes. Every number on
the panel is read from the user's own log by the server. The Coach chooses what to show and in
what order; it never writes a figure.

Today the Coach has two ways to show numbers, and both fall short of this:

- `day_progress` / `week_progress` are fixed cards. The numbers are real, but every week review
  looks the same, whatever was asked.
- `inline_chart` can draw many shapes, but the model writes the values. The numbers can be
  wrong, and the server can't check them.

The panel keeps the server's honesty and adds the model's choice of what matters.

## The example everything is checked against

"How did my week go?" gives one panel:

```
┌ Your week ───────────────────────────┐
│ 5 of 7 days logged                   │  headline  (figure: days_logged)
│ ◯ 82% protein goal │ ◯ 96% calories  │  pair of rings (protein_vs_goal, calories_vs_goal)
│ Protein   ▁▃▅▇▆▂▁                     │  trend (protein_by_day)
│ Calories  ▃▅▅▇▆▂▁                     │  trend (calories_by_day)
│ Best day: Thursday                   │  note  (best_day)
│ Not logged: Saturday, Sunday         │  note  (missed_days)
│ As of the Coach's reply              │
└──────────────────────────────────────┘
```

The owner called this "a good start".

## Goals

- One new block the Coach can ask for. It is an ordered list of pieces, each piece naming a
  figure from a fixed catalogue kept on the server.
- The server fills every number and every day name, or drops the piece.
- The app draws the pieces in order, with at most one side-by-side pair per row.
- Older app builds never see the new block and never get told it exists.

## Non-goals

- A free layout, where the model places things anywhere or styles them. That is ruled out
  (Approaches, C).
- Free tier. Free replies carry no blocks today (`freeReplyBlocks`), and this doesn't change.
- Live refresh. The panel is a snapshot of the reply (see Decisions → 7).
- Taps on the panel in v1. Pieces are not buttons.
- Weight, water, fasting or streak figures. None of these are stored. Weight tracking was
  retired in #384, and the only "streak" in storage is label verification. The catalogue
  covers what exists.
- Replacing `day_progress` or `week_progress`. They stay, and still answer quick questions.
- Saving a panel from a reply that was cut off mid-stream. Server-built cards are not saved
  for interrupted turns today, and this follows the same rule.

## Anti-goals: it fails even if it works when

- any number on the panel came from the model;
- the panel praises or charts a stretch of low eating that the low-intake guard would hide;
- an older build shows a broken or empty card;
- a follow-up like "why was Thursday best?" gets an answer that disagrees with the card.

## Approaches

- **A: fixed pieces plus a server catalogue of named figures (chosen by the owner).** The model
  picks pieces and figures by name. The server reads and fills them. This balances the model's
  choice against numbers it cannot get wrong.
- **B: ready-made panels.** A handful of fixed panels ("week review", "protein focus"), picked
  by name. This is safer and smaller, but every answer to the same question looks the same.
  It is the fallback if A proves too loose in testing: the same catalogue and pieces, but with
  the arrangements fixed on the server.
- **C: free layout.** The model writes the arrangement and the values. This is ruled out because
  it is `inline_chart` again, with the same number problem.

## Design

### The request the model writes

There is one request per reply, inside the blocks fence like the other server-built requests:

```json
{
  "type": "layout",
  "title": "Your week",
  "window": "7d",
  "pieces": [
    { "piece": "headline", "figure": "days_logged" },
    {
      "piece": "pair",
      "items": [
        { "piece": "ring", "figure": "protein_vs_goal" },
        { "piece": "ring", "figure": "calories_vs_goal" }
      ]
    },
    { "piece": "trend", "figure": "protein_by_day" },
    { "piece": "trend", "figure": "calories_by_day" },
    { "piece": "note", "figure": "best_day" },
    { "piece": "note", "figure": "missed_days" }
  ]
}
```

- `window` is one of `today`, `7d`, `14d`, `28d`, and it applies to the whole panel. That gives
  one data read per panel (Decisions → 5). `28d` fits the existing 35-day limit.
- `title` is model text: at most 40 characters, with no digits. A title with a digit is replaced
  by the window's default title ("Today", "Your week", "Last 2 weeks", "Last 4 weeks").
- A piece may carry an optional model `label` (at most 30 characters, no digits) that replaces
  the figure's default label. A label with a digit is dropped and the default is used.
- At most 6 pieces, counting a pair as one. Extra pieces are dropped from the end.
- Only one request per reply counts (the first one, as for the other kinds).

### Pieces (v1)

| Piece      | Takes a figure of kind                     | Draws                                   |
| ---------- | ------------------------------------------ | --------------------------------------- |
| `headline` | count or scalar                            | one large line ("5 of 7 days logged")   |
| `ring`     | ratio                                      | a ring with the percentage and label    |
| `trend`    | series                                     | a sparkline with a label                |
| `stat_row` | 2–3 scalars                                | small labelled numbers in one row       |
| `note`     | day names                                  | one short line ("Not logged: Sat, Sun") |
| `pair`     | two of the above, not `pair` or `stat_row` | the two side by side                    |

A piece whose figure is the wrong kind is dropped.

### The figure catalogue (v1)

All of these come from one read of the window, as defined under "The data read" below.

| Figure                                                            | Kind      | Meaning                                                                                      |
| ----------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------- |
| `days_logged`                                                     | count     | days with at least one item, of the window's days                                            |
| `calories_avg`, `protein_avg`, `carbs_avg`, `fat_avg`             | scalar    | mean over logged days only                                                                   |
| `calories_vs_goal`                                                | ratio     | `calories_avg` ÷ calorie goal                                                                |
| `protein_vs_goal`, `carbs_vs_goal`, `fat_vs_goal`                 | ratio     | the macro's average ÷ its goal                                                               |
| `protein_days_met`, `calorie_days_met`                            | count     | days meeting the goal, using the weekly report's rules (`proteinMet`, `inRange`)             |
| `calories_by_day`, `protein_by_day`, `carbs_by_day`, `fat_by_day` | series    | one point per day; a day with nothing logged is a gap, not zero                              |
| `missed_days`                                                     | day names | days with nothing logged (shown as weekday names for 7d and less, otherwise as a count line) |
| `best_day`                                                        | day names | see the open question below                                                                  |

That is 17 figures. The `today` window allows only the count, scalar and ratio figures; a series or
day-name figure under `today` is dropped.

### The data read

A single function reads the window with the same code path as `get_intake_history`
(`server/services/coach-tools/intake-history.ts`). The builder extracts that tool's read and
guard into a shared reader, and both the tool and the panel call it. This means:

- the read always covers at least the last 7 days, so the low-intake guard sees a full week;
- when the guard trips (`sensitive`), every number and every goal is blanked, exactly as the tool
  does today. The panel then keeps only figures that need no intake numbers (`days_logged`,
  `missed_days`), and drops the rest. If no piece is left, there is no panel, and the reply's
  text stands alone. No new threshold is added.
- a goal that is unset or 0 means no goal: any `*_vs_goal` ring and any `*_days_met` count for
  it is dropped.

### What the server does with the request

The request is read in `server/services/day-progress-request.ts` next to the existing readers,
and swapped in `proReplyBlocks` (`coach-pro-chat/finalize-turn.ts`) through `withProgressCard`,
like `week_progress`. Rules:

- An unknown piece, unknown figure, wrong kind or a figure the guard blanked: that piece is
  dropped. In a `pair`, if one half is dropped, the other is drawn alone.
- No pieces left, or the build throws: no panel. The build logs at `warn` like the others.
- The built block (`type: "layout_panel"`) carries `title`, `window`, `endDate`, and the
  filled pieces, with each piece's numbers and default or model label. The block schema in
  `shared/schemas/coach-blocks.ts` rejects the model-written `layout` form, like the other
  server-built kinds.
- The card is built only when the existing write-card conditions hold and the app declared the
  kind (below).

### Telling the model

- The app adds `"layout_panel"` to `cardKinds` (`EXTRA_CARD_KINDS` in
  `client/lib/coach-stream-body.ts`). The server adds it to `CARD_KINDS` in
  `server/routes/chat.ts` and to the hand-copied union in `chat-turn.ts`.
- The layout text is spliced into the blocks prompt (`getBlocksSystemPrompt`) only when the kind
  is declared. An older build never hears of it, so it never gets a panel. Nothing needs to be
  turned into a plainer card.
- Budget: at most about 1.3k characters, the size of the chart and compare rules. It lists the
  pieces, the windows and the figure names with one line each, and gives the week example. It
  must not break the anchors `INLINE_CHART_LINE`, `"\n\nRules:\n"` or `"\n\nExample response"`.
- A rule in the text: use a panel when the user asks for a review or a "how did I do" over a
  stretch. Keep `day_progress` and `week_progress` for a quick total. Never put a panel and a
  `week_progress` in the same reply.

### The app

- `renderBlock` (`client/components/coach/blocks/index.tsx`) gets a `layout_panel` case that
  draws a new `LayoutPanel` component: the title, the pieces in order, and the caption "As of the
  Coach's reply".
- The existing `RingChart` and `SparklineChart` take a whole `inline_chart` block, and bar,
  progress and stat_row aren't exported. The builder chooses whether to adapt the pieces into
  that shape or extract smaller parts. Either way, the math helpers in `inline-chart-utils.ts`
  are reused.
- Accessibility: each piece is one screen-reader stop with a spoken summary ("Protein, 82
  percent of goal"; "Protein by day, highest Thursday"). The helpers in `inline-chart-utils.ts`
  are reused. Decorative text is hidden on the leaf, never with a hidden wrapper `View` (see
  `docs/solutions/runtime-errors/hidden-wrapper-view-on-profile-blanks-ios-accessibility-after-sign-out-2026-12-06.md`).
- C4 outline: `slotFor` gets a `layout_panel` case with the tall slot.

### The Coach seeing its own panel (C1)

`lineFor` in `server/services/coach-pro-chat/card-lines.ts` gets a `layout_panel` case. The line
carries the filled values, so a follow-up answer agrees with the card. For example:
`Panel "Your week" (7d): 5 of 7 days logged; protein 82% of goal; calories 96% of goal; best day
Thursday; not logged Saturday, Sunday.` Series appear as a short list of the day values.

### Rollout

`CARD_KINDS` is a strict enum: an app that sends a kind the server doesn't know gets a 400.
The server ships and deploys first. The app's `cardKinds` change goes out after (OTA on the
owner's ask). The plan will likely be two slices in that order: server, then app.

## Decisions (my calls, open to correction)

1. One window per panel: one read, and simpler for the model.
2. The model writes only the title and labels, never with digits. Day names in notes come from
   figures, not from the model.
3. The low-intake guard is the existing one, reused through a shared reader.
4. A goal that is unset or 0 drops the pieces that need it.
5. Pieces share the window's read; there are no per-piece reads.
6. At most 6 pieces, and a pair counts as one.
7. A snapshot, not live: the panel can span 28 days and its point is the review at the time of
   asking. The caption says "As of the Coach's reply", as the week card already does when it falls
   back.
8. No taps in v1.
9. Averages are over logged days only, so a day not logged doesn't drag the average to zero. The
   headline count (`days_logged`) shows the gaps.
10. **The window ends today, and today is treated as still in progress.** Today counts in
    `days_logged` and shows as the last point of a series once something is logged. It is never
    listed in `missed_days`, and it is left out of the averages, the `*_vs_goal` rings and the
    `*_days_met` counts, so a half-logged day doesn't pull them down. The `today` window is the
    exception: there, today is the whole window.
11. **No past stretches in v1.** The request has no end date, so every panel ends today. For
    "how did last week go?" the prompt sends the model to the weekly report it already has, or
    to text. An `endDate` can be added later. The guard then has to judge the 7 days ending at
    that date.
12. **What "too loose" means for the fallback to B.** The owner tries A on a phone. If panels
    come out muddled (many dropped pieces, or a panel next to a `week_progress`), we switch to B.
    There is no eval run unless the owner asks for one, and it needs a cost quote first.
13. **Unset calorie goal.** `week_progress` falls back to the app's default goal, but the panel
    drops pieces that need a goal (Decision 4). For a user with no goal set, the two cards
    differ. This is on purpose: the panel shouldn't measure someone against a goal they never
    set.

## Owner decisions

1. **Best day (owner, 2026-12-06: option 1).** The best day is the logged day closest to the
   calorie goal that also met the protein goal. If none met protein, it is the one closest to
   the calorie goal. A low-intake week has no best day (the guard blanks it). My calls within
   that rule: only a full day can win (the weekly report's
   `FULL_DAY_MEALS`), so today can't; no calorie goal means no best day; a tie goes to the later
   day. The Coach's C1 line states the rule with the day ("best day Thursday: closest to the
   calorie goal with protein met"), so a follow-up explains it the same way.

## Left to the builder

- Whether to adapt the chart components or extract smaller ones.
- Names of internal functions and files, and the exact default labels.
- Test layout, following the existing per-kind tests (`coach-blocks.test.ts`,
  `card-lines.test.ts`, `index.test.tsx`, `pending-card-utils.test.ts`,
  `coach-stream-body.test.ts`).
