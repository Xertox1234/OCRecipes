# Line: the OCRecipes redesign

Status: draft, waiting for the owner's approval. Nothing is built.
Mockups (they work, tap them): https://claude.ai/artifact/WcTisaqQavZHPAKv2389xW

Builds on Coach v2 Phases 1 to 5. Once approved, it replaces these rulings:

- "Keep the current design" (2026-10-29), all of it.
- "Coach chat: five held-back changes" (2026-12-14): the one message box with its buttons inside, the user
  bubble, and the coach mark beside replies.
- "Coach empty chat: greeting lockup" (2026-12-14): the mark and the white bubble.
- "Coach chat as a full-height sheet" (2026-12-15): only its message box line ("+", mic in the field, one
  orange button).
- "The Coach becomes the app" (2026-12-15): "Not a redesign", and the "stage" where the newest card shows
  large. The newest card now arrives as one row. Everything else in it stands.

## Why

Owner, 2026-12-24: "my app looks like Claudes Mobile app"; "I prefer the simpler look" (of the Julienne
recipe app); "The cream colour just doesn't do it for me"; "this is an app not a website and it should
be designed as such". Scope: "Layouts and controls too". Bar: "rise above the floor and hit the
ceiling".

## Goals

- Nobody mistakes the app for Claude's: no cream, no Poppins, no tan bubbles.
- The chat is quiet. A Coach card is one row, and opens a part at a time.
- Things are changed by touching them: sliders, food pictures, ticks, switches.
- People pick their own colour from seven. New users start with orange.

## Not goals, and what would make it fail

- **Not goals:** new nutrition rules, changes to what is Free or Pro, changes to the old Coach's
  layout, the website (`web/`), a new app icon.
- **Failure:** text as big as the first mockups ("the text is too big"); cards that show everything at
  once ("dob't show it all at once"); controls hidden inside sentences ("this I do not like"); a card
  that saves something the user could not see.

## What the owner decided

| Topic     | Decision                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Direction | Line, out of six working prototypes                                                                                                     |
| Text size | Small, like Julienne's recipe card                                                                                                      |
| Card      | The recipe card ("I like this one"): one row with a small round photo and an arrow, plain buttons under it, opens in stages             |
| Dropped   | Sentences whose words roll. Don't propose them again                                                                                    |
| Pink      | Dropped for the mic button and the words                                                                                                |
| Colour    | The user chooses from a set: the six new ones and the current app's orange. Orange is the starting colour ("let's just go with orange") |

Everything else here is my call, for the owner to correct. The ones that matter most are listed under
"Calls to check".

## Approaches considered

| Approach                       | For                                                                       | Against                                               |
| ------------------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| **A. Colours first** (chosen)  | The Claude look goes in the first step, and the app always matches itself | Older screens keep their old layouts for a while      |
| B. Coach first                 | The full Line feel soonest                                                | A white chat inside a cream app until the end         |
| C. All at once behind a switch | One clean change                                                          | Two designs to look after, and the owner sees it last |

The owner was shown all three and did not name one. A is my pick: cream was the first complaint, and
the app has no users who would notice a half-changed stage.

## 1. Colours

### Plain colours, the same for everyone

| Token                                 | Light     | Dark      |
| ------------------------------------- | --------- | --------- |
| `backgroundRoot`, `backgroundDefault` | `#FFFFFF` | `#0A0A0B` |
| `surface`                             | `#FFFFFF` | `#18181A` |
| `backgroundSecondary`                 | `#F4F4F5` | `#18181A` |
| `backgroundTertiary`                  | `#E9E9EC` | `#242427` |
| `border`                              | `#DCDDE0` | `#303034` |
| `text`                                | `#101113` | `#F4F4F5` |
| `textSecondary`                       | `#626469` | `#A0A2A9` |

`surface` and the page are both white in light mode, so a card that relied on white-on-cream to stand
out gets the `border` line instead. The main button (`Log it`, `Make`, `Save`) is `text` colour with
`backgroundRoot` words, in every colour set and on every screen, so `Button`'s primary look changes for the
whole app in stage 1. The chosen colour is for the mic, links, selected things, sliders, ticks and
switches.

### The seven sets

