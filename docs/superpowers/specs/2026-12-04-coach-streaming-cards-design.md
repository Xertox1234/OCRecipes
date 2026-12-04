# Coach roadmap C4: a card's outline arrives with the reply

Date: 2026-12-04. Status: **Changed after the measurement, 2026-12-04.** The
owner approved the design below, the measurement showed its server half
answers a wait that is not there, and the owner then chose the app-only
outline ("What is built instead", near the end). The server half and the
safety-check exception are **not built**.

## Intent

The owner wants the Coach to stand out. Today a reply's words type out, the
typing stops, and then nothing happens for a moment before the cards appear
all at once. The reply should feel like one thing being made: while the Coach
is still writing, the person can already see that a card is on its way and
roughly what size it is.

The owner has not used the Coach on a phone recently and handed the "how" to
the builder. Every choice below is the builder's call unless it says
otherwise.

## What happens today

- The model writes prose first, then one fenced `coach_blocks` JSON array.
- The reply generator (`generateCoachProResponse` in
  `server/services/nutrition-coach.ts`) lets prose out one checked sentence at
  a time. From the first backtick on it lets nothing out
  (`coach-sentence-release.ts`): the whole fence leaves as one chunk after the
  model has stopped and the unsafe-advice check has passed on the full reply.
  So `streamProReply` never sees a fence grow; it sees none, then a whole one.
- After the model stops, `finalizeTurn`
  (`server/services/coach-pro-chat/finalize-turn.ts`) parses the fence, drops
  cards that fail a check, fills the server-built cards from the database,
  builds the write card, saves the message, then sends one `blocks` event.
- The app (`client/hooks/useCoachStream.ts`) types the text out at its own
  pace and shows the cards only when the text has finished **and** the server
  is done. `StreamingBubble` draws them.
- So the empty moment runs from "the text stops typing" to "the server is
  done". It has two parts: (a) the model writing the fence, and (b) the
  database work and the save. Neither is **measured**. The typing lags behind
  the server, which shortens what the person sees of both.

## Goals

- From the moment the server knows a card is coming, the app shows an outline
  of it under the text.
- When the real card is ready it takes the outline's place, in place, with one
  entrance and no jump.
- No card content is shown before the checks that exist today have passed.

## Non-goals

- Card contents arriving piece by piece (a title, then rows). This is narrower
  than the roadmap's wording "fills in as the reply arrives"; the roadmap line
  is reworded when this is built. See Approaches.
- The free tier (it has no cards), a cached reply, the photo and barcode chat
  routes, and the recipe finder's offer path. They keep today's behaviour.
- Any change to what the model is told or to how cards are checked.

## Anti-goals

- A card's words or numbers appearing and then being removed.
- An outline on every reply. Most replies carry only quick replies; an
  outline there would be noise.
- An outline that can be tapped, read out by a screen reader, or recorded as
  a card the Coach "showed" (C1) or the person "tapped" (C2).

## Approaches

