# Line stage 4: the Coach's cards — implementation plan

> **For agentic workers:** the repo's `CLAUDE.md` decides process: TDD on the one test file you are
> writing, one review pass per PR plus one confirmation, the reviewer roster in `docs/AI_WORKFLOW.md`.
> Steps use checkbox (`- [ ]`) syntax. Open each file again before its task; line numbers here will drift.

**Goal:** Every card the Coach hands you arrives as one row, opens a part at a time, and food is logged with a slide. What
the cards know, save and undo does not change.

**Architecture:** `ExpandCard` (built in stage 2, used only in the kit gallery) gets a memory that outlives its row in the
chat's list, and each card moves onto it, one PR at a time. The hooks that read and save (`useLivingCards`, `useWriteCard`,
the write-card session) stay as they are. The recipe card goes first and is tried on both phones before the rest copy it.

**Tech stack:** Reanimated 4.7, Gesture Handler 3.3, LegendList, `react-native-svg`, all installed. Nothing new, no store
build, no database change. One small server change (PR 7).

**Spec:** `docs/superpowers/specs/2026-12-24-line-redesign-design.md`, section 6.
**Numbers and limits:** `docs/superpowers/specs/2026-12-25-line-parts.md`.

## What the owner will see change

| Card                              | Arrives as                                                                                                                                            | Parts                                                | Under it                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------ |
| Recipe                            | A row: photo, title, minutes, calories, protein                                                                                                       | Servings, Ingredients, Steps, Plan it or shop for it | Try again, Save, Make                            |
| Food you typed                    | A row naming the food, calories, meal and day                                                                                                         | Foods, Meal                                          | Slide to log                                     |
| Food photo                        | The same, with a calorie range and "Estimated from your photo"                                                                                        | Foods, How much, Oil or butter, Meal                 | Slide to log, Just curious                       |
| Groceries, new                    | A row if it can name them all, otherwise open at Items                                                                                                | Items, Which list                                    | Add                                              |
| Pantry changes                    | The same; always open when something is removed                                                                                                       | Changes                                              | Save                                             |
| Plan, new                         | Open at Meals, unless one row can name them all                                                                                                       | Meals, Shopping                                      | Save                                             |
| Goals, allergy, family, reminders | Always open                                                                                                                                           | One part each                                        | Save                                             |
| Grocery list                      | A row: list name, how much is in the cart                                                                                                             | To buy, Got it                                       | Open the full list                               |
| Week plan                         | A row: how many meals, three small pictures                                                                                                           | One for each day that has a meal                     | Open the week, Shop for it                       |
| Today                             | A row: calories left, a ring                                                                                                                          | Eaten, Planned, Protein carbs and fat                | Nothing; "Log it" stays beside each planned meal |
| Progress                          | A row: average a day, seven small bars                                                                                                                | This week, Two weeks                                 | Nothing                                          |
| A recipe the Coach wrote          | A row, as for a recipe                                                                                                                                | Ingredients, Steps                                   | Today's Save, heart and Open recipe              |
| Everything else                   | As today, with the outline in place of the sand fill                                                                                                  | None                                                 | As today                                         |
| Outside the chat                  | The Today page, the recipe chat's card, the cooking panel, and the grey lines while the full week and the full grocery list load get the same outline | None                                                 | As today                                         |

## Global constraints

- **Restyle, don't rebuild.** Data, limits, Undo times, error words and Free/Pro stay as the code has them. A new function
  is listed under "Calls to check", or it isn't in this stage.
- **Save shows only once everything it saves can be seen.** The row's own words count as seen. A card that removes
  something, or changes goals, an allergy, family or reminders, always arrives open. Closing it by hand keeps its buttons.
- At most three buttons under a card, one of them filled. Only logging food slides.
- Outline `border`, radius 16, no shadow, no fill. Row title 16/600, second line 14, picture 60 round; no picture, no gap.
- Motion only through `kitAnimate` and `KIT_SPRINGS`: rows 34 ms apart, a part opens with `settle`, its arrow with `snappy`.
  Haptics only through `useKitHaptics`. Reduce Motion: parts appear at once, numbers just change, haptics off.