| Set                  | Mode  | Mic fill  | On the fill | Words and controls            | Soft patch |
| -------------------- | ----- | --------- | ----------- | ----------------------------- | ---------- |
| Original orange      | light | `#B5451C` | `#FFFFFF`   | `#B5451C`                     | `#FBEAE3`  |
|                      | dark  | `#E07050` | `#1F0D06`   | `#E07050`                     | `#341A11`  |
| Lemon and black      | light | `#FFD21F` | `#101113`   | `#101113`                     | `#FFF3B8`  |
|                      | dark  | `#FFD21F` | `#101113`   | `#F4F4F5`, controls `#FFD21F` | `#3B330C`  |
| Pistachio and forest | light | `#C3E58A` | `#17361F`   | `#1D5A31`                     | `#EBF6D8`  |
|                      | dark  | `#C3E58A` | `#17361F`   | `#C3E58A`                     | `#22321A`  |
| Blueberry            | light | `#3A3FC4` | `#FFFFFF`   | `#3A3FC4`                     | `#E9EAFB`  |
|                      | dark  | `#A9ADFF` | `#12143F`   | `#A9ADFF`                     | `#1E2047`  |
| Aubergine and lilac  | light | `#D9B8F5` | `#35104A`   | `#6A2A8C`                     | `#F4EAFC`  |
|                      | dark  | `#D9B8F5` | `#35104A`   | `#D9B8F5`                     | `#32203F`  |
| Herb green           | light | `#0B6B45` | `#FFFFFF`   | `#0B6B45`                     | `#E2F2EA`  |
|                      | dark  | `#5FD3A0` | `#04291A`   | `#5FD3A0`                     | `#0F2D20`  |
| All black            | light | `#101113` | `#FFFFFF`   | `#101113`                     | `#ECECEF`  |
|                      | dark  | `#F4F4F5` | `#101113`   | `#F4F4F5`                     | `#2A2B30`  |

Measured on the page background and on the soft patch, every text pair is at least 4.5:1. The closest
is orange words on their light patch, 4.7:1.

### How it fits the code

- `client/constants/theme.ts` keeps its token names. A set fills the accent ones: `link`,
  `linkPressed`, `linkOnSecondary`, `linkTintSolid`, `focusRing`, `focusFill`, `accentSolid`,
  `tabIconSelected`. `useTheme()` returns the plain colours with the chosen set laid over them, so the
  346 files that use it follow.
- **New token `onAccent`: what sits on an accent fill.** Today white (`buttonText`) is used on every
  fill, which lemon, pistachio and lilac would make unreadable. `buttonText` is read in 96 files; each
  use on an accent fill moves to `onAccent`, and those on green or red fills stay.
- **New token `control`** for sliders, ticks, switches, rings and the focus ring. It equals `link` in every
  set but dark lemon, where words are near-white and controls yellow.
- **New token `accentWash`** for the soft patch.
- **Lemon in light, and all black, have black words,** so colour alone can't mark what is tappable. In
  those sets suggestions get an outline and links inside a sentence are underlined. In every set a
  selected chip is filled (`accentSolid` with `onAccent`), not tinted.
- **Colours read outside `useTheme()`** need moving by hand: 17 files import `Colors` directly (some
  only for its type), and 84 lines hold a fixed colour. Those that are right to stay fixed (the Google
  button, camera overlays, cookbook covers) stay.
- **The choice is saved on the phone** by `ThemeProvider`, beside light/dark, and is there before the
  first screen draws. An unknown saved value falls back to orange.

### Never changes with the set

Errors, warnings, success, allergy badges, the protein, carbs, fat and calorie colours, Nutri-Score and
food photos. Orange sits near the error red, so an error always has its icon or words too.

### Picking it

"Colour" goes right under Appearance (light/dark) on the Profile screen: seven round swatches, each showing its fill with its icon
colour inside, with the set's name under the chosen one. A tap changes the whole app at once, with the
light tap haptic. It is a radio group to a screen reader. Free for everyone (no AI call). It is not
asked during sign-up.

## 2. Lettering

- **Familjen Grotesk** replaces Poppins: `@expo-google-fonts/familjen-grotesk` (0.4.2; font licence
  OFL), weights 400 to 700, swapped in `FontFamily`. It needs no new native build. Characters it lacks
  fall back to the phone's own font. The cookbook cover's serif stays.
