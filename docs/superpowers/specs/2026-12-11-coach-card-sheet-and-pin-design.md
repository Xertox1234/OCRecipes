# Coach roadmap M1: open a card full height, and pin one card

Date: 2026-12-11. Status: **approved scope** — the owner asked to build the
"Grow" items on 2026-12-09 and chose one pin at a time (`docs/OWNER_RULINGS.md`,
"Coach cards as mini apps"). Roadmap: `docs/COACH_ROADMAP.md` → Grow → M1.

## Intent

A Coach card today lives where its reply is in the scroll. A week plan is
squeezed into a bubble-width card, and "how am I doing today" is gone from
view as soon as the conversation moves on. M1 gives cards two new places to be:

- **Open**: a card with more to show opens in a sheet over the chat, at full
  width and with room to scroll.
- **Pin**: a living card (its numbers re-read, roadmap T3) can be pinned in a
  slim strip above the message box. One pin at a time; a new pin replaces the
  old one. It stays while the conversation goes on, and keeps updating as the
  user logs.

This is also the host M2 (card actions that skip the model) will build on:
ticking a list or swapping a plan day wants room the bubble does not have.

## What happens today

- `CoachMessageRow` maps a saved message's blocks to `BlockRenderer`
  (`client/components/coach/blocks/index.tsx`), one `switch` on `block.type`.
- `DayProgress` and `WeekProgress` read the day summary / week calories and
  the goals through react-query, under the keys every log refreshes, and fall
  back to the reply's snapshot.
- `MealPlanCard` starts collapsed and expands in place.
- No Coach component opens a bottom sheet. The app already has the pattern:
  `@gorhom/bottom-sheet` with `useSheetHostProps`, `useSheetBackHandler`,
  `SheetHeader` and `accessibilityViewIsModal` on the inner view
  (`client/components/home/DismissReasonSheet.tsx`). The Coach tab is a
  normal stack screen (`ChatStackNavigator`), so the root
  `BottomSheetModalProvider` in `App.tsx` covers it.
- `CoachChatBase` has an `inlineBanner` slot drawn just above the input bar.

## Design

### Which cards

| Card             | Open | Pin | Why                                                                                                                        |
| ---------------- | ---- | --- | -------------------------------------------------------------------------------------------------------------------------- |
| `day_progress`   | yes  | yes | Living; the strip shows calories and protein                                                                               |
| `week_progress`  | yes  | yes | Living; the strip shows the week's average line                                                                            |
| `meal_plan_card` | yes  | no  | A week does not fit a bubble; opens with every day shown                                                                   |
| `layout_panel`   | yes  | no  | Numbers are "as of the Coach's reply", not living                                                                          |
| `weekly_report`  | yes  | no  | Snapshot                                                                                                                   |
| `label_compare`  | yes  | no  | Snapshot                                                                                                                   |
| everything else  | no   | no  | Write cards, forms, quick replies and the recipe finder keep their own state with the chat; drawing them twice is M2's job |

Pinning is only for living cards: a pinned snapshot would show stale numbers
with nothing saying so.

The decision is made in the app from `block.type` (`card-surface-utils.ts`).
No server change, no change to `CARD_KINDS`, nothing sent to the model.

### Controls

Under each eligible card in a **saved** message (it has a message id), a small
row of text buttons: **Open** and, for living cards, **Pin** (**Pinned** when
it is the current pin; tapping it again unpins). Not shown on the streaming
reply, on a held reply, or on the free tier's Coach (no cards there).

The controls are drawn by `CoachMessageRow` around `BlockRenderer`, so no card
component changes, except `MealPlanCard`, which takes an `initiallyExpanded`
prop for the sheet.

### The sheet

`CoachCardSheet`: one `BottomSheetModal` owned by the chat, opened with a
block. Snap points 60% and 92%, starting at 60%; a `BottomSheetScrollView`
holds the card drawn by `BlockRenderer` with the same `onAction` as the chat
(so "Add to Meal Plan" works from the sheet; the sheet closes first). Header:
the card's name and Done. Opening puts the keyboard away. The chat keeps the
last card it opened rather than clearing it on dismiss: the modal unmounts its
content itself, and a clear that lands after a second open made during the
close animation would leave that sheet empty. Backdrop closes it; the Android back button closes
it (`useSheetBackHandler`). The sheet is modal: the message box is behind the
backdrop. Talking to the Coach with a sheet open is left for later (the
keyboard and a sheet together is the risky case other chat apps hit).

### The pin strip

`PinnedCardStrip`, passed into `CoachChatBase`'s `inlineBanner` slot (above
the input bar, never under the tab bar). One line:

- Day card: `Today · 1,340 / 2,000 cal · Protein 92 / 140 g`
- Week card: `Last 7 days · Average 1,850 cal over 5 days logged …`

with the card's live/snapshot state as for the card ("As of the Coach's
reply" when the reads failed). Tapping the line opens the full card in the
sheet; an X button unpins. The line wraps to two lines at most, so large
text still shows the numbers. Both read the same hooks as the full cards
(extracted to `useDayProgress` / `useWeekProgress` so the strip and the card
cannot disagree).

The pin is held by the chat in memory (`pinReducer`), cleared when the
conversation changes. The row callbacks stay the same across pins (the
reducer decides pin or unpin) and each row is told only its own pinned
card's place, so a pin redraws only the rows it touches. It does not survive leaving the Coach tab's screen being
unmounted or the app restarting; keeping a pin across launches is left for
later, once M7 shows whether pins are used.

### Accessibility

- Buttons: "Open {card name}", "Pin {card name} above the message box",
  "Unpin {card name}". The label carries the state; no `accessibilityState`
  as well, which would be read as "Unpin …, selected" (review 2026-12-11).
- Pinning or unpinning is announced.
- The strip is one stop with the card's spoken summary, plus the X button.
- The sheet's inner view carries `accessibilityViewIsModal`; reduced motion
  makes the sheet animate with duration 0, as `DismissReasonSheet` does.

## Non-goals

- Any server or prompt change. The Coach does not hear that a card was opened
  or pinned (taps that change no data; C2 reports data-changing taps).
- Write cards, forms and finder cards in the sheet (M2).
- More than one pin (owner, 2026-12-09).
- Talking while the sheet is open; a pin that survives an app restart.

## Tests

- `card-surface-utils.test.ts`: eligibility per block type; card names;
  `pinReducer` (pin replaces, unpin, unpin of a different card is ignored,
  conversation change clears); strip text for day and week.
- Render tests (jsdom, `renderComponent`): the controls show only for
  eligible cards with a message id; Pin/Pinned/Unpin labels; the strip shows
  the line and unpins; `MealPlanCard` with `initiallyExpanded` shows its days.

## Checks owed after merge

Seen on the iOS simulator and a phone, light and dark, large text, reduced
motion, VoiceOver and TalkBack; the pin strip with the keyboard open. Needs an
OTA (owner publishes).