- Every slide and swipe has a tap that does the same, with a name a screen reader can say. Targets at least 44 by 44.
- "As of the Coach's reply" shows only once the reply's day has passed. "This may be out of date." and its Try again stay.
- Bars and rings are `control`, never red. Protein, carbs and fat keep their own colours.
- Large text: the picture goes under the words and buttons wrap, by `stackCardRow`.
- Before removing a control, search `e2e/` for its name and test ID. `Save .* recipe`, `Servings` and `Generate`
  (`e2e/manual/recipe-finder.yaml`, `recipe-offer.yaml`) must keep working or move in the same PR.

## Review focus

1. A save card scrolled away and back, or closed by hand, must still show Save, and must not have saved or lost an edit (Task 1, 5).
2. A tall part opening in the newest card must not push its own heading off the top while the chat follows its end (Task 3).
3. "Can't tell if that saved": the handle goes home, the words stay, and a second slide never logs twice (Task 6).
4. A row that can't name everything it saves, at the largest text size or with a long food name (Task 5).
5. A recipe beside another card in one reply, a recipe already saved before the Coach showed it, and one with no steps (Task 4).

## Files

| File in `client/components/`                                                                       | Job                                     | PR  |
| -------------------------------------------------------------------------------------------------- | --------------------------------------- | --- |
| Create `kit/card-memory.ts`                                                                        | What is open and what was seen, by card | 1   |
| Modify `kit/ExpandCard.tsx`, `kit/expand-card-utils.ts`, `kit/Morph.tsx`                           | Memory, focus, picture order            | 1   |
| Modify `coach/CoachCardHost.tsx`, `coach/TimelineList.tsx`, `coach/CoachHomeReply.tsx`             | Focus, staying in view, Try again       | 1   |
| Create `coach/keep-in-view-utils.ts`, `coach/reply-retry-context.ts`                               | How far to scroll; Try again for a card | 1   |
| Rewrite `coach/blocks/RecipeHero.tsx`                                                              | The recipe card                         | 1   |
| Rewrite `coach/blocks/write-cards/SaveCardFrame.tsx`; create `write-cards/save-card-parts.ts`      | The frame; when a row says enough       | 2   |
| Modify `WriteCard.tsx`, `FoodWriteCard.tsx`, `MealEstimateBody.tsx`, `kit/SlideToLog.tsx`          | Logging food                            | 2   |
| Modify the seven other bodies in `coach/blocks/write-cards/`                                       | Their parts                             | 3   |
| Modify `coach/blocks/GroceryListCard.tsx`, `coach/GroceryRows.tsx`, `SwipeableRow.tsx`             | The grocery list and its fling          | 4   |
| Rewrite `coach/blocks/WeekPlan.tsx`; create `kit/PicturePile.tsx`                                  | The week                                | 5   |
| Split `coach/blocks/DayLog.tsx` into `DayLog.tsx` and `DayCard.tsx`                                | The full day; its card                  | 6   |
| Rewrite `coach/blocks/WeekProgress.tsx`; modify `server/routes/week-summary.ts`                    | Progress; two weeks                     | 7   |
| Modify `coach/blocks/coach-card-style.ts`, `kit/Layout.tsx` and the cards with a fill of their own | The outline everywhere                  | 8   |
| Create `coach/OneLine.tsx`                                                                         | The line that becomes the card          | 9   |

---

## PR 1: the recipe, and what every card needs

### Task 1: A card remembers what is open

The chat's list unmounts a row it scrolls past, and `ExpandCard` holds "open" and "seen" in its own state. A save card closed
by hand would come back without its Save. The composed cards solved the same thing (`client/lib/composed-card-picks.ts`).

**Interfaces — produces:**

```ts
// kit/card-memory.ts — in memory only, by card key; cleared at sign-out beside clearAllFormAnswers (auth-session.ts)
export interface CardOpen {
  rowOpen: boolean;
  partId: string | null;
  seen: readonly string[];
  picked: Readonly<Record<string, number>>; // a card's own choices, such as the recipe's servings
}
export function useCardOpen(
  cardKey: string | undefined, // undefined: this mount only
  start: "row" | "headings" | { part: string },
): {
  open: CardOpen;
  touched: boolean; // false until the first press here, so a card that starts open is just there
  press: (action: OpenAction) => void;
  see: (id: string) => void;
  pick: (id: string, value: number) => void;
};
export function clearCardMemory(): void;
```