- **Chat sizes,** in points before the phone's text-size setting:

| Use                                       | Size | Weight           |
| ----------------------------------------- | ---- | ---------------- |
| Coach's newest words                      | 18   | 500              |
| Your words, suggestions                   | 16   | 500              |
| Card title                                | 16   | 600              |
| Part heading, rows inside a part          | 15   | 600, 500         |
| Older messages, buttons, card second line | 14   | 500, buttons 600 |

- The rest of the app keeps today's type scale in stage 1. Nothing goes under 12, and large text still
  works everywhere it does now.

## 3. The chat

| Part           | Design                                                                                                                                                                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your messages  | On the right, in the set's words colour. No bubble                                                                                                                                                                                                                                                                     |
| Coach          | On the left, plain. The newest reply is `text` at 18; older ones shrink to 14 in `textSecondary`                                                                                                                                                                                                                       |
| Long replies   | First sentence at 18, the rest at 16 in `text`, so it is comfortable to read                                                                                                                                                                                                                                           |
| Suggestions    | Plain lines in the words colour, each 44 pt tall. Today's quick replies                                                                                                                                                                                                                                                |
| Message line   | No box: "Say or type anything", the scan button, and the 60 pt mic. Typing turns the mic into send. For Coach Pro the scan button opens today's "+" menu: take a photo, choose a photo, scan a barcode, start a voice call. For Free, who have no "+" today, it goes to Home's scanners, like "Scan & log" in the menu |
| Top            | Menu on the left. "1,170 left" on the soft patch on the right: calories left today. Tap opens the day log. Over the goal it says "120 over", same colours. No goal set: "830 eaten"                                                                                                                                    |
| Today line     | Goes, because the top now does its job. The docked cooking line stays                                                                                                                                                                                                                                                  |
| Day and search | The day pill shows when you scroll back. The calendar opens from it, and from the menu as "Go to a day". Search moves into the menu, where it already has a row                                                                                                                                                        |
| Waiting        | Short words that say what is happening, from what the server already reports. If it reports nothing: "Thinking". No sparkle, no spinning mark                                                                                                                                                                          |
| No signal      | Your message stays, faded, with "Not sent. No signal. Try again" under it                                                                                                                                                                                                                                              |
| Side menu      | The page slides right and shrinks a little. The words sit on the grey behind it. Tap one, or run a finger down them and let go                                                                                                                                                                                         |
| Empty chat     | Only before the very first message, as today: a short greeting, the question, and the AI notice exactly as Phase 5 set it. No new daily opening                                                                                                                                                                        |

Holding the mic to talk, voice errors, voice calls and the AI notice keep working as today.

**Missing from the new Coach today, and added here:** Report, thumbs, read aloud and Regenerate. The old
Coach has them (`ReplyActions`); the new home draws none. Report matters most: every saved AI reply must
be reportable (privacy audit G7), and launch ships only the new Coach. The row shows under the newest
reply, on a long press for older ones, and always with a screen reader, as in the old Coach.

## 4. The card

One new kit part, `ExpandCard`, used by every Coach card in the new home.

```
┌────────────────────────────────────┐
│ Mediterranean chickpea stew   ◯  › │   row: title, second line, picture, arrow
│ 25 min, 6 ingredients              │
├────────────────────────────────────┤
│ Ingredients                   6  ⌄ │   part headings; one open at a time
│   Chickpeas              2 cans    │
├────────────────────────────────────┤
│ Steps                         4  › │
└────────────────────────────────────┘
[Try again] [Save] [Make]                buttons stay outside, always visible
```

**Rules**

- It arrives as one row. Tap the row: the headings open. Tap a heading: that part opens and any other
  closes.
- **Save only shows once everything it saves can be seen.** A food, grocery, plan or pantry card arrives as
  one row only if the row can name it all without cutting off ("Eggs, toast · 340 cal"). Otherwise it
  arrives open at the part that lists it. A card that removes something, or changes goals, allergies,
  family or reminders, always arrives open. Closing the card by hand later keeps its buttons.
- At most three buttons, one of them filled.
- Finishing (Log it, Save) folds the card to one line with Undo, with today's time limits and
  `Receipt`. The green flash stays, on the line. Older cards fold to one row and open read-only, as
  `CoachCardHost` does now.
