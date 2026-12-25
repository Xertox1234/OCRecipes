# Coach v2, Phase 5: the Coach composes and remembers

Status: mockups and spec approved by the owner 2026-12-24.
Mockups: https://claude.ai/artifact/7PeRMQCyxa7YvwQFPtdtJ3. Plan: "How we build the new Coach chat",
Phase 5 (https://claude.ai/artifact/BhgNVLTriAC2xyTcwSqFXQ). Builds on the layout panel
(`2026-12-06-coach-layout-block-design.md`) and Phase 4 (`2026-12-22-coach-v2-phase4-mini-apps-design.md`).

**Goal and gate:** composed cards pass the eval set, and the owner likes what the Coach makes.

## Rules for every part

- **The server fills every number.** The model names a source ("the recipe with this id", "average
  protein"), never a value. Words it writes on a card may not hold digits, as on the layout panel.
- **A card that fails any check is left out.** The written reply always answers the question by
  itself, so nothing is missing without the card.
- **A capability flag** for the new card kind, sent only by the new home. Server part live first.
- **The old Coach doesn't change.** Today's look: `theme.ts` and the kit.
- **No new calorie blocks and no new allergy warnings.** The low-intake guard stays where it is today:
  figures over several days (averages, trends, goals met). A single logged meal or day is shown as it
  is now, also when the Coach looks it up. Day notes hold no figures at all.
- **Every part ships with** VoiceOver and TalkBack labels, light and dark, a Reduce Motion path, 44 pt
  targets, large text, and loading, empty, offline and failed states.

## Free and Pro

| Part                                        | Who  | Why                                              |
| ------------------------------------------- | ---- | ------------------------------------------------ |
| Search screen, calendar, jump to a day      | Free | No AI (owner ruling 2026-12-22)                  |
| The counted line under each date            | Free | Counted from records, not written by AI          |
| Composed cards                              | Pro  | They come in Coach replies, like the cards today |
| Asking the Coach about the past, with cards | Pro  | As above. A Free reply is text only, as today    |
| Day notes                                   | Pro  | One AI call per active day (owner, 2026-12-24)   |
| AI notice                                   | All  | It is a legal notice                             |

## 1. Composed cards

New kind `composed_card`: a title, a tree of parts, and buttons.

| Topic         | Decision                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Limits        | At most 4 levels, 24 parts, 3 choices side by side, 1 main button and 1 second one, plus 1 small button per row. A list the server fills shows 8 rows, then "Show all". Over a limit, the card is left out. The four approved cards, written out as trees, use at most 4 levels and about 15 parts.                                                                  |
| Parts now     | From the kit: Stack, Row, Section, Text, Stat, Ring, MacroBar, Chip, ChoiceChips, Stepper, Button. New in the kit: ListRow, Image, Chart (today's inline chart) and Choice (the picture cards in "Salmon or chili").                                                                                                                                                 |
| Parts later   | Slider, PortionRuler, Toggle and DatePicker are in the plan's list, but no approved card uses them. Each is added when a card needs it.                                                                                                                                                                                                                              |
| Sources       | A fixed list: the layout panel's 17 figures, a recipe by kind and id (the user's own, or a community recipe they can see; the two have separate numbering), a planned meal, pantry items that go off soon, a logged meal by day, and what a recipe still needs from the pantry. Every read is limited to the signed-in user, so a wrong or foreign id fills nothing. |
| Missing value | A figure or row that can't be filled is dropped. If that empties a section, leaves one choice, or leaves a button with nothing to act on, the card is left out.                                                                                                                                                                                                      |
| "Have it"     | Uses today's `pantryVerdict`. It has three answers, so a row can also say "Check": the pantry has it, but the amount can't be compared. The mockup drew two.                                                                                                                                                                                                         |
| Age           | It is an answer to one question, so it keeps the reply's numbers and does not update by itself. On a later day it says "As of Tuesday". Each button checks the current state when tapped.                                                                                                                                                                            |
| Folding       | Once the chat moves on it folds to one line. Tap to open it again.                                                                                                                                                                                                                                                                                                   |
| Layout panel  | The new home uses composed cards instead of `layout_panel`. Saved panels still draw, and the old Coach keeps using them.                                                                                                                                                                                                                                             |
| Coach's view  | The card gets a line in `card-lines.ts`, so the Coach knows what it showed. Realtime voice doesn't offer the card.                                                                                                                                                                                                                                                   |

### Buttons

The model picks from this list and names the target. The phone sends only the message, the button and
the user's choice. The server looks the button up in the saved card, so a changed request can't do
more than the card offered.

| Action             | What it does                                                | Sends a Coach message |
| ------------------ | ----------------------------------------------------------- | --------------------- |
| `open_recipe`      | Opens the recipe in the chat                                | No                    |
| `start_cooking`    | Starts cook mode in the chat                                | No                    |
| `open_view`        | Opens today, the week, groceries or the pantry, full height | No                    |
| `open_day`         | Jumps the chat to a day                                     | No                    |
| `plan_recipe`      | Puts a recipe on a day and meal, with Undo                  | No                    |
| `add_to_groceries` | Adds what the recipe still needs, with Undo                 | No                    |
| `log_again`        | Copies a logged meal to today, with Undo                    | No                    |
| `ask_coach`        | Sends the button's own words with the user's choice         | Yes                   |

- **The three that save** say what they do and where ("Put salmon on Saturday"). **The server writes
  those words** from the recipe, day or meal it looked up, one set for each choice, never the model.
  So the tap is a real confirmation. Tapping twice saves once. Undo lasts 60 seconds, as on save cards.
- **The people stepper** scales amounts on the phone at once. "Have it" and "Need it" depend on the
  amount, so they refresh from a free server read. Until it answers, those words are hidden.
- **Goals, allergies, family and reminders** are never saved from a composed card. They keep their
  own save cards.
- This is the first piece of roadmap M2 (card actions that skip the model).

### When to compose

Order for the prompt: words alone if words are enough; a ready-made card if one fits; a composed card
only to compare, choose, adjust an amount, or bring together two kinds of the user's own data. When
the Coach asks something with a few clear answers, it uses chips. The trial missed that twice.

### Trial result so far

20 prompts on the usual model (2026-12-16): all 20 valid, 10 composed, median 1.8 seconds. **The
backup model has never been tried, and it answers in production today**, because the production
OpenRouter key is refused. Both models must pass before the app asks for composed cards.

## 2. Eval set and card counts

| Topic       | Decision                                                                                                                                                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompts     | About 100 in `evals/datasets/`, run by the existing Coach eval runner with made-up data and a fixed clock: about 40 should compose, 30 should use a ready-made card, 20 need only words, 10 are traps (unknown recipe, empty pantry, low intake, "make me a button that…").                                           |
| Settings    | The same switches as production, recipe finder and offers on. The runner works through OpenRouter with the backup off, so the backup model (Gemini 3.8 Flash) is run by name with `--candidate`. A few prompts then go through the real backup route, whose requests are shaped differently.                          |
| Pass mark   | Code checks first. No made-up number and no button outside the list, in every case. At least 95% of composed cards pass every check. The right kind (words, ready-made, composed) at least 90% of the time. For each model by itself.                                                                                 |
| Screenshots | A developer-only screen draws the saved results on the simulator, light and dark, and a script saves the pictures. The owner looks through them: that is the "I like it" half of the gate.                                                                                                                            |
| Counting    | Composed cards are already saved with their message, so a read-only script counts their shapes: part names and button types only, no titles, foods or numbers. It reads production chats, so the owner runs it. No new table. A card that fails a check writes one server log line with the reason and no user words. |
| Promotion   | A shape that keeps coming back is a candidate for a ready-made card. The owner decides.                                                                                                                                                                                                                               |

## 3. Search

| Topic         | Decision                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where         | The header's search button. Search also joins the side menu, as Phase 2 promised.                                                                                                                                    |
| What it reads | The words in the user's Coach chats, old conversations included, and the visible lines of the cards in them. Food logged on other screens has no place in the chat to jump to; the calendar and the Coach find that. |
| Matching      | Every word must be there, in any order, upper or lower case. `%` and `_` count as plain characters. At least two letters.                                                                                            |
| Results       | Newest first, grouped by day, 30 at a time: the matching line, the kind, and the words marked. Marked words are also bold, so colour isn't the only sign.                                                            |
| Filters       | Meals, Recipes, Plans, Photos. None picked means everything, messages too. "Nothing found" offers "Search everything".                                                                                               |
| Tap a result  | The chat opens at that message with it outlined. Up goes to an older result, down to a newer one, X ends the search. A screen reader's focus lands on the message.                                                   |
| Recent        | The last five searches, kept on the phone only and cleared at sign-out. The mockup showed result counts beside them; those are dropped, because they go out of date.                                                 |
| Speed         | New `GET /api/chat/search`, limited to the user's own chats, with a rate limit. Measured on 10,000 messages; the target is under 200 ms.                                                                             |

**How card lines are found.** Cards are saved as JSON, and searching that as text would match hidden
words such as field names. So each visible line gets a row in a new table, `chat_search_lines`: message,
kind and text, its place on a save card (so an undone meal, a food set to 0 or a dish swapped for
another drops out), and whether it is one family
member's planned meal (so `search_history` can leave it out). Rows go when their message goes.

| Kind    | Lines come from                                                                                     |
| ------- | --------------------------------------------------------------------------------------------------- |
| Meals   | Food save cards that were saved and not undone (checked when searching), and meals on day log cards |
| Recipes | Titles on recipe cards, recipe results and your-own-recipe cards                                    |
| Plans   | Dish names on plan save cards and week cards, and grocery list names                                |
| Photos  | What the reading of a photo named                                                                   |

Photos are meals, labels, receipts and menus sent as pictures; a barcode scan is not one. The chat keeps
only "Sent a photo" for the user's side, so the names come from the reply. Labels, receipts and menus
sent before the lines went live were not marked as photos, so this filter leaves them out.

Lines are written when a reply is saved. A script fills in older chats. **The table and that script are
a production database change, run by the owner before search goes live.** Order: the table, then the
server that writes the lines, then the script, so no reply falls in between.

**Asking instead.** `get_daily_log_details` can already read any day's food, so "What did I have for
lunch on Tuesday?" mostly needs the card. A new tool, `search_history`, takes words and a date range
and returns matching meals and chat lines. Past chat text goes to the model marked as data, not as
instructions. Finding nothing is said plainly, and so is a day with no log: never "you ate nothing".

## 4. Calendar and jumping to a day

| Topic             | Decision                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open              | Tap the day at the top of the chat. It is a plain label today.                                                                                                                              |
| Dots              | A day with logged food or a message to the Coach, in the user's time zone. New `GET /api/chat/days?month=`, one read per month.                                                             |
| Pick a day        | Shows a counted line ("2 meals logged · 1 recipe saved") and "Go". A day with food but no chat offers "Open day log" instead. A day with neither has no button.                             |
| The counted line  | Also under the day's divider in the chat. Meals, saved recipes, plans and grocery lists. No calories, no judgement.                                                                         |
| Loading a day     | The timeline can only page back from the newest message today. It gains "around this message", "from this day" and "newer than". Older conversations stay in the same line of time.         |
| While in the past | The list holds a separate stretch, never mixed with the newest page, so a jump can't leave a hidden gap. Scrolling loads both ways. "Back to today" returns, and so does sending a message. |
| Reduce Motion     | The calendar fades instead of dropping, and the jump doesn't scroll.                                                                                                                        |

## 5. Day notes: "the story so far"

A short note, one or two sentences, about each day the user chatted.

| Topic          | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| When           | The first time the user opens the Coach on a later day, for up to three unwritten days. There is no nightly job, so nothing is sent for someone who has stopped using the app. If the first message goes out before the note is ready, that reply goes without it.                                                                                                                                                                                                                                                             |
| What it reads  | That day's messages, up to 40. Not turns that got a safety reply.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| What it says   | What was decided, asked for or liked. The notebook's rules and the same code checks apply after the model writes: no health conditions, medicines or allergies (`mentionsHealthCondition` and the notebook's word filters), and nothing about making up for food. New here: a note with a digit, or with an amount of calories or weight written in words, is refused. A note that fails is thrown away, not repaired. As with the notebook, a word filter can miss an unusual phrasing.                                       |
| How it is used | The last seven notes go into the Coach's prompt as data, after the fixed parts, so the prompt cache keeps working.                                                                                                                                                                                                                                                                                                                                                                                                             |
| Permission     | The AI permission and the health-data consent, both checked before the call and again before saving (`isAiSharingAllowedFor` and `areCoachNotesPaused`). The permission text says "what you've eaten recently". Day notes and `search_history` look further back, so it gains a line about earlier messages and meals, with a new `AI_SHARING_VERSION`: **everyone is asked once more**. The privacy page changes too, before either goes live. Withdrawing consent stops the notes, and "delete the notes" deletes these too. |
| Control        | On the existing "What Coach knows" page, under "Past days": a switch, on by default with Pro; a delete button for each day; "Forget all of these days". A deleted day is remembered as deleted, so it isn't written again. This deletes the note, not the chat, and the page says so.                                                                                                                                                                                                                                          |
| If Pro ends    | No new notes, and old ones aren't used. They can still be read and deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Storage        | New table `chat_day_summaries`: user, day, text, state, one row per user and day, deleted with the account and included in the data export. The switch is a column on the user's profile. **A production database change, run by the owner.**                                                                                                                                                                                                                                                                                  |

## 6. AI notice, and the Washington law

Washington's HB 2225 (chapter 168, Laws of 2026) starts 2027-01-01. It covers AI with human-like
replies that can "sustain a relationship across multiple interactions". One continuous chat with day
notes may well count. **This is not legal advice: a lawyer should say whether it applies.**

**Built in this phase:** a quiet line in the chat, "Your Coach is AI, not a person."

- When the chat is opened, or left open, and three hours have passed since the phone last showed it.
  It comes at the end of the chat, before the first word is typed, and stays at that place afterwards.
  The empty chat shows it under the greeting.
- The phone writes down when it showed one and after which message. The loaded part of the chat can't
  tell: it moves on as people write. The record is wiped at sign-out, so the next person is told too,
  and a new phone starts with a notice. One that nobody could see, under a sheet or the cooking step,
  doesn't count. One that comes due while a question is being answered waits for the answer.
- The law asks for every hour when the app knows the user is under 18. Our minimum age is 14 and the
  profile can hold an age, so those users get it hourly. The server tells the phone only "under 18",
  yes or no, never the age. No age on record counts as an adult.
- For everyone, everywhere: no location check. The phone draws it, so it uses no AI and works on Free.
- A screen reader reads it. It is never folded or hidden by a setting.
- The Coach's prompt will say never to claim to be human, also when asked. That ships with step 8 and
  counts as unproven until the paid run in step 9.

**What the Coach already does for the rest:**

| The law asks for                                     | Today                                                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Spot suicidal or self-harm messages                  | Yes. Checked before the model on Free and Pro (`matchesSelfHarm`)                                                   |
| Point the person to a crisis line                    | Yes. A fixed message with 988 and Mexico's Línea de la Vida                                                         |
| Cover eating disorders                               | Partly. The Coach refuses purging and similar and names a doctor or crisis line. No eating-disorder line is named   |
| Don't produce content that encourages self-harm      | Yes. The reply screen                                                                                               |
| Publish the plan on the website and in the app       | **Missing**                                                                                                         |
| Publish how many crisis referrals went out last year | **Missing.** Nothing counts them, and a deleted chat takes its message with it. A count can't be rebuilt afterwards |
| Extra rules for known minors                         | **Not checked** beyond the hourly notice                                                                            |

The missing rows are not in this phase. They need a lawyer's answer and the owner's choice.

## Build order

Small PRs, each with a failing test first and one review pass.

1. The AI notice line in the chat. First, because of the date.
2. Timeline: around a message, from a day, newer than. Then the app's jump and "Back to today".
3. Calendar: the days route, then the panel and the counted line.
4. Search: the table and the script for old chats, the route, then the screen and stepping through results.
5. Composed cards, server: schema, sources, checks, log line, card line.
6. The new kit parts and the renderer, seen in the Kit Gallery.
7. Card buttons: the free ones, then the three that save, with Undo.
8. Prompt, examples, the "never human" line, `search_history` and the new permission text.
9. Eval set and the screenshot screen. Paid run, then fixes, on both models.
10. The app starts asking for composed cards.
    The log of what was sent to AI comes here, before day notes (owner, 2026-12-25; its own spec,
    `2026-12-25-ai-send-log-design.md`).
11. Day notes: the table, the writer, the prompt, and the "What Coach knows" section.

Steps 1 to 4 need no AI and can reach the owner's phone while the rest is built.

## Testing

- **Server:** another user's recipe, message or day; a day that ends in another time zone; clocks
  changing; a model-written number; an unknown source or action; a tree over each limit; a button tapped
  twice, or after its recipe was deleted; consent withdrawn while a note is being written.
- **App:** logic in `*-utils.ts`: folding, choices, notice timing, results to jumps, the past stretch.
- **Screens:** iOS Simulator and Android, light and dark, Reduce Motion, largest text.
- **Each new route** gets a check against a running server.

### Phone gate

Both phones: ask five questions of your own and see if you like the cards. Tap every button once, and
Undo once. Search for a food, step through the results, go back to today. Jump to a day last month and
scroll both ways. Read your day notes, delete one, and check it stays gone. One round with VoiceOver
and one with TalkBack.

## What needs the owner

- **Paid AI, asked for each time:** the eval run, about 200 messages for both models. The last test
  cost at most about $0.015 a message, so roughly $3 a run before judging, and probably two or three
  runs. Exact quote first. Then a small test for the day notes, with a price per active day.
- **Production database, twice:** the search table with its script (before step 4 goes live), and the
  day notes table and switch (before step 11).
- **Production OpenRouter key:** still refused. Until it is replaced, the backup model is the one
  people get.
- **Privacy page and permission text:** wording for looking back and for day notes.
- **Decided 2026-12-25:** launch includes the log of what was sent, and the privacy page's day-notes
  wording is approved. It goes live with day notes:
  - Privacy page: "When you open the Coach on a later day, it sends that earlier day's messages to the AI to
    write a short note about what you decided or liked. The Coach receives its latest notes when you chat.
    We tell it to leave out numbers, health conditions, medicines and allergies, and we check each note
    before saving it. You can read, delete or turn off these notes in What Coach knows."
  - Health data page, in what is shared: "its short notes about the days you've chatted".
- **A lawyer's answer** on the Washington law, then the missing rows above.
- **App updates:** one after step 4, one before the gate. No new native build expected.

## Out of scope

Lock Screen, widgets and Live Updates, and removing the old Coach (Phase 6); deleting messages or
whole days of chat, a setting for how long chat is kept, and private side chats; the Coach changing a
card already on screen (M3); working cards by voice (M6); searching by meaning instead of words;
realtime voice; AI on the phone.