`ExpandCard` drops `startsOpenAt` and gains `cardKey?`, `start?` (default `"row"`), `rowRef?: Ref<ViewInstance>` and
`aboveActions?: React.ReactNode` (a caption or error above the buttons).

- [ ] **Step 1: Failing test** `kit/__tests__/card-memory.test.tsx`:
  - Open a part, unmount, mount again with the same key: the part is open and still in `seen`.
  - Close the row by hand after seeing "items", unmount, mount: row shut, `seen` still holds "items".
  - `start: { part: "items" }` applies on the first mount only; what the user did wins after that.
  - `pick("servings", 4)`, unmount, mount: `picked.servings` is still 4.
  - Two keys don't share. No key: nothing is kept. `clearCardMemory()` empties it.
- [ ] **Step 2: Failing test** in `kit/__tests__/expand-card.test.tsx`: `start="headings"` shows headings with no part open;
      a part still loading is not "seen"; `rowRef` is the pressable row, not a wrapper;
      with large text the picture comes under the words, as the design says (today it is drawn above them).
- [ ] **Step 3: Implement.** Run `node scripts/check-react-compiler-bailouts.js` after. Move the gallery to the new props.
- [ ] **Step 4: Commit** `feat(kit): a card remembers what is open`.

### Task 2: The card inside the chat

Every card sits in a `Morph`, whose box glides to a new height and clips. `ExpandCard`'s own space already moves each
frame, so the box would trail behind it.

- [ ] **Step 1: Look first.** Put an `ExpandCard` in `CoachCardHost` with a temporary mark, and open and close a tall part on the
      simulator and the emulator. Write down what trails or is cut off.
- [ ] **Step 2: Only if Step 1 shows the box trailing: failing test** in `kit/__tests__/morph.test.tsx`: the box has a layout animation only from a stage change until
      that change has settled, and none at rest.
- [ ] **Step 3: Failing test** in `coach/__tests__/CoachCardHost.test.tsx`: opening a folded older card sends the focus to the
      card's row (an accessible button), and to the old wrapper only for a card with no row.
