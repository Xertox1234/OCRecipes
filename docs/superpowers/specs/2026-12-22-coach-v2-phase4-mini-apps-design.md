# Coach v2, Phase 4: the rest of the mini apps

Status: approved by the owner 2026-12-22 (mockups and spec). In build.
Mockups: https://claude.ai/artifact/DK98DpLkMACpV9SrYmzHp7. Plan: "How we build the new Coach chat",
Phase 4 (https://claude.ai/artifact/BhgNVLTriAC2xyTcwSqFXQ). Builds on Phases 2 and 3
(`2026-12-16-coach-v2-phase2-home-design.md`, `2026-12-16-coach-v2-phase3-showoff-design.md`).

**Goal and gate:** the owner can plan, shop, cook and log on his phone without leaving the chat.

## Rules for every part

- **Taps in the five mini apps are free.** Ticking, changing an amount, moving a meal, saving and
  undoing call the app's own server routes, never the Coach. The exception is "Ask again" on an
  expired card. Outside the mini apps, some taps still send a Coach message, as today: quick
  replies, sending a form, the recipe search buttons (section 6), and "Add to plan" and "Add to
  groceries" on a recipe card (with Coach Pro they come back as a save card).
- **The server fills every number.** The model asks for a card by name and never writes its figures,
  meals or items. A card the model writes itself is dropped, as `day_progress` is today.
- **Cards stay current.** They store what to look up, not the answer, and re-read it on screen. A log
  or a tick anywhere in the app shows here too. Until the first read, the card shows the reply's
  numbers, marked "As of".
- **A capability flag for each new card kind.** Only the new home sends the new flags, so the old
  Coach's replies don't change. The server refuses a request that lists a kind it doesn't know, so
  each server part must be live before an app update that uses it.
- **The old Coach's screens don't change.** Shared code may, if the old Coach still works the same.
- **Today's look:** `theme.ts` and the kit, with the kit's named springs.
- **Every part ships with** VoiceOver and TalkBack labels, light and dark, a Reduce Motion path, 44 pt
  targets, large text, and loading, empty, offline and failed states.
- **Free gets everything that makes no AI call** (owner ruling 2026-12-22). See "Free and Pro" below.

## Free and Pro

Owner ruling, 2026-12-22: "Free can see and use anything that does not use or make AI calls."

- **Free:** the Today line and day log, "Log it", the week and moving meals, the grocery list, the
  pantry button, and cook mode with its timers and hands-free words.
- **Needs AI, so today's limits stay:** Coach messages, the cards that come in Coach replies, recipe
  search in the chat, and "Ask again".
- **Free replies are text only.** The server puts no cards in a Free reply, save cards included, and
  this phase keeps that. A lapsed subscriber's old save cards stay read-only (owner ruling
  2026-11-30), though saving one makes no AI call: the newer ruling is general and didn't name them.
- **Opening without the Coach:** cards arrive in Coach replies, so Free needs another way in. Today,
  Plan and Grocery in the side menu open the full-height views in the chat, for everyone. "Start
  cooking" on a recipe opened from the menu starts cook mode in the chat.
- **Two locks come off:** `mealConfirmation` ("Log it") and `pantryTracking` are Pro only today but
  make no AI call. Before the pantry opens, each place that checks `pantryTracking` is read, so that
  no AI feature opens with it. The server check changes too, not only the app.
- **Not changed here:** Free's three Coach messages a day, and other Pro features outside this phase
  that make no AI call.

## 1. Day log and the docked line

| Topic         | Decision                                                                                                                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card          | New kind `day_log`: calories against the goal, three macros, the day's logged meals, and meals planned for that day but not eaten. The new home shows it instead of `day_progress`; saved `day_progress` cards still draw.                                                         |
| Server        | Two new routes for the signed-in user. One reads a day's logged meals by name: today the app can read a day's totals but not its meals. The other undoes "Log it": no route removes a confirmed meal's log today. After an undo the meal is planned again and can be logged again. |
| Planned meals | Marked "planned" and never counted in the totals. "Log it" uses the existing confirm route; Undo uses the new one. A meal planned for a family member has no "Log it", because it isn't the user's intake.                                                                         |
| Goals         | No goal for a macro: show the amount alone. Over a goal: same colours, no warning.                                                                                                                                                                                                 |
| Docked line   | "Today", a bar and "1,155 / 2,100 cal" above the message box. Tap opens the day log full height. Hidden while the day log is on screen or the keyboard is up. It uses no AI, so everyone gets it.                                                                                  |
| One at a time | One docked line only. A recipe being cooked takes it, and Today comes back when cooking ends (the "one pin at a time" ruling).                                                                                                                                                     |
| Reduce Motion | The line fades instead of sliding.                                                                                                                                                                                                                                                 |

## 2. Week plan