1. **Outline first (chosen, builder's call).** The server tells the app which
   kinds of card are coming; the app draws an empty outline per card; the real
   card replaces it. Safe, because an outline makes no claim. Small: one new
   stream event, one scanner, one outline component.
2. **Contents as they arrive.** Parse the half-written JSON and draw titles
   and rows as they land. Closest to the roadmap wording, but the checks
   (allergens, unbacked claims, the safety screen) need the finished card, so
   content could appear and be withdrawn. Server-built cards have no content
   to stream at all. Rejected for now.
3. **Send finished cards one at a time, earlier.** Check and send each card as
   its JSON closes rather than at the end. Real content sooner, but the safety
   screen can still replace the whole reply afterwards, the message is not
   yet saved, and a write card must not exist for a reply that is withdrawn.
   Rejected for now.

Approach 1 leaves the door open to 2 or 3 later: the outline is where the
content would land.

## An outline can be withdrawn

A card that was announced may still not arrive: a check drops it, its JSON is
broken or cut off, the safety screen replaces the reply, or the person leaves.
This is rare but real, and it corrects what the owner was told in the
conversation ("nothing shown is ever taken back"): no **content** is ever
taken back; an **outline** can be.

- When the final cards arrive, an outline with no card to take its place
  closes quietly (height to nothing, no message, no error).
- On a safety replacement, an error, or a stop, every outline goes at once.
- The server does not announce a card it already knows it will drop: a
  commitment card while notes are paused, and any kind the app did not say it
  can draw.

## Design

### Server

- New stream event in `server/services/coach-pro-chat/types.ts`:
  `{ type: "cards_pending"; kinds: string[] }`. It carries the whole list so
  far, in order, so a repeated or late event is harmless.
- A pure function next to the fence scanner reads the raw reply so far and
  returns the kinds of the cards in an open or closed fence, as soon as each
  card's `"type"` value is complete. It never returns a kind for text that is
  not inside a fence, and its list only ever grows as the reply grows.
- **Where the kinds are read (builder's call, the one the owner should
  check).** To cover part (a) of the empty moment, the kinds must be read
  inside `generateCoachProResponse`, while the fence is still held back. The
  generator gains one chunk type that carries kinds only. This is a signal
  taken from text the unsafe-advice check has not yet passed, so it is kept
  harmless by construction: each kind must be one of a fixed list of names in
  the server's code, no text the model wrote ever travels in it, the release
  rules for prose and for the fence itself do not change, and a safety
  replacement clears every outline. If the measurement shows part (a) is too
  short to matter, the kinds are read in `stream-reply.ts` instead and the
  generator is left alone.
- `streamProReply` (`stream-reply.ts`) turns that chunk into the event, and
  filters it there, where the app's declared abilities and `notesPaused` are
  known. It also adds `write_card` once a write tool has left a proposal or a
  food was logged at once, which is known before the prose starts (both can
  happen in one turn: two outlines).
- Announced only when the final card will be of that kind:
  - Never: `quick_replies`, `memory_refs`, `checked_trail` (small, and in most
    replies); a model-written `write_card` or finder kind (always dropped by
    `validateBlocks`); `commitment_card` while notes are paused.
  - `day_progress`, `week_progress`, `label_compare`, `weekly_report`: only
    when the app declared that card and write cards.
  - `action_card`: its action comes after its type, so it is announced as a
    plain card. An allergy action that the server turns into a write card
    keeps its outline; the match below allows for it.
  - `inline_chart`: announced; a chart of a newer kind that this app cannot
    draw is a known, rare withdrawal.
- The serializer in `server/services/chat-turn.ts` sends any event it does not
  know as `blocks`; it needs its own branch for the new event.
- Nothing is sent after a safety replacement. `finalizeTurn` and the `blocks`
  event are unchanged: the final cards stay the only truth.

### App

- `useCoachStream` keeps the pending kinds beside the text and clears them on
  safety replacement, error, stop and finish. Older app builds ignore the new
  event (the handler reads only the fields it knows), so no capability flag is
  needed.
- `StreamingBubble` draws one outline per pending kind under the text, in the
  slot the card will take. Outlines come in a small number of sizes (for
  example a short card, a medium card, a tall card); each kind maps to one.
  The builder picks the sizes from the real cards' usual heights.
- The cards still appear at the same moment as today (text finished, server
  done). Each card that matches an outline replaces it in place; the outline
  does not exit separately and the card does not enter twice. An unmatched
  outline closes.
- Final order is not announcement order: the trail leads, server-built cards
  sit before the quick replies, write cards come last. The app therefore draws
  the outlines in the order the final cards will take (write-card outlines
  last), and matches by kind, not by position. The trail and quick replies
  arrive with no outline and enter as they do today.
- The final cards reach the screen through `onDone` into `streamBlocks`
  (`CoachChat.tsx`), and the hook clears its own state in the same tick, so
  the match is made in that render. `CoachOverlayContent.tsx` also uses the
  hook and draws no cards: it needs nothing and must not break.
- An outline that would be visible for less than a blink should not appear;
  the builder picks a short delay before it shows.
- Look and motion stay inside `theme.ts` and
  `client/constants/animations.ts`. Reduced motion: a still outline, no
  pulse, and the swap snaps.
- The outline is hidden from screen readers, cannot be pressed, and is never
  in the card record or the tap record.

### Tests

- The kinds scanner: fed every prefix of sample replies (each card kind, two
  cards, broken JSON, a fence-like string in prose), the list never shrinks
  and never names a kind the finished reply does not contain.
- The generator: the kinds chunk carries only names from the fixed list, the
  prose and fence release is unchanged with it, and nothing follows a safety
  replacement.
- `stream-reply`: the event's order against text, write-tool and safety
  events; the filters above; nothing after a safety replacement.
- App: pure helpers for kind-to-outline size and for matching final cards to
  outlines.
- Seen on the iOS simulator with a recording across a reply, in light, dark
  and reduced motion.

## Measured, 2026-12-04

Five Coach Pro replies on a local server with the demo account (plan Task 0).
Times in milliseconds. "Typing ends after cards" is how long the app's
typing would still run after the `blocks` event arrived, from replaying the
text arrivals through `nextReveal`; step pacing, which delays typing further,
is not counted.

| Message                 | Cards in the reply          | (a) fence written | (b) model done to `blocks` | Typing ends after cards | Seen wait |
| ----------------------- | --------------------------- | ----------------- | -------------------------- | ----------------------- | --------- |
| Three dinner ideas      | trail, quick replies        | 600               | 41                         | 2591                    | 0         |
| How is my day going     | day progress, quick replies | 511               | 12                         | 2105                    | 0         |
| Plan dinners for 3 days | trail, write card (plan)    | no fence          | 21                         | 2351                    | 0         |
| Log a caesar salad      | trail, write card (food)    | no fence          | 20                         | 1309                    | 0         |
| Protein chart, 7 days   | trail (no chart came)       | no fence          | 8                          | 2842                    | 0         |

What this shows:

- **There was no empty moment in any of the five.** The cards were ready 1.3
  to 2.8 seconds before the typing finished. The cards wait for the typing,
  not the other way round.
- Part (b), the server's own work, is 8 to 41 ms here. It will be longer
  against the production database, but not by seconds.
- Part (a) was about half a second for a fence holding only small cards.

What it does not show: no reply carried a large model-written card (a
`meal_plan_card`, a `suggestion_list`, an `inline_chart`). Such a fence could
take a few seconds to write and outlast the typing. Not measured. Five
replies is a small sample, on a local server.

By the rule below, the design above is **not built as written**: the server
half (the scanner, the generator chunk, the `cards_pending` event) answers a
wait that was not there.

## What is built instead: the app-only outline (owner's choice, 2026-12-04)

The finished, checked cards already reach the app while the text is still
typing. The app uses that time: it shows an outline for each card it already
holds, and the real card takes the outline's place when the typing ends.

- **No server change.** Nothing is read from unchecked text. The "Server"
  part of the design, the `cards_pending` event and the safety-check
  exception above are not built.
- **Where the outlines come from.** When the `blocks` event arrives,
  `useCoachStream` works out one slot per card the footer will show (the
  valid blocks, without the finder kinds, which the saved message draws).
  A slot is a card outline in one of three sizes, a one-line spacer for the
  trail, or nothing (quick replies, memory tags). The list sits in the text
  store beside the text.
- **When they show.** Only while the reply is still typing, it has text, no
  real cards are up yet, and at least one slot is a card. After a short
  delay, so a reply whose typing ends at once shows none.
- **The swap.** The cards still appear at the same moment as today. Each
  slot keeps its place: the card enters as it does today and its outline
  fades out behind it over the same time, so there is no empty beat. The
  trail's spacer keeps a card from landing one line below its outline.
  Outline heights are three fixed sizes (a write card is sized by
  whether it still waits for Save), so a card may be a little taller or
  shorter than its outline; what is under it moves by that much. This
  corrects what the owner was told when choosing ("the sizes are exact"):
  which cards and how many is exact, their heights are near.
- **Nothing is withdrawn in normal use.** Every outline stands for a card
  the app already holds. An error, a stop or a dead connection clears the
  outlines together with the rest of the live reply.
- **Not cleared at the finish.** The list is cleared when the next reply
  starts, on a stop, an error and a safety replacement. Clearing it at the
  finish could land one render before the cards and leave an empty frame;
  the bubble stops drawing outlines once it has cards instead.
- Unchanged from the design above: outlines are hidden from screen readers,
  cannot be pressed, and are never in the card or tap record; reduced motion
  gets a still outline and no fade.
- **Seen, 2026-12-04, iOS simulator** (three live replies, recorded and
  cut into frames): the day card in light mode and with Reduce Motion, a
  trail plus a food receipt in dark mode. The outline showed for about 1.5
  to 2 s under the typing text; the card took its place with no empty
  frame; with a trail, the card landed exactly where its outline sat. Two
  of the three runs used the earlier heights (the day card and the receipt
  both drew the medium outline); the final heights were seen in the Reduce
  Motion run only. Not seen: a list, a chart, a card waiting for Save,
  Android, a phone.
- **Still not covered:** a reply whose cards arrive after the typing has
  ended gets no outline (the empty moment the first design aimed at, not
  seen in the five measured replies).

## Not known yet

- **How long the empty moment is.** The plan's first step, before any other
  code, times its two parts separately on a few real replies with cards: (a)
  last prose sentence out to the model stopping, (b) the model stopping to the
  `blocks` event, plus how much of each the person actually sees after the
  typing lag. This takes a few real Coach messages (paid; a cost quote and the
  owner's OK come first). What the numbers decide:
  - both parts usually under a quarter of a second seen: stop, the feature is
    not worth building, and say so to the owner;
  - only (b) matters: build without touching the generator;
  - (a) matters: build as designed.
- How it looks on Android and on a phone.

## Left to the builder

The outline's exact look, sizes and timings; where the scanner lives; the
delay before an outline shows; how the swap is animated.