- [ ] **Step 4: Implement.** The host passes `cardKey` (`messageId-place`, or a save card's `cardId`) and a `rowRef` through
      `BlockRenderer`. Older cards stay one `Receipt` line and open as today, read-only: `start="headings"`, no actions.
      This is the first of the three places in `todos/P2-2026-12-25-coach-cards-lose-talkback-focus-when-opened.md`.
- [ ] **Step 5: Failing test** `coach/blocks/__tests__/living-caption-utils.test.ts`: `sayAsOfReply(saidOn: string, today: string): boolean`
      is false on the reply's own day and true from the next. The host passes `saidOn`, the local day of the message's `createdAt`, because
      the grocery and week cards carry no date. The cards take it up in PRs 4 to 7.
- [ ] **Step 6: Commit** the focus fix and the date rule as two commits: `fix(coach): an opened card takes the screen reader with it`,
      `feat(coach): a card knows when its reply's day has passed`.

**As built in PR 1:** the box showed no trailing, so Step 2 was not needed. Step 5 moved to PR 4, whose cards are the first to use it.

### Task 3: The chat keeps the card in view

Today the list follows its end (`maintainScrollAtEnd`), so a tall part in the newest card would push its own heading away.
"In view" means: the heading that was pressed doesn't move, unless its part ends below the screen; then the chat scrolls up
just enough to show the part, and never so far that the heading leaves the top.

**Interfaces — produces:**

```ts
// coach/keep-in-view-utils.ts — all in the list's own coordinates
export function scrollToShow(a: {
  headingTop: number;
  partBottom: number;
  viewTop: number;
  viewHeight: number;
}): number; // points to scroll, 0 when nothing is needed

// TimelineList handle, added:
keepInView: (heading: ViewInstance, partHeight: number) => void;
```

- [ ] **Step 1: Failing test:** a part that fits gives 0; one 80 below the screen gives 80; one taller than the screen puts the
      heading at the top and no further; a heading already above the top gives a negative number that brings it back.
- [ ] **Step 2: Failing test** in `CoachHomeScreen`'s tests: pressing a card's row or heading makes the list `stay`, and it is a press
      that does it, not a card being open: what is open is remembered for good. It lets go when any new exchange starts (typed,
      spoken, a suggestion, a card's question, a voice call, a nudge) and when the user scrolls the
      chat to its end themselves. Being at the end already doesn't let go: that is where the newest card is pressed. A card left open never stops
      the next answer from being followed.
- [ ] **Step 3: Implement** over today's `stay` (it does the same for an older reply's menu). `ExpandCard`'s `onOpenChange` hands over the
      heading and the part's height once it is known.
- [ ] **Step 4: Commit** `feat(coach): the chat holds still while a card opens`.

**As built in PR 1:** following from the JS thread made the heading shoot up and drift back, so `useKeepInView` measures the heading and the
part's space in every frame on the UI thread. `keepInView(pressed, space)` takes the two views, not a height, and `scrollToShow` has
`topClear`: the heading stops under the day's pill, and the next heading shows under the part. One frame of lag is left. Guessing the next
frame made it worse.

### Task 4: The recipe card

**Files:** `coach/blocks/RecipeHero.tsx`, `recipe-hero-utils.ts`, `coach/reply-retry-context.ts`, their tests.

**Interfaces — produces:**

```ts
// coach/reply-retry-context.ts — filled by CoachHomeReply, the one place that knows `kept`
export const ReplyRetryContext: React.Context<(() => void) | undefined>;
```

Its value is `live && !kept && onRetry`, the rule the three-dot menu already uses, and `undefined` unless the recipe is the reply's only card: a card's button must not take another card away. Suggested
answers (`quick_replies`) and the "checked" line (`checked_trail`) don't count as cards.

- [ ] **Step 1: Failing test** `coach/blocks/__tests__/RecipeHero.test.tsx`:
  - It arrives as a row: `heroMeta`'s words, its photo 60 round, no photo and no gap without one.
  - Headings: Servings (count: the chosen number), Ingredients (how many), Steps (how many), "Plan it or shop for it".
  - No stated yield: no Servings part. No ingredients, or no steps: no such part. Neither: today's sentence, "No ingredients or
    steps were saved with this one."
  - Choosing 4 servings changes the ingredients, the amounts in the grocery question, and `servings` sent to `CookMode`; it is
    still 4 after the row leaves the list and comes back.
  - "Add to plan" and "Add to groceries" are rows in the last part. They send today's words once (the grocery question already names the
    servings and the scaled amounts), wait while a reply is on its way, say
    "Asked the Coach", and are offered again when the message didn't go. "Open the recipe page" is the third row.
  - The recipe didn't load: "This didn't load. Try again" in its parts, and "Open the recipe page" still works.
  - **Make** opens cook mode, reports `cook`, and isn't there until the recipe is known to have steps.
  - **Save** uses `useToggleFavouriteRecipe` with `community`; it says "Saved" after, and again takes it back. It is hidden for
    `my_recipe` and when `recipeId <= 0`. Saving calls `keepReply(messageId)`, so Try again goes from the menu and the card alike. A
    recipe that was already saved does not.
  - **Try again** shows only when the context has a value.
  - Read-only (an older reply): the parts open, and nothing is under the card or in its last part except "Open the recipe page".
- [ ] **Step 2: Failing test** in `coach/__tests__/CoachHomeReply.test.tsx`: the context holds `onRetry` on the newest reply whose only card is a
      recipe, with or without suggested answers; it is empty with two recipes, with a recipe and a save card, on an older reply, once something was kept, and where the menu has no Try again.
- [ ] **Step 3: Implement.** The recipe is read when a live card arrives, not when it opens, so the counts and Make are there at once.
      Same query key as the recipe page. Drop the "Show recipe" toggle and the wide photo.
- [ ] **Step 4: Look** on the simulator and the emulator: a long recipe, no photo, the largest text, light and dark, Reduce Motion,
      TalkBack, a failed read.