- A row's picture is a 60 pt circle: a photo, a pile of three small pictures, a ring or small bars. No
  picture, no gap.
- The card is outlined with `border`, radius 16, no shadow and no fill.

**Every state**

| State           | What shows                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| Loading a part  | Grey lines in that part only; the row and other headings still work                                                |
| Failed part     | "This didn't load. Try again" in the part                                                                          |
| Save failed     | The card stays, with today's exact words. They differ on purpose: "Nothing changed", or "Can't tell if that saved" |
| Offline         | What is already there stays readable; buttons that need the network say so when tapped                             |
| Large text      | The picture goes under the words, and buttons wrap, by today's `stackCardRow` rule                                 |
| Closed for good | One row with today's words ("Closed · nothing was saved")                                                          |

**Motion.** The part opens with the kit's `settle` spring, the arrow turns with `snappy`, and the chat
keeps the card in view while it grows. Numbers roll when a slider moves them. Sliders tick with the
`detent` haptic, buttons use `tap` or `confirm`. An animation can always be interrupted. With Reduce
Motion parts appear at once, numbers just change, and haptics are off, as they are today.

**Screen readers.** The row and each heading are buttons that say expanded or collapsed. Focus moves
into a part when it opens and back to its heading when it closes. Sliders are adjustable, and say their
value in words.

## 5. Which cards become what

**A. Already in the app: the same data, drawn on the new card**

| Mini app        | Today                                                        | In Line                                                                                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipe          | `RecipeHero`                                                 | Row: title, minutes, calories. Parts: Servings, Ingredients, Steps. Buttons: Try again (when Regenerate is allowed), Save (favourite; hidden for the user's own recipes), Make (cook mode). "Add to plan" and "Add to groceries" are rows inside, and still ask the Coach                 |
| Log food        | Food save card, `MealEstimateBody`                           | Parts: Foods, How much, Meal, and Oil for a photo. A photo's portion is a slider, half to double, as now. One counted food gets a slider in whole units; several keep a − and + each. A photo estimate stays a range and still says it is an estimate. "Not quite" on a photo opens Foods |
| Groceries       | `GroceryListCard`                                            | Parts: To buy, Got it. Ticks and amounts as today. "Open the full list" stays                                                                                                                                                                                                             |
| Week plan       | `WeekPlan`                                                   | A row per day; a day opens to its meals. Moving a meal, by drag or "Move to", stays in the full-height week, one tap away                                                                                                                                                                 |
| Progress        | `week_progress`                                              | Seven small bars in the row; slide a finger down the days for each number                                                                                                                                                                                                                 |
| Today           | `DayLog`                                                     | Row: calories left. Parts: Eaten, Planned, Protein carbs and fat                                                                                                                                                                                                                          |
| Save cards      | `SaveCardFrame`, `WriteCard`                                 | Every kind, on `ExpandCard`                                                                                                                                                                                                                                                               |
| Everything else | Search results, reports, comparisons, charts, composed cards | The outline, radius, type and colours. They use the row and parts only where the content has parts                                                                                                                                                                                        |

**B. In the mockup, not in the app yet**

| Mini app      | What it is                                                                                                                                                                                                                                                           | When       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Cooking timer | The docked cooking line above the message line, redrawn as an `ExpandCard`: ring, step, Next, Pause, and a time slider for each running timer. It stays docked, so it can't scroll away. Make opens the full-height step view, large enough to read across a kitchen | Stage 4    |
| Pantry        | A new card kind that lists what is at home by shelf. The server fills it, as with groceries. Read and tick off only                                                                                                                                                  | Stage 4    |
| Family        | A switch for who is eating tonight. It touches allergy checks and servings, so it needs its own short design first: where the choice is kept, what the Coach is told, and what a clash shows                                                                         | Own design |
| Dish pictures | Swapping a dish by its photo, in Log food and Week plan. Also its own short design first: which recipes are offered, and that they pass the user's and the family's allergies                                                                                        | Own design |

**Try again** is the old Coach's Regenerate with its rules: only on the newest reply, never for a photo or a
recipe search, and it doesn't use up a daily message.

**Free and Pro don't change.** Free replies still have no cards. Free people open the same Today, Plan,
Groceries, Pantry, Family and Progress from the menu, with today's limits (adding and editing family
members is Pro).