| Topic            | Decision                                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Card             | New kind `week_plan`: tonight's meal as the large picture, the next three as small ones. "Open the week" shows all seven days full height: today and the next six, the same days as the card (owner ruling 2026-12-22; the mockup drew Monday to Sunday).                                        |
| Move a meal      | Full-height view only, so dragging never fights the chat's scroll. Hold to lift, drag to a day, let go to save, with Undo. Dinner stays dinner; if that day already has one, the moved meal is added after it.                                                                                   |
| Without dragging | Tap a meal, pick a day, "Move to Friday". This is the path for VoiceOver, TalkBack and Reduce Motion.                                                                                                                                                                                            |
| Server           | New `PATCH /api/meal-plan/items/:id/date`, for the user's own items only. No route changes a planned meal's day today: `items/:id` changes who it is for, and `reorder` only the order. No database change.                                                                                      |
| Eaten meals      | Can't move, because the log belongs to that day. The server refuses with 409, under a row lock, so a move and a "Log it" at the same moment can't both win.                                                                                                                                      |
| If a move fails  | The meal goes back and a line says it didn't move.                                                                                                                                                                                                                                               |
| Empty day        | "Add a meal" closes the week and opens the Coach's own Browse Recipes screen for that day's dinner. One tap adds a recipe; a community recipe is first copied into your own. The week then opens again at that day.                                                                              |
| "Shop for it"    | Makes a grocery list from the week with the existing route, then shows it as a receipt with Open and Undo (Undo deletes that new list, so it goes once the list has been opened, and it keeps a list that has changed since). Meals with no ingredients saved make no list, and the app says so. |
| Family           | Meals for the household or one person keep their label.                                                                                                                                                                                                                                          |

## 3. Grocery list

| Topic           | Decision                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card            | New kind `grocery_list`: the first unticked items. "Open the full list" shows everything by aisle, full height.                                                                                                                                                                                                                           |
| Tick            | Swipe right ("Got it") or tap the circle. It shows at once and goes back if the save fails.                                                                                                                                                                                                                                               |
| Remove          | Swipe left, with Undo, as today.                                                                                                                                                                                                                                                                                                          |
| Pantry          | One button at the bottom, "Put 4 items in the pantry", for ticked items not there yet. For everyone. It needs a new route that adds them in one go: today's adds one item per call and allows 30 calls a minute. If some can't be added, it says how many went in. Today's Grocery screen keeps its own swipes, where right means Pantry. |
| Amounts         | − and + on each row, with today's rules for units and remembered amounts. Tap the amount to type one.                                                                                                                                                                                                                                     |
| Allergy flags   | None, as on today's list: its route returns them, but no screen draws them.                                                                                                                                                                                                                                                               |
| Deleted list    | The card says "This list was deleted" and has no buttons.                                                                                                                                                                                                                                                                                 |
| Without swiping | With a screen reader or Reduce Motion the swipes become buttons, as `SwipeableRow` does today.                                                                                                                                                                                                                                            |

## 4. Save cards

Every save card: food, plan, grocery, pantry, goals, allergy, reminders and family.

| Topic               | Decision                                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Look                | Redrawn on the kit in the new home. What a card can edit stays the same.                                                                                                                                                               |
| Save                | The card flashes green with a tick, then folds to one line with Undo.                                                                                                                                                                  |
| Undo                | The time limits stay: 60 seconds, or 5 minutes for food logged at once. After that the line stays and the button goes.                                                                                                                 |
| After Undo          | The line offers "Add again", which reopens the card with the user's edits, unless a newer save card has replaced it or the day has ended.                                                                                              |
| Save fails          | The card stays, says nothing changed, and offers "Try again".                                                                                                                                                                          |
| Expires after a day | A card not saved by the end of the day it was made, in the user's time zone, shows "Closed · nothing was saved", and the save route refuses it. Food cards do this already; it is new for the others and applies to the old Coach too. |
| "Ask again"         | On an expired card, with Coach Pro only. Sends the request again, so it is a paid Coach message. Without Coach Pro the button is hidden: the reply could not bring a card back.                                                        |
| Older apps          | They already draw an expired card, so this needs no flag.                                                                                                                                                                              |
| Reduce Motion       | The green fades in and out; nothing folds or grows.                                                                                                                                                                                    |

## 5. Cook mode in the chat