- [ ] **Step 5:** Commit, review, open PR 1.

### Stop: both phones

- [ ] Ask the owner for an app update with PR 1. It is theirs to run.
- [ ] On the iPhone and the Samsung: the feel of opening, the heading staying put, a recipe opened far up the chat, VoiceOver and
      TalkBack once each.
- [ ] **Nothing below starts until the owner says the card feels right.** What they change here changes `ExpandCard`, and this
      plan with it.

---

## PR 2: logging food

### Task 5: The save frame on the new card

**Interfaces — produces:**

```ts
// write-cards/save-card-parts.ts
/** Everything the card would save, in words, with today's edits. */
export function saveCardRow(
  block: WriteCardBlock,
  edits: WriteCardEdits,
): { title: string; detail: string };
/** At most 44 characters in the title, nothing removed, and not one of the four kinds that always open. */
export function rowSaysItAll(
  block: WriteCardBlock,
  edits: WriteCardEdits,
): boolean;
/** Where it starts, and what has to be seen before Save. */
export function saveCardStart(block: WriteCardBlock): {
  start: "row" | { part: string };
  needsSeen: string[];
};
```

`SaveCardFrame` takes `cardKey`, `row`, `parts: ExpandCardPart[]`, `start`, `needsSeen` and `save: "button" | "slide"` in place of
`title` and `children`. Its four views, words, focus moves and `CardLine` stay.

- [ ] **Step 1: Failing test** `save-card-parts.test.ts`: "2 large eggs, 1 toast" with "340 cal · Breakfast · Today" says it all; five
      foods, or one name of 60 letters, doesn't, and starts at Foods with `needsSeen: ["foods"]`; a pantry row with `remove`, or a `use`
      with `all`, always starts open; goals, allergy, family and reminders always start open; a plan row with
      `alreadyPlanned` starts open at Meals, so "Already planned: …" is seen before Save (saving adds beside that meal, it removes nothing); the start is worked out from
      the card as it came, so an edit never moves it.
- [ ] **Step 2: Failing test** `SaveCardFrame.test.tsx`: no Save until the needed part was seen; Save stays after the card is closed by hand, and
      after the row leaves the list and comes back, with a changed count, meal and day still as the user left them; "Not saved yet" sits above Save; failure words are today's; a save folds
      the card, then the green shows on the **line** for 1 second with `savedWords` before the receipt; saved, undone and closed cards are unchanged; the
      focus goes to the line, and to the card's row after "Add again" or "Ask again" (the last place in the TalkBack todo).
- [ ] **Step 3: Implement.** On these cards neither the row's title nor its second line is ever cut off, at any text size: the second line
      holds the meal, the day and "adds the shopping too". Commit.

### Task 6: Slide to log

**Interfaces:** `SlideToLog` gains `disabled?: boolean`.

```ts
// write-cards/save-card-parts.ts
export function slideState(s: {
  view: SaveCardView;
  saving: boolean;
  holding: boolean;
}): SlideToLogState;
```

- [ ] **Step 1: Failing test** for the handle:

| What happened                          | The handle                             | The card                                                                                            |
| -------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Slid                                   | Stays at the end while saving          | Locked                                                                                              |
| Saved                                  | Tick, held 600 ms; sliding back undoes | Then folds to its line                                                                              |
| Failed: offline, refused, server error | Slides home                            | Today's words above it                                                                              |
| "Can't tell if that saved"             | Slides home                            | Today's words. A second slide sends the same card, and today's rule keeps it from being added twice |
| Every food taken out                   | Off                                    | "Nothing selected"                                                                                  |
| Logged by the Coach at once            | Never drawn                            | Arrives as its line, with Undo, no green                                                            |
| "Just curious"                         | Gone                                   | Folds as today, with "Log it after all"                                                             |