## 6. Other screens

Stage 1 recolours all of them. Their layouts come afterwards, one area at a time, each with its own
mockup and approval: Recipes, Plan, Pantry and Family, Progress, Scan, Settings and Profile, then sign-in
and welcome. They reuse `ExpandCard`, the sliders and the type sizes above. The old Coach only gets the
colours and lettering, and goes away as already planned.

## 7. Build order

Small PRs, each with a failing test first and one review pass. Steps 1 and 2 reach phones in the same app
update: between them, white words would sit on the lighter dark-mode orange.

**Stage 1: colours and lettering**

1. The sets, `onAccent`, `control`, `accentWash` and the plain colours, with a test that checks every text pair in
   all seven sets, light and dark. Orange only, not yet switchable.
2. Move `buttonText` on accent fills to `onAccent`, and the fixed colours to tokens. A guard test stops
   new ones.
3. Familjen Grotesk.
4. The Colour row on Profile.
5. Splash and Android icon background in `app.json`, from cream to white and near-black. Reaches phones
   with the next native build, not an app update.

**Stage 2: the chat**

6. Report, thumbs, read aloud and Regenerate in the new home. First, because launch needs Report.
7. Messages, suggestions, waiting words and the empty chat.
8. Message line and mic.
9. Top row, day pill, and removing the Today line.
10. Side menu.

**Stage 3: the card**

11. `ExpandCard` in the Kit Gallery, with every state above.
12. Recipe, then a try on both phones before the rest copy it.
13. Log food and the other save cards.
14. Groceries.
15. Week plan.
16. Today and Progress.
17. Everything else, composed cards included.

**Stage 4: new mini apps**

18. Cooking timer.
19. Pantry.

Family and dish pictures follow with their own short designs.

Each stage can go to the owner's phone by itself. The screens in section 6 follow with their own designs.

**With Phase 5.** Another branch is building the composed cards' buttons. Stage 1 can start now. Step 17
waits until that work is merged.

**Rulings.** This document's PR also updates `docs/OWNER_RULINGS.md`, `DESIGN.md` and `PRODUCT.md`,
which still say to keep the current design, but only once the owner approves.

## 8. Testing

- **Unit:** contrast for all sets; the saved colour, including an unknown value; which part is open;
  the row's words for every kind of save card, and that a card whose row can't name everything arrives open; the text at the top for under, over and no goal.
- **Screens:** iOS Simulator and Android, light and dark, largest text and Reduce Motion, in orange and
  lemon (the hardest set, with dark text on its fill). The other five get the Kit Gallery and the chat.
- **Phones:** sliders inside a scrolling chat, the menu's finger slide against Android's back swipe, one
  VoiceOver and one TalkBack round, and dropped frames while a card opens in a long chat (the open check
  L18 in `todos/P3-2026-12-24-coach-v2-phone-checks.md`).

The mockups have only been tried in a desktop browser. That is why the recipe card goes on both phones
before the other cards copy it.

## 9. What needs the owner

- **Approval of this document,** then of the plan made from it.
- **App updates and the native build** (step 5): the owner runs these.
- **Paid AI:** step 19 teaches the Coach about a new card. Testing that costs money, so it waits for a quote
  and an OK.
- **App Store pictures and the icon** if they should match the new look. Not in this design.

## Calls to check

1. Colours first, then the Coach, then new mini apps, then other screens.
2. "1,170 left" at the top replaces the Today line above the message box.
3. Search and the calendar button move into the menu.
4. A card arrives open when its row can't show everything Save would do.
5. Make opens the big step view; the small timer card stays docked above the message line.
6. The new lettering is used in the whole app, not only the chat.
7. The colour choice is saved on each phone, not in the account.
8. Main buttons are black (white in dark) on every screen, not in the chosen colour.
9. Family switches and dish pictures wait for their own short designs, because they touch allergies.

## Left to the builder

File layout, how the set is merged into the theme, exact spring numbers (tune in `kit-motion.ts`), the
order of the parts inside a save card, and how the guard test finds fixed colours.