| Topic            | Decision                                                                                                                                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start            | "Start cooking" in the new home opens the recipe in the chat, with no AI call. The full-screen cook mode stays for the rest of the app.                                                                                                                                                                                           |
| Step             | One step at a time in large text, the ingredients it names, and Back, Repeat and Next. The screen stays awake.                                                                                                                                                                                                                    |
| Timers           | Tap to start, pause or carry on. Several can run at once. Pause is new.                                                                                                                                                                                                                                                           |
| Asking the Coach | Sending a message docks the recipe with its step and timer. Tap to go back. The recipe and step go to the Coach with the question, so "what can I use instead?" works (owner ruling 2026-12-23). The mockup's "Cooking bean chili" line in the chat is dropped: the docked recipe says the same.                                  |
| Closing the app  | The recipe, step and timers are kept on the phone, so coming back carries on. As today, a timer can't ring while the app is in the background; that belongs with the Lock Screen work (Phase 6).                                                                                                                                  |
| Voice            | Tap the mic once and it listens for "next", "back" and "repeat" until it is tapped again or cooking ends. Only those words do anything: nothing else heard is sent to the Coach or saved. Hold the mic to ask a question, as usual.                                                                                               |
| Reading aloud    | "Repeat" reads the step. Listening pauses while the phone speaks, so it doesn't hear itself.                                                                                                                                                                                                                                      |
| Privacy          | Hands-free runs only where the phone recognises speech by itself. Otherwise the kitchen's sound would keep going to Apple's or Google's speech service. On other phones, hold the mic and say the word.                                                                                                                           |
| One microphone   | Hands-free and hold-to-talk share the phone's one recogniser. Starting one stops the other, and a test checks that hands-free words never reach the send step.                                                                                                                                                                    |
| Risk             | The old Coach's hands-free loop (`useHandsFree`) already reopens the mic between turns, but it stops at the first silence. Cooking needs it to carry on through silence, which is untested. It gets tried on both phones first, for noise, battery and any start sound. If it isn't good enough, holding the mic is the fallback. |

This uses the phone's own speech recognition, not an AI model for the chat, and never the realtime
voice, which stays off.

## 6. Recipe search cards (added)

Not in the mockups. Recipe results and recipe questions only show as one-line receipts in the new
home, a Phase 3 leftover. Without them you can't pick a found recipe to plan or cook, and the gate
would fail. They get the handlers the old Coach uses, with today's design. Their buttons send a Coach message, but don't count toward the daily limit while recipe offers are switched on.

## Build order

Small PRs, each with a failing test first and one review pass.

1. Open "Log it" and the pantry to Free, server and app.
2. The day's meals route, the undo for "Log it" and the `day_log` card, server side.
3. `day_log` card and the docked line, app side.
4. The move-a-meal route.
5. `week_plan`: server, then the app with drag and "Move to".
6. `grocery_list`: server with the pantry route, then the app.
7. Save cards: expiry on the server, then the redraw.
8. Recipe search cards in the new home.
9. Cook mode in the chat: steps, timers and the docked recipe.
10. Side menu entries that open the views without the Coach.
11. Hands-free words: the phone trial, then the build.

The audit Low findings planned to be fixed along the way (L1, L12 to L15 and L22 to L24) are
closed: `todos/archive/P3-2026-12-19-coach-v2-audit-low-findings.md`. L18 still needs a phone check:
`todos/P3-2026-12-24-coach-v2-phone-checks.md`.

## Testing

- **Server:** another user's item, an eaten meal, a bad date, a deleted list, and a day that ends in
  another time zone. Each new route also gets a check against a running server.
- **App:** the logic in `*-utils.ts` files: drop target, docked line, word matching, timer pause.
- **Screens:** iOS Simulator and Android, light and dark, Reduce Motion, large text.
- **Owner's phones:** drag, swipe and voice, because a simulator can't show how they feel.

### Phone gate: the week plan

Built and checked on the iOS Simulator only; no Android device was at hand. The Coach offers the
card before these are done, so they come first at the gate.

Samsung:

- Back closes the move list first, then the week.
- "Add a meal", then Back: at once, and after a few seconds. The week opens again at that day.
- Hold a meal and drag it to another day, also near the top and bottom edges.
- "Shop for it", then Open, and Undo on a second one.
- TalkBack: open the week, move a meal from its list, close the week, and the focus is back on the
  card. The chat behind the week is not read out.

iPhone:

- The same drag, and the same round with VoiceOver.
- The largest text size, and the week opened with no connection.

### Phone gate: the grocery list

Built and checked on the iOS Simulator only, as above.

Samsung:

- In the chat and in the full list: swipe an item right to tick it and left to remove it, then Undo.
  Scroll up and down starting on an item.
- Tap an amount: the picker opens over the full list, and closes back to it.
- Back closes the picker first, then the list.
- "Put items in the pantry", then look in the pantry.
- TalkBack: tick, change an amount, remove, and Undo. Close the list, and the focus is back on its
  button. The chat behind the list is not read out.

iPhone:

- The same swipes, and the same round with VoiceOver.
- The largest text size, and the list opened with no connection.

## What needs the owner

- **Paid AI:** the Coach needs new prompt lines to use the three new cards. Checking that it picks the
  right one costs money, so that waits for a quote and an OK.
- **App update:** one before the gate, once the server parts are live. No new native build expected.
- **Production database:** no change expected.
- **Later:** whether Free keeps its three Coach messages a day, and which other Pro features without
  AI open up.

## Out of scope

Composed cards, history search and day summaries (Phase 5); Lock Screen, widgets and Live Updates
(Phase 6); new calorie rules; new features in the old Coach; paid prompt tuning.
