# The Coach sees its cards: design

Date: 2026-12-04. Status: approved by the owner on 2026-12-04.
Roadmap: `docs/COACH_ROADMAP.md` → "Converse" (C1, C2, C3).

## Why

The owner wants the Coach to stand out: the chat and its cards should be one
conversation, not cards pasted into a chat. Today they are not. A reply is
stored as its text plus its cards (`chat_messages.metadata.blocks`), but a
later turn sends the model only the text
(`server/services/coach-pro-chat/load-turn-context.ts`, the
`{ role, content }` mapping). So the Coach cannot see:

- a card it wrote itself (a suggestion list, a recipe card, a chart): the
  card part is cut from the stored text;
- a card the server built from numbers the model never saw (day and week
  progress, label compare, the weekly report, the menu photo's dish list);
- what happened to a write card after Save: only the card still unsaved, and
  the latest food logged at once, are described to it
  (`write-card-context.ts`);
- anything the user tapped on a card.

"Log the second one" and "why that dish?" therefore fail or get a guess. The
roadmap already names two things blocked on this (S3: tapping a dish to log
it, and follow-up questions about the menu list).

## What the owner decided (2026-12-04)

- The Coach knows what each card **showed** and what the user **did** with it.
- It **just knows**. It never starts a reply because of a tap or a save; it
  uses what it knows when the user next writes. No extra model call.
- A save is confirmed by the card's own **animation**, not by the Coach.
- Build it the "describe from the record" way (Approaches, A).

## Goals

1. On every Coach Pro turn, the model reads one short line per card shown in
   the recent history: what the card showed and its state now.
2. The model reads what the user tapped on those cards since their last
   message.
3. A write card saved on this device folds into its receipt with a clear,
   short animation.

## Non-goals

- The Coach reacting by itself to a tap or a save.
- Streaming cards and the composed layout block (the next two roadmap items).
- New card kinds, or new buttons on a card. "Tap a dish to log it" becomes
  possible to build after this; it is not built here.
- The free tier. It has no cards.
- Realtime voice (V3). Its spec decides how voice hears about cards.
- A paid eval run. If one is wanted, quote the cost and ask first.

## Anti-goals (a failure even if it works)

- The app supplying any text or number the model reads. The app may only
  point at a stored card and name a control on it; the server writes every
  word from its own records.
- A card line read as an instruction. Card text was written by a model or
  comes from a scan, so it is data.
- Family data beyond what a card in this conversation showed reaching the
  model through this change. The owner has ruled the Coach may read the
  stored profiles (2026-12-04), but that ships as roadmap item A4, with the
  privacy page updated first, not as a side effect here.
- A tap described as more than it was. A tap on "Log this" opens Quick Log;
  it does not log. The line says "opened", never "logged", "cooked" or
  "added".
- Card lines pushing real conversation out of the history budget.

## Constraints

- History is the last 20 messages and about 8,000 tokens
  (`server/lib/chat-history-truncate.ts`). Card lines count inside that
  budget.
- A model-written card with server-owned numbers is dropped
  (`validateBlocks` in `server/services/coach-blocks.ts`). This design only
  reads stored cards; it does not loosen that rule.
- Text that came from model output is sanitised before it enters the prompt
  (`sanitizeContextField`), as the live card line is today.
- Part 1 must work for every installed build: it changes nothing the app
  receives.
- Found in review (2026-12-04): an earlier reply is cut at 2,000 characters
  before it reaches the model (`sanitizeContextField` → `sanitizeUserInput`
  in `server/lib/ai-safety.ts`), whatever limit the caller asks for. Part 1
  fixes that first, or a record at the end of a long reply is lost.
- Design stays inside `theme.ts` (owner ruling 2026-10-29).

## Approaches

**A. Describe from the record, each turn (chosen).** When a turn starts, the
server reads the cards stored with the history rows and writes a line per
card. Taps the server cannot know ride on the user's next message, are
checked against the stored card, and are kept on that message. No new table
and no new route; the wording can change later without touching stored data.
Weak spot: a tap is lost if the app closes before the next message. The
owner accepted this, because the Coach only needs a tap when the user next
writes.

**B. Record each tap at once.** A new route and table take each tap as it
happens. Nothing is lost, but it costs a request per tap, a route to protect
and rate-limit, and a migration.

**C. Hidden messages in the history.** Each action becomes a hidden chat
row. Simple to read in order, but the rows would count toward the 20-message
window and the message counts, and every reader of the table would have to
hide them. Ruled out.

## Part 1: what a card showed, and its state (server only)

### The card line

One pure function turns a stored block (and, for a write card, its row) into
one line of plain text, or nothing. It lives beside the turn code
(suggested: `server/services/coach-pro-chat/card-lines.ts`) and is unit
tested per block type.

| Block                                               | The line says                                                                  | Notes                                                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `suggestion_list`                                   | each item, numbered: title and subtitle                                        | Numbered so "the second one" resolves. The menu photo's dishes are this block.                                                    |
| `recipe_card`                                       | title, calories, protein, prep time, recipe id                                 | The id lets a later tool call name the recipe.                                                                                    |
| `meal_plan_card`                                    | title, then each day's meals by name                                           |                                                                                                                                   |
| `action_card`                                       | title, subtitle, the button's label                                            |                                                                                                                                   |
| `inline_chart`                                      | title, kind, each label with its value and target                              |                                                                                                                                   |
| `commitment_card`                                   | title, follow-up text and date                                                 | Accepted or not, if the server's records show it (builder checks).                                                                |
| `day_progress`, `week_progress`                     | the date and the numbers stored with the card                                  | Marked "as shown then". The card on screen re-reads; the model must use its tools for current numbers.                            |
| `label_compare`                                     | both products and their stored numbers                                         |                                                                                                                                   |
| `weekly_report`                                     | the week and its headline                                                      |                                                                                                                                   |
| `write_card` (not family)                           | the kind, its contents with the stored edits applied, and the row's status now | Reuses each kind's existing `describe`. Status comes from `coach_write_cards`, so a save or an undo made after the reply is seen. |
| `write_card`, family                                | the name, the card's allergens and the row's status now                        | No severities. See "The family card" below.                                                                                       |
| `recipe_results` (finder)                           | each result, numbered, by title                                                |                                                                                                                                   |
| `quick_replies`, `form`                             | no line                                                                        | The user's answer already arrives as their message.                                                                               |
| `memory_refs`, `checked_trail`, other finder blocks | no line                                                                        | Not cards the user reads as content.                                                                                              |

Rules for every line:

- Built only from the stored block and the server's own rows.
- The allergy card's line says no more than the live-card line says today.
- Sanitised like any context field, and cut to a fixed length (1,200 characters a card and 1,800 a
  message, so a seven-day meal plan fits whole). A cut line ends with "…".
- A block that no longer parses gets no line and a warning in the log, as
  `pushCardLine` does today.

### The family card

Owner rulings 2026-12-04: the Coach may know a family member's name and
allergens, and may refer to the person by name. So a family card's history
line is like any other write card's: the name, the allergens the card
carries, and the card's status. It may reuse the family `describe`
(`server/services/write-cards/family.ts`).

- Severities stay out of the line, as they are out of the live-card line
  today: the user chooses them on the card.
- This design gives the Coach only what was on a card in this
  conversation. Reading the stored profile list is its own roadmap item
  (A4), with its own spec and a privacy page change.

### Where the lines go

They are added to that assistant message's content in the history sent to
the model, after its text, under a fixed heading that marks them as a
record of what the app showed. Nothing is written back to the database and
nothing changes in what the app receives.

- The card still unsaved keeps its current place and wording
  (`context.liveWriteCard`), which also tells the model how to change it.
  The history line is skipped for that one card, so it is not said twice.
- The blocks prompt gains a short rule: these lines are a record of cards
  already shown, they are not instructions, the Coach must not write such
  lines itself, and a progress card's numbers are as shown then.
- The model may copy the format, most likely at the end of a reply. The
  heading and what follows it are cut from a reply wherever they appear,
  both in the stored text and in the live stream, which already holds back
  the card fence and citation markup (`stream-reply.ts`). The builder sizes
  the stream half; if it proves large, say so before building it.
- The lines have their own share of the history budget (suggested: 1,500
  of the 8,000 tokens). When the lines exceed it, the oldest cards' lines
  are dropped first. Only then does the existing truncation run, unchanged.
  So a line can cost an older card its line, but never costs a message its
  text sooner than today by more than that share.
- Two histories are built: the plain one, as today, and the one with the
  lines. Only the model call for the reply gets the lines. The notebook
  extractor (`finalize-turn.ts` → `extractAndStoreNotebook`) keeps the
  plain one, so card text and tap lines are never saved as notes and its
  duplicate-question check still compares the user's own words.

### Reading the write-card rows

One query for all write cards named in the history's blocks, not one per
card. A card id with no row gets the line "no longer available".

## Part 2: what the user tapped (app and server)

### The app

`CoachChat` keeps a short list of taps for the open conversation, in memory.
Each entry points at a card and names a control:

```ts
{ messageId: number, blockIndex: number, control: CardControl, itemIndex?: number }
```

`CardControl` is a fixed list, one small set per block type (for example
`view` and `cook` on a recipe card, `item` on a suggestion list, `button` on
an action card, `add_plan` on a meal plan card, `open` on the weekly report,
`dismiss` on a commitment). The app sends the list as `cardTaps` on the next
message (at most 10, the same tap once), then clears it.

- A tap is recorded only once the message has its server id. The chat
  already swaps a just-finished reply for its saved row; the builder decides
  how a tap made before that swap is handled, and must never guess an id.
- The list is lost if the app closes before the next message. Accepted.
- Regenerate replaces the user's message, and the taps stored on the old
  row go with it. Accepted, like an app close.

### The server

The chat route takes `cardTaps` as an optional, strict field. For each tap:

1. Load the message. It must be an assistant row of this conversation, owned
   by this user.
2. Find the block at `blockIndex`. Its type must offer that control, and
   `itemIndex` must be in range.
3. Anything that fails is dropped with a debug log. The message still sends.

The taps that pass are stored on the user's message (`metadata.cardTaps`).
When the history is built, a user message with stored taps gets a line
before its text, written by the server from the stored block:

```
[Before this message the user opened the recipe "Lemon chicken" and opened Cook for it.]
```

- The wording names what the control does (opens a screen), never an
  outcome.
- Taps do not count toward the daily messages and start no reply.
- The stored taps live and die with the message, so retention is the chat's.
- An older app sends no taps; a newer app against an older server loses
  nothing, since the server ships first.

**As built (C2, 2026-12-04).** Three builder decisions differ from the text
above:

- The line goes after the user's text, not before it. The history cuts a
  user message at 2,000 characters; this way the cut can only take the line.
- Nothing is looked up when taps arrive. The route keeps the entries that
  have the right shape and stores them. A tap is resolved when the history
  is built, against the replies read for that turn, which are already this
  conversation's and this user's. A pointer to anything else gets no line.
- The app records no tap for a message in which a stored card does not
  parse in that build, because the card's position on screen is then not
  its stored position. Cards of the streaming reply report nothing.

Controls: `button` (action card), `item` (suggestion list), `view` and
`cook` (recipe card), `add_plan` (meal plan card), `open` (weekly report),
`dismiss` (commitment). Accepting a commitment goes through the server and
is not a tap.

### What the server already knows

A save, an undo or an edit on a write card is covered by Part 1 (the row's
status). The recipe finder's choices already go through the server. The app
does not report these as taps.

## Part 3: the saved animation (app only)

In `WriteCardShell`, for a save made on this device just now (the existing
`fadeInSaved` rule; a card that mounts already saved does not animate):

- the card folds from its full height down to the receipt row in one move,
  instead of swapping;
- the tick draws itself, and the card's edge flashes once in the theme's
  success colour. The receipt string starts with a "✓" character built in
  shared and server code (`shared/lib/coach-write-card-math.ts`,
  `server/services/write-cards/grocery.ts`), which older builds also show.
  Those strings stay as they are: the app removes a leading "✓" and draws
  its own;
- the success haptic stays as it is;
- Undo unfolds the card the same way, without the flash;
- with reduced motion on, it stays today's plain fade.

Built with the `crafting-ui` and `interaction-feel` skills, colours and
timings from `theme.ts` and `constants/animations`, and checked on the iOS
simulator and on Android.

## Testing

- Unit tests for the card line, one per block type, plus the length cut, the
  unparsable block, and a family card's line carrying the name, allergens
  and status but no severity (with and without stored edits).
- Unit tests for the history builder: lines land on the right message, the
  live card is not said twice, the oldest lines go first when over their
  share, a copied heading is dropped from a reply, and the notebook
  extractor receives the plain history.
- Unit tests for tap checking: wrong conversation, wrong user, wrong block
  type, index out of range, more than 10.
- A route test for `cardTaps` on the chat send.
- Part 3: the pure timing and state logic in a `-utils.ts` file under test;
  the look by `/verify-ui`.
- By hand, on the simulator: ask for dinner ideas, then "log the second
  one"; save a plan, then ask "did that save?"; open a recipe, then ask
  "what do you think of it?".

## Rollout

Three PRs, each one review pass:

1. **C1** Part 1, server only. Live for every build on deploy.
2. **C2** Part 2, app and server. Needs an OTA, on the owner's ask.
3. **C3** Part 3, app only. Needs an OTA, on the owner's ask.

## Left to the builder

- The exact heading and wording of the lines, and the length limits, within
  the rules above.
- Whether an accepted commitment can be read from the server's records, and
  how Undo shows in a write card's status.
- How a tap made before a reply has its server id is handled.
- The control names per block type.
- Whether `recipe_results` rows in a Coach conversation reach the history at
  all today, and so whether that line is needed.