- [ ] **Step 2: Failing test** for the food you typed (`FoodWriteCard`): parts Foods and Meal (meal and day chips). One food: a
      `StringSlider` in whole units, from 1 to twice its count, at least 6 and at most 20 (the server's own limit). It sits in Foods,
      and stops at 1: leaving out the only food is the same as not logging. Several: a − and + each, as today. The
      calories in the row roll. TalkBack still hears the "Day" and "Meal" group names.
- [ ] **Step 3: Failing test** for the photo (`MealEstimateBody`): parts Foods ("Tap anything that isn't there"), How much
      (`StringSlider`, half to double in quarters, spoken "One and a half servings"), "Oil or butter", and Meal. The row says "About
      400 to 560 cal", and "Estimated from your photo" is always in sight. The edits sent are the same fields, plus `mealType` and `day`,
      which the server already takes for every food card.
- [ ] **Step 4: Implement, look, commit, review, open PR 2.** On both: a slide inside a scrolling chat, the slide against
      Android's back swipe, two taps, a screen reader's one press, and a food logged with no signal.

## PR 3: the other save cards

### Task 7: Seven kinds

- [ ] **Step 1: Failing test** for each kind's parts and row:

| Kind      | Parts and needs                                                           | Row                                                      |
| --------- | ------------------------------------------------------------------------- | -------------------------------------------------------- |
| Groceries | Items (needed unless the row says it all), Which list                     | The names; "To Weekly shop"                              |
| Plan      | Meals (needed unless the row says it all), Shopping when the card has one | The meals; the days, and "adds the shopping too" when on |
| Pantry    | Changes                                                                   | "Add eggs, use milk"                                     |
| Goals     | Daily goals, open                                                         | Today's title; each new number                           |
| Allergy   | How severe is it?, open                                                   | Today's title; the choice, or "Choose how severe"        |
| Family    | How severe is it?, open; with no allergies, no part and the row alone     | Today's title; each allergy                              |
| Reminders | Which ones, open                                                          | Today's title; each change                               |

Save stays off until a severity is chosen, and the edits sent are the ones sent today. The consent questions for
allergies and family are untouched. Swapping a meal in a plan card (`alternatives`) and Remove stay on each meal's row.

- [ ] **Step 2: Implement, look, commit, review** (with `security-auditor` for the allergy and family cards)**, open PR 3.**

## PR 4: groceries

### Task 8: The list card

- [ ] **Step 1: Failing test** `GroceryListCard.test.tsx`: row "Weekly shop", "3 of 12 in the cart"; To buy holds today's first items
      and "and 6 more"; Got it holds what is in the cart, and a tick there puts it back. Ticking in To buy keeps the row where it
      is until today's 1.5 seconds have passed, and the count changes at once. Deleted, empty, everything in the cart, out of date and failed keep their words.
      Amounts stay on each row: − and + and the amount picker, as today.
      "Open the full list" stays under the card. A saved copy that isn't live can be read but not ticked.
- [ ] **Step 2: Failing test** `SwipeableRow`, which stands in for the design's `SwipeList`, so there is one swiping row in the app: with the new `pops` option, the label grows with the drag, and past 100 it pops with
      `detent` once each way, and letting go there ticks. That moves these rows' limit from today's 80 to 100, so the pop and the tick agree. Without it, the eight other places that use this row (seven screens and the
      meal slots) behave as before.
- [ ] **Step 3: Implement.** The Coach's rows (`GroceryRows`, so the full list too) pass `pops`. Swipe right already ticks and swipe
      left already removes with Undo; both stay (Call 5). Commit, review, open PR 4.

## PR 5: the week

### Task 9: The week card

- [ ] **Step 1: Failing test** `WeekPlan.test.tsx`: row "Coming up", "9 meals over 5 days", up to three round pictures
      (`PicturePile`); a heading for each day with a meal ("Today", "Tomorrow", "Wednesday") with its count; a day's meals keep
      the picture, name, detail and who it is for, and an eaten one says so. "Open the week" and "Shop for it"/"Open the list", with the
      "Grocery list made" line and its Undo, are as today. No meals: "No meals coming up." and no parts.
- [ ] **Step 2: Implement.** `weekCardMeals` gives way to `weekCardDays(meals, today)`. The large picture goes. Moving a meal stays in the full week. Commit, review,
      open PR 5.

## PR 6: today

### Task 10: The day card

`DayLog` is also the whole of the Today page (`CoachDaySheet`). That page keeps today's full layout. PR 8 gives it the outline with every other card.

- [ ] **Step 1: Failing test** `DayCard.test.tsx`: row "1,170 left" with "830 of 2,000 cal" and a `Ring`; "120 over" when over, never red; "830 cal"
      with no goal. Parts Eaten, Planned, "Protein, carbs and fat". "Log it" and Undo stay on their meals, only on today's card,
      and the numbers roll. `CoachDaySheet`'s own tests pass unchanged.
- [ ] **Step 2: Implement.** The shared work (reads, log, undo, failure words) moves to a hook both use. The Today page looks as it does now. Commit, review, open PR 6.

## PR 7: progress

### Task 11: Two weeks from the server

- [ ] **Step 1: Failing test** `server/routes/__tests__/week-summary.test.ts`: without `days`, the answer is exactly today's.
      `?days=14` answers `{ endDate, calories: number[14], protein: number[14] }`, oldest first. Any other `days` is 400
      `VALIDATION_ERROR`. Someone else's days never appear.
- [ ] **Step 2: Implement** `readDays(userId, endDate, tz, count)` beside `readWeekCalories`: one day at a time over one connection, as now, under
      the same rate limit. Run `/verify`.

### Task 12: The progress card

**Interfaces — produces:**

```ts
// week-progress-utils.ts
/** Leaves out `today` and days with nothing logged. Null when none are left. */
export function averageOf(
  values: number[],
  dates: string[],
  today: string,
): { average: number; days: number } | null;
```

- [ ] **Step 1: Failing test:** seven days with today and one empty day average over five; only today logged gives `null`, and the row says
      "Nothing logged before today". Row: "1,850 cal a day", "Average of 5 days", seven small bars. This week: a bar a day with its number,
      a dash for an empty day, the goal as a dashed line. Two weeks: calories and protein, read only when that part is opened, with loading and failed states. No bar is ever
      `error`. One spoken sentence for the chart, as today.
- [ ] **Step 2: Implement, commit, review** (with `server-reviewer`)**, open PR 7.**

## PR 8: everything else

### Task 13: The outline everywhere

- [ ] **Step 1: Failing test** `coach-card-style.test.ts`: `coachCardSurface` is an outline in `border`, radius 16, with no fill. The cards that set
      their own fill (`SuggestionList`, `InlineChart`, `MoreCharts`, `LayoutPanel`, `LabelCompare`, `WeeklyReportCard`, `CommitmentCard`, `MealPlanCard`, `DayProgress`, `SkeletonCard`) use
      it. `Section`'s card tone does too, which changes the composed cards.
- [ ] **Step 2:** Check text and button contrast on `backgroundRoot` in light and dark, in orange, lemon and all black. The `onSecondary`
      options stay where other screens use them.
- [ ] **Step 3: Look** at each card once, with the recipe search cards, and on the three places outside the chat that share the surface: the Today page (`DayLog`), the recipe chat
      page and the cooking panel. The recipe import's review card (`RecipeExtractionReviewCard`) draws its own and doesn't change. `Section`'s card tone is used only by the composed cards and the gallery.

### Task 14: A recipe the Coach wrote

- [ ] **Step 1: Failing test** `CoachGeneratedRecipe.test.tsx`: the same row; parts Ingredients and Steps. Today's allergen
      warning, with its words unchanged, stands under the row where it can always be seen, never behind a heading. It is not spoken on
      its own when the card appears, as today (the Coach's copy is `quiet`); a screen reader meets it right after the row. Save, heart and "Open recipe" work on old replies too, as today. Opening a folded one sends the focus to
      its row: the TalkBack todo's second place.
- [ ] **Step 2: Implement.** The recipe chat keeps its own `RecipeCard`. Only the Coach's copy changes.

### Task 15: What nothing uses any more

- [ ] Delete, if approved below. Check each with `LSP` find-references first, and stop if one has a caller. A helper that this leaves with no caller
      is named in the PR, not deleted.
- [ ] Archive the TalkBack todo once a person has checked its four points on the phones. Commit, review, open PR 8.

## PR 9: the line that becomes the card

### Task 16: `OneLine`

The line under your question already draws what the Coach is doing. When the answer is a card, the line should become its outline.

- [ ] **Step 1: Try it.** The reply's words come between the line and the card, and a card is only drawn once the reply is saved, so the
      two may never be on screen together. Build it behind the temporary mark and record it on the simulator, from question to log.
- [ ] **Step 2: Show the owner the recording.** If it needs the answer held back to look right, drop it: nothing may make an answer later.
- [ ] **Step 3:** Only after a yes: failing tests for one line on screen, words stepping aside, a second message while it travels, and
      Reduce Motion (each step simply appears). Then implement, review, open PR 9.

### Task 17: Both phones

- [ ] Ask the owner for an app update after PR 8 or 9. Then every card once on each phone: light and dark, orange and lemon, largest text, VoiceOver and
      TalkBack, no signal. Fix what they find before stage 5.

---

## Not in this plan

Cooking timer and pantry cards (stage 5). Who is eating tonight, and swapping a dish by its picture (their own designs first). `GrowCard`, `WinLine`
and `OfflineSag` (stage 6). "Try another" and "Shuffle" from the mockup: they need the Coach to send several dishes at once.

## Calls to check

1. **Save on a recipe card is new.** It adds the recipe to your favourites, as the heart on the recipe page does.
2. **Try again on the card** is the same one as in the three dots, with the same rules. It is left out when the reply has another card too, because it would take that away as well. The three dots still have it.
3. **A fourth part on the recipe card,** "Plan it or shop for it", holds the two questions to the Coach and the way to the recipe page.
4. **A food photo gets a Meal choice.** Today you can't change the meal or the day on a photo's card.
5. **Swipe left still removes a grocery item, with Undo.** The design says swipe left isn't used; the app has it today, and nothing
   that works should go. Say so if you want it gone. A swipe also has to go a little further before it counts, 100 instead of 80, in the
   card and in the Coach's full list.
6. **The week card loses its large picture.** Three small round ones take its place.
7. **The Today page from the top of the chat keeps its full layout.** Only the card in the chat becomes a row. The page does lose its sand
   fill for the outline, as do the recipe chat page and the cooking panel.
8. **"Two weeks" needs a small server change.** Your phones keep working before and after it.
9. **Older cards stay one line,** and open read-only, as now.
10. **The line that becomes the card comes last, and only if it looks right without slowing an answer.**

11. **Two things in the design aren't in the app, so they aren't here.** "Not quite" under a food photo doesn't exist: taking out a
    food is the first part instead. A recipe the Coach wrote carries an allergen warning but no full list, so its card has no
    "What it lists" part, which would have to make a promise.
12. **Undo by sliding back is short.** It works for the moment the tick shows, a little over half a second. After that the card is one line
    with today's Undo and today's time limit.
13. **A new recipe card reads its recipe when it arrives,** not when you open it, so it opens at once. That is one small request for each recipe
    card in the newest reply, inside the limit the recipe page already has (30 a minute, shared with other recipe actions).
14. **At the first stop, only the recipe card is new.** The other cards still have the sand fill in that update.

## What this deletes

Approving this plan approves deleting these, with their tests. Only the old Coach used them, and it is gone, except the last one:

- `coach/blocks/RecipeCard.tsx`, the old Coach's recipe card. (`recipe-chat/RecipeCard.tsx` is another file and stays.)
- The `WriteCardShell` component, the old save frame. Its `rowDivider` moves to `coach-card-style.ts`.
- In `blocks/index.tsx`: `heroCards` and `presentation`, and what they drew for the old Coach: a saved day as `DayProgress`, and the old recipe
  card. `DayProgress` itself stays, for its own block.
- In `WriteCard`: `home`, and the old spoken "saved" and "undone" lines that only ran without it. In `AllergyWriteCard` and `FamilyWriteCard`: `titled`
  and the heading drawn without it.
- In `PlanWriteCard`: `home`, and the old meal row drawn without it. `PlanMealRow` stays.
- `PortionRuler`, its entry in the kit gallery, and the two functions and one type only it uses (`rulerTicks`, `valueFromRulerDrag`, `RulerTick`).
  The photo card still draws it (`write-cards/MealEstimateBody.tsx`). It goes in PR 2, after Task 6 has moved that portion to `StringSlider`.

Nothing else is deleted.
