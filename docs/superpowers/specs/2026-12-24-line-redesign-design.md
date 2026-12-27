# Line: the OCRecipes redesign

Status: approved by the owner. First version 2026-12-24; revised 2026-12-25 with the motion picks, the logo, the chat cards and
every other screen, and approved again the same day. Nothing is built yet.

| Where to look                                | Link                                              |
| -------------------------------------------- | ------------------------------------------------- |
| The whole app, every screen (tap it)         | https://claude.ai/artifact/MFtao4JkeD6qZfYXTyruXp |
| The design system, every part                | https://claude.ai/artifact/EwE9VKv8SavCxvySHS5ffa |
| Each part's numbers and limits, in this repo | `docs/superpowers/specs/2026-12-25-line-parts.md` |
| Logo, icon and opening choices               | https://claude.ai/artifact/HZvpmKHcYWiSqa4fz3Z2PA |
| First mini apps                              | https://claude.ai/artifact/WcTisaqQavZHPAKv2389xW |

Where a mockup and this document disagree, this document wins. The mockups are web pages: copy their
numbers, limits and words, not their code.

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
- The app feels alive: things follow the thumb, waiting shows what is really happening, and work carries on
  while people move around.
- One mark, "Words", is the icon, the logo and the opening.

## Not goals, and what would make it fail

- **Not goals:** new nutrition rules, changes to what is Free or Pro, changes to the old Coach's
  layout, the website (`web/`).
- **Failure:** text as big as the first mockups ("the text is too big"); cards that show everything at
  once ("dob't show it all at once"); controls hidden inside sentences ("this I do not like"); a card
  that saves something the user could not see.

## What the owner decided

| Topic     | Decision                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Direction | Line, out of six working prototypes                                                                                                     |
| Text size | Small, like Julienne's recipe card                                                                                                      |
| Motion    | Calm. The picks are in section 3                                                                                                        |
| Logo      | Words: two lines of writing above a bowl. The name in Lexend, one word                                                                  |
| Coach     | A Coach button on every page, not a message line                                                                                        |
| Scanning  | The scan icon, never a wide "Scan food" button                                                                                          |
| Recipe    | The photo fills the whole top of the screen, and the page does everything today's does                                                  |
| Avatars   | Each person a different colour                                                                                                          |
| Cards     | The rebuilt Coach's cards as accepted: same information, new look                                                                       |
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
- **New token `onControl`**, the knob or tick drawn on `control`. Same as `backgroundRoot` in every set.
- **New token `controlOff`**, `#85878D` light and `#7A7C83` dark: a switch that is off, and the outline of a
  text field. At least 3:1 on the page, because `border` is too faint to be the only sign of a control.
- **Lemon and all black have words in the text colour,** light and dark, so colour alone can't mark what is
  tappable. In those sets suggestions get an outline and links inside a sentence are underlined. In every set a
  selected chip is filled (`accentSolid` with `onAccent`), not tinted.
- **Colours read outside `useTheme()`** need moving by hand: 21 files besides `useTheme` import `Colors` directly (some
  only for its type), and 84 lines hold a fixed colour. Those that are right to stay fixed (the Google
  button, camera overlays, cookbook covers) stay.
- **The choice is saved on the phone** by `ThemeProvider`, beside light/dark, and is there before the
  first screen draws. An unknown saved value falls back to orange.

### Never changes with the set

Errors, warnings, success, allergy badges, the protein, carbs, fat and calorie colours, Nutri-Score and
food photos. Orange sits near the error red, so an error always has its icon or words too.

### Picking it

"Colour" goes right under Appearance (light/dark) on the Profile screen: seven round swatches, each showing its fill with its icon
colour inside. The chosen one has a ring in `text` and its name under it. A tap changes the whole app at
once, with the `detent` haptic. It is a radio group to a screen reader. Free for everyone (no AI call). It is not
asked during sign-up. It moves into Settings when the Profile screen goes (section 7).

### Avatars

- You wear the colour you picked: `accentSolid` with `onAccent`. A photo, when there is one, covers it.
- Each family member keeps one of eight fixed colours for as long as they are on the list. It never changes when
  someone else is added or removed.
- If your own colour matches one of the eight, that person wears the spare instead. So nobody looks like you.
- The colour is decoration. The first letter and the name are always there, and it never means allergy or danger.

| Slot  | Fill      | Letter    | Gives way to the spare when you pick |
| ----- | --------- | --------- | ------------------------------------ |
| 1     | `#4A50D8` | `#FFFFFF` | Blueberry                            |
| 2     | `#FFD21F` | `#101113` | Lemon and black                      |
| 3     | `#157A52` | `#FFFFFF` | Herb green                           |
| 4     | `#D0A6F5` | `#101113` | Aubergine and lilac                  |
| 5     | `#8E3B6B` | `#FFFFFF` |                                      |
| 6     | `#7CC0FF` | `#101113` |                                      |
| 7     | `#5D6B82` | `#FFFFFF` |                                      |
| 8     | `#B9E077` | `#101113` | Pistachio and forest                 |
| Spare | `#F0935A` | `#101113` |                                      |

Eight is also today's limit on family members (`MAX_FAMILY_PROFILES`), so there is always one each. The slot has to be saved
with the person, as a new column on `family_profiles`: the lowest free one when they are added. Worked out on the phone
instead, colours would swap when somebody is removed. No avatars are drawn for family today, so this comes with the family
screen in stage 6.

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

- One number a screen is about, such as calories left, may be 44. Nothing else goes over 18 in the chat.
- The logo's name is Lexend 600. Lexend is used nowhere else.
- The rest of the app keeps today's type scale in stage 1. Nothing goes under 12, and large text still
  works everywhere it does now.

## 3. Motion and feel

### The five rules

1. **One line.** At a big moment a single line in `control` does the talking: it waits, fills, measures, ticks.
   Never two at once.
2. **Small controls are solid.** Switches, ticks, hearts, tabs and buttons are filled shapes.
3. **Push, don't press.** Let people drag, throw and pull where it helps. A plain tap always does the same.
4. **Calm.** Things arrive and stop. No bounce, no confetti, no shaking.
5. **Show a little, open the rest.**

### The owner's picks

| Moment             | Pick        | What happens                                                    | Part            |
| ------------------ | ----------- | --------------------------------------------------------------- | --------------- |
| Feel of it all     | Calm        | No overshoot, except the slider line                            | springs         |
| Waiting            | Living line | One line draws what the Coach is really doing                   | `WaitingLine`   |
| How much           | String      | The line bends to the thumb and shivers once when let go        | `PortionSlider` |
| Logging food       | Slide       | Throw the handle right; slide it back to undo                   | `SlideToLog`    |
| Opening fully      | Grow        | The card itself becomes the page; pull it down to put it back   | `GrowCard`      |
| Talking            | Bloom       | The mic swells with the voice                                   | `TalkBloom`     |
| Ticking off        | Fling       | Throw a row to the right; the tick box still works              | `SwipeList`     |
| Cooking time       | Fuse        | Pull the end of the line for more time; it burns back           | `TimerLine`     |
| Worth marking      | One line    | A pan, a bowl, a tick, in one line. At most once a day          | `WinLine`       |
| The main path      | One line    | Question, waiting, card, slider and tick are the same line      | `OneLine`       |
| Sending            | Lift        | Your words lift out of the message line and land as the message | `SendLift`      |
| Changing page      | Stack       | The next page slides over, the old one steps back               | `PageStack`     |
| Your day           | Hill        | Meals land on a line over a hill; drag it to look back          | `DayHill`       |
| Scanning           | Hug         | The frame grabs the barcode                                     | `ScanHug`       |
| Following a recipe | Thread      | The steps hang on one line                                      | `CookThread`    |
| Everyday controls  | Solid       | Filled shapes, no line                                          | rule 2          |
| Offline or broken  | Sag         | The line goes slack; pull it tight to try again                 | `OfflineSag`    |

Each part's sizes, limits, words and haptics are in `docs/superpowers/specs/2026-12-25-line-parts.md`.

### Springs and haptics

They stay in `client/constants/kit-motion.ts`. `snappy`, `settle` and `morph` keep today's numbers.
`string` is new: stiffness 900, damping 7, mass 1, for the slider line only. `celebrate` goes, with its one use in
the Kit Gallery. The six haptics stay as they are.

### Rules for all of it

- A finger can catch anything mid-move. A throw keeps its speed.
- Numbers roll, digit by digit. Typing never moves anything.
- **Reduce Motion:** no travel, no growing, no running line. Words, colours and numbers still change. Haptics are
  off, as today.
- **Every drag, throw and pull has a tap or button that does the same,** with a name a screen reader can say. For
  `SlideToLog` the first tap nudges the handle and says "Tap again to log"; the second tap logs.
- Taps are at least 44 by 44, drag handles 56.
- The keyboard focus ring is 2.5 in `control`, and shows only for people using a keyboard, never after a touch.
- Swiping left is not used, so nobody deletes something by accident.
- Back and close buttons sit 16 from the title beside them, not 8.

### Waiting, and roaming while you wait

- Show what is really happening. If the server reports nothing, say "Thinking". Never invent progress. No spinners
  on anything redrawn; the ones left on older screens go when that screen is restyled.
- Leave the page and the job goes on. It shrinks into a pill at the top, which says when it is ready and opens the
  result. Pages make room for it, so it covers nothing.
- Today, reading a photo and reading a receipt stop when their screen closes. The pill needs that fixed first.
- **Not in this design:** a job that finishes after the app itself is closed, with a notification. That needs server
  work and its own decision. Cooking timers do notify when the app is closed, as today.

## 4. Logo, icon and opening

**One drawing, three uses.** In a 100 by 100 box:

- top line: x 22, y 18, 56 wide, 10.5 high, fully round ends
- second line: x 22, y 35, 36 wide, 10.5 high
- bowl: `M16 52.5H84C86.2 52.5 88 54.3 87.8 56.5C86 74 70 86 50 86S14 74 12.2 56.5C12 54.3 13.8 52.5 16 52.5Z`

| Use                         | Background | Bowl      | Lines     |
| --------------------------- | ---------- | --------- | --------- |
| App icon, and the opening   | `#B5451C`  | `#FFFFFF` | `#FFB997` |
| Dark icon, and dark opening | `#141312`  | `#FF7A45` | `#8F4A2F` |
| Tinted icon (iOS)           | `#1C1C1E`  | `#FFFFFF` | `#8E8E93` |
| Logo on a light page        | none       | `#B5451C` | `#E39A78` |
| Logo on a dark page         | none       | `#FF7A45` | `#8F4A2F` |

- The logo is the mark with "OCRecipes" beside it in Lexend 600, one word, in `text`. A screen reader hears
  "OCRecipes", once.
- The mark stays orange whatever colour the user picks, so it always matches the icon on the phone.
- Android's round icon keeps the drawing inside the middle 66%, and has a one-colour version for themed icons.
- It shows on the first screen and at the top of the Coach's side menu.

**The opening.** The phone first shows a still picture: the mark on its background. That is a rule of both
systems. The app then takes over the same picture, in the same place and size, and moves it:

| Seconds after the app takes over | What happens                                                        |
| -------------------------------- | ------------------------------------------------------------------- |
| 0.08 to 0.56                     | The two lines write themselves again, top one first                 |
| 0.70 to 0.98                     | They drop into the bowl, short one first. The bowl dips and settles |
| 1.06 to 1.41                     | The bowl grows into the page colour                                 |
| 1.26 to 1.56                     | The first screen is there, and can be tapped from 1.26              |

- If the app isn't ready, the lines keep writing (0.08 to 0.68, again and again). When it is ready, the current round
  finishes and moves on.
- **It costs a little time.** Even when the app is ready at once, the first tap is possible after 1.26 seconds.
- Coming back to the app does not play it. Only a cold start does.
- Reduce Motion: the still picture fades out in 200 ms.
- If anything in the animation fails, the app shows. It must never keep someone out.

**The icon and the still picture need a new store build, not an app update.** So the opening goes out with that
build, and the build gets a new runtime version: on an older build the opening would jump from the cream picture to
orange.

## 5. The chat

| Part           | Design                                                                                                                                                                                                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your messages  | On the right, in the set's words colour. No bubble                                                                                                                                                                                                                                        |
| Coach          | On the left, plain. The newest reply is `text` at 18; older ones shrink to 14 in `textSecondary`                                                                                                                                                                                          |
| Long replies   | First sentence at 18, the rest at 16 in `text`, so it is comfortable to read                                                                                                                                                                                                              |
| Suggestions    | Plain lines in the words colour, each 44 pt tall. Today's quick replies                                                                                                                                                                                                                   |
| Message line   | No box: "Say or type anything", the scan button, and the 60 pt mic. Typing turns the mic into send. The "+" goes. For Coach Pro the scan icon opens what it held: take a photo, choose a photo, scan a barcode, start a voice call. For Free it opens the barcode camera                  |
| Top            | Menu on the left. "1,170 left" on the soft patch on the right: calories left today. Tap opens the day log. Over the goal it says "120 over", same colours. No goal set: "830 eaten"                                                                                                       |
| Under a reply  | Read aloud and three dots. Behind the dots: helped, didn't help, answer again, report                                                                                                                                                                                                     |
| Today line     | Goes, because the top now does its job. The docked cooking line stays                                                                                                                                                                                                                     |
| Day and search | The day pill shows when you scroll back. The calendar opens from it and from the menu; a bigger dot means a bigger day. Search is a page of its own, opened from the menu, with today's four filters, last five searches and stepping through results. "Latest" shows after you scroll up |
| Waiting        | `WaitingLine`: one line that draws what is happening, with short words from what the server already reports. If it reports nothing: "Thinking". No sparkle, no spinning mark                                                                                                              |
| No signal      | Your message stays, faded, with "Not sent. No signal. Try again" under it                                                                                                                                                                                                                 |
| Side menu      | The page slides right and shrinks a little. The words sit on the grey behind it. Tap one, or run a finger down them and let go                                                                                                                                                            |
| Empty chat     | Only before the very first message, as today: a short greeting, the question, and the AI notice exactly as Phase 5 set it. No new daily opening                                                                                                                                           |

**Undo takes back the Coach's words too.** "It's in for tonight" goes when its own card is undone, even if other
messages came after. The person's own message stays.

**Not drawn in the new Coach, as in the rebuild:** a list of separate chats, pinned cards, the hands-free bar. While
cooking, a tap on the mic listens for "next" and "repeat".

Holding the mic to talk, voice errors, voice calls and the AI notice keep working as today.

**Built since (2026-12-26, #2596, #2597, #2602):** Report, thumbs, read aloud and Try again are in the new Coach. Every saved AI
reply must stay reportable (privacy audit G7). The row shows under the newest reply, on a long press for older ones, and
always with a screen reader. Stage 3 only changes how it looks.

## 6. The card

One new kit part, `ExpandCard`, used by every Coach card in the new home.

**Restyle, don't rebuild.** The rebuilt Coach's cards are finished and accepted (54 pictures, 2026-12-25). Their data,
buttons, Undo, limits and words stay as they are in the code. Line changes how they are drawn and touched.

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
- **Logging food is `SlideToLog`.** Everything else (Save, Make, Add, Plan) stays a button, because only logging
  changes your day.
- "As of the Coach's reply" shows only once the day has passed.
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

**Motion.** Rows land one after another, 34 ms apart. The part opens with the kit's `settle` spring, the arrow turns with `snappy`, and the chat
keeps the card in view while it grows. Numbers roll when a slider moves them. Sliders tick with the
`detent` haptic, buttons use `tap` or `confirm`. An animation can always be interrupted. With Reduce
Motion parts appear at once, numbers just change, and haptics are off, as they are today.

**Screen readers.** The row and each heading are buttons that say expanded or collapsed. Focus moves
into a part when it opens and back to its heading when it closes. Sliders are adjustable, and say their
value in words.

### Which cards become what

**A. Already in the app: the same data, drawn on the new card**

| Mini app        | Today                                                        | In Line                                                                                                                                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipe          | `RecipeHero`                                                 | Row: title, minutes, calories. Parts: Servings, Ingredients, Steps. Buttons: Try again (when Regenerate is allowed), Save (favourite; hidden for the user's own recipes), Make (cook mode). "Add to plan" and "Add to groceries" are rows inside, and still ask the Coach                                            |
| Log food        | Food save card, `MealEstimateBody`                           | Parts: Foods, How much, Meal, and Oil for a photo. You slide to log. A photo's portion is the string slider, half to double, as now. One counted food gets a slider in whole units; several keep a − and + each. A photo estimate stays a range and still says it is an estimate. "Not quite" on a photo opens Foods |
| Groceries       | `GroceryListCard`                                            | Parts: To buy, Got it. Ticks and amounts as today. "Open the full list" stays                                                                                                                                                                                                                                        |
| Week plan       | `WeekPlan`                                                   | A row per day; a day opens to its meals. Moving a meal, by drag or "Move to", stays in the full-height week, one tap away                                                                                                                                                                                            |
| Progress        | `week_progress`                                              | Seven small bars in the row. Open: a bar a day with its number, a dash for a day with nothing logged, the goal as a dashed line. Averages leave out today and days with nothing logged, and say how many days they cover. Two weeks: calories and protein. Bars are `control`, never red                             |
| Today           | `DayLog`                                                     | Row: calories left. Parts: Eaten, Planned, Protein carbs and fat                                                                                                                                                                                                                                                     |
| Save cards      | `SaveCardFrame`, `WriteCard`                                 | Every kind, on `ExpandCard`                                                                                                                                                                                                                                                                                          |
| Everything else | Search results, reports, comparisons, charts, composed cards | The outline, radius, type and colours. They use the row and parts only where the content has parts                                                                                                                                                                                                                   |

**B. In the mockup, not in the app yet**

| Mini app      | What it is                                                                                                                                                                                                                                                                            | When       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Cooking timer | The docked cooking line above the message line, redrawn as an `ExpandCard`: step, Next, Pause, and the fuse for each running timer: pull its end for more time. It stays docked, so it can't scroll away. Make opens the full-height step view, large enough to read across a kitchen | Stage 5    |
| Pantry        | A new card kind that lists what is at home by shelf. The server fills it, as with groceries. Read and tick off only                                                                                                                                                                   | Stage 5    |
| Family        | A switch for who is eating tonight. It touches allergy checks and servings, so it needs its own short design first: where the choice is kept, what the Coach is told, and what a clash shows                                                                                          | Own design |
| Dish pictures | Swapping a dish by its photo, in Log food and Week plan. Also its own short design first: which recipes are offered, and that they pass the user's and the family's allergies                                                                                                         | Own design |

**Try again** is the old Coach's Regenerate with its rules: only on the newest reply, never for a photo or a
recipe search, and it doesn't use up a daily message.

**Free and Pro don't change.** Free replies still have no cards. Free people open the same Today, Plan,
Groceries, Pantry, Family and Progress from the menu, with today's limits (adding and editing family
members is Pro).

## 7. Every other screen

All of them are drawn in the mockup. The owner went through them group by group, accepted the recipe page, and asked for
changes that are in. The rest is approved with this document. **Today's functions all stay unless "Dropped" says so.** Limits, legal
wording, consent rules and Free/Pro gates stay exactly as the code has them.

**The frame.** The chat is home. Every page has a back button, its title and the **Coach button**, a pill at the bottom right
that returns to the chat knowing what you were looking at. There is no tab bar and no message line on pages.

| Screen                               | What changes                                                                                                                                                          | Dropped                                                | Needs the server |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------- |
| First screen                         | Its own screen: the logo, four dishes on a line you can pull, Apple, Google, email. Apple's own button, iPhone only                                                   | The photo                                              | No               |
| Sign in, make an account             | Two pages instead of one that switches. Each part ticks itself                                                                                                        | Typing the password twice; the eye button shows it     | No               |
| Two-step, new password               | Six large figures on the line; goes on by itself at the sixth                                                                                                         | Typing the new password twice                          | No               |
| Username, connect an account         | Says the username can't change later. Someone who only uses Google gets a button (missing today)                                                                      |                                                        | No               |
| Welcome                              | The same ten steps in the same order on one line. Goals and cooking open a part at a time                                                                             | The photo                                              | No               |
| Recipe                               | Full-width photo under round buttons, to the very top. One card, ingredients open. Plan it, what you have and add to groceries. Remix becomes "Make your own version" |                                                        | Check            |
| Plan                                 | Week and day on one screen. Drag or tap to move a meal to another day                                                                                                 | Changing the order of dishes inside a meal             | No               |
| Groceries                            | Fling to tick. One "Add to pantry" for the whole basket. Clear all has Undo                                                                                           |                                                        | Check            |
| Pantry                               | Foods to use soon stand on a shelf that sags                                                                                                                          |                                                        | No               |
| Receipts                             | Leave while it reads. Items it wasn't sure of come first                                                                                                              |                                                        | Yes, roaming     |
| Family                               | Allergies show in the list. Avatar colours                                                                                                                            |                                                        | Yes, one column  |
| Today                                | The hill replaces the ring. Change an amount, take something off, look back at past days. Say what you ate lives here                                                 | The totals ring and its flame, the rotating tips       | Check            |
| Drinks                               | One sheet instead of three steps, and it opens from Today                                                                                                             | The mic on your own drink                              | No               |
| Scanned before and saved             | Discard at once with Undo                                                                                                                                             | The separate details screen: it is the food page       | No               |
| A food                               | Amount is a slider, adding is a slide. One card                                                                                                                       |                                                        | No               |
| Camera                               | One camera with a strip to switch. Choose a photo you have, in every photo mode. Free hears about limits before taking the photo                                      | The confetti, the example card on each step            | No               |
| Photo of a meal, ingredients         | Switch what you want on the result. A new amount changes the numbers. "Use it" makes a swap                                                                           | The percentage for how sure it is; it says so in words | Check            |
| A menu                               | "Fits easily", "Fits", "Over today", with the number left. Log a dish or ask the Coach about it                                                                       | The grades                                             | Check            |
| Several things                       | Says each name as it goes                                                                                                                                             |                                                        | No               |
| Progress, weekly report              | The line leads; drag along it. A day with nothing logged is skipped, not shown as zero                                                                                |                                                        | No               |
| Goals                                | Starts from your last answers, shows the result before saving, Undo                                                                                                   |                                                        | No               |
| Food and allergies, recipes you love | Saves as you tap                                                                                                                                                      | The Save button                                        | No               |
| What the Coach knows                 | Moves into Settings: nothing in the new Coach reaches it today. Taking a note out has Undo                                                                            |                                                        | Check            |
| Settings and account                 | Takes in light and dark, your photo and family planning. Colour, changing your name, removing your photo                                                              | The Profile screen, testers' switches                  | Check            |
| Pro                                  | What Free and Pro each get, from `TIER_FEATURES`                                                                                                                      | The five sales lines                                   | No               |

"Check" means the mockup shows something the app may not be able to do yet. The plan for that group starts by checking, and
says so before any screen is built.

**Safety words.** The allergy screens say what a food lists. They never say "safe" and never promise protection.

**Before building the sign-in and welcome group:** compare every consent and health line with the app's exact text, and change
none of it.

## 8. Build order

Small PRs, each with a failing test first and one review pass. Each stage gets its own plan, written when the stage before it
is nearly done, so it matches the code as it is then.

| Stage                              | What                                                                                                                                                                                                                                                    | Plan                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **1. Colours, lettering and logo** | The seven sets, Familjen Grotesk, the colour choice, the logo, the icon and the opening                                                                                                                                                                 | `docs/superpowers/plans/2026-12-24-line-stage-1-colours-and-lettering.md`                                               |
| **2. Controls and motion**         | Springs, the press, solid switches, ticks and tabs, rolling numbers, the string slider, slide to log, the waiting line, `ExpandCard`. All in the Kit Gallery, then tried on both phones                                                                 | `docs/superpowers/plans/2026-12-25-line-stage-2-controls-and-motion.md`                                                 |
| **3. The chat**                    | Report and the row under replies **first, because launch needs it**. Then messages and waiting, the message line and mic (Lift, Bloom), the top row, the side menu, search and calendar, and jobs that go on when you leave                             | `docs/superpowers/plans/2026-12-27-line-stage-3-the-chat.md`; the pill and jobs that go on follow in their own plan, 3b |
| **4. The cards**                   | Recipe first, tried on both phones before the rest copy it. Then log food and the other save cards, groceries (Fling), week plan, Today and Progress, and everything else, composed cards included                                                      | later                                                                                                                   |
| **5. New mini apps**               | Cooking thread and fuse, pantry card. Family switches and dish pictures after their own short designs                                                                                                                                                   | later                                                                                                                   |
| **6. Other screens**               | In the mockup's groups: recipes; plan, groceries, pantry, family; Today and scanning; progress and settings; sign-in and welcome. `PageStack`, `GrowCard`, `DayHill`, `ScanHug`, `OfflineSag` and `WinLine` arrive with the first screen that uses them | one each                                                                                                                |

- Stage 1's colour steps reach phones together: between them, white words would sit on the lighter dark-mode orange.
- The icon and the opening wait for a new store build. The rest of stage 1 does not wait for them.
- In stage 2 nothing people see changes until both phones and the owner have said yes. Then buttons, fields and switches change
  everywhere at once.
- Report in the new Coach doesn't depend on the new look. If launch comes first, it is built by itself.
- Each stage can go to the owner's phone by itself.

**Where each part arrives**

| Stage | Parts                                                                                                                                                                                               |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `ColourPicker`; the colours of `Chip`                                                                                                                                                               |
| 2     | `Springs`, `LineShapes`, `Button`, `Tabs`, `Switch`, `Checkbox`, `Heart`, `Stepper`, `TextField`, `PortionSlider`, `SlideToLog`, `WaitingLine`, `ExpandCard`, `CardStates`; the keyboard focus ring |
| 3     | `MessageLine`, `SendLift`, `TalkBloom`, `Messages`, the pill of `WaitingLine`                                                                                                                       |
| 4     | `OneLine`, `SwipeList`; the stage 2 parts reach the Coach's cards                                                                                                                                   |
| 5     | `CookThread`, `TimerLine`                                                                                                                                                                           |
| 6     | `PageStack`, `GrowCard`, `DayHill`, `ScanHug`, `OfflineSag`, `WinLine`; the 16 gap beside back buttons, on each page as it is redrawn                                                               |

**With Phase 5.** Another session is finishing the Coach's composed cards. Stage 1 changes the cards' colours and lettering only, and stage 2 leaves their files alone; only the buttons inside them press differently. Stage 4
starts from whatever is merged by then.

**Rulings.** This document's PR also updates `docs/OWNER_RULINGS.md`, `DESIGN.md` and `PRODUCT.md`.

## 9. Testing

- **Unit:** contrast for all sets; the saved colour, including an unknown value; which part is open;
  the row's words for every kind of save card, and that a card whose row can't name everything arrives open; the text at the top for under, over and no goal.
- **Screens:** iOS Simulator and Android, light and dark, largest text and Reduce Motion, in orange and
  lemon (the hardest set, with dark text on its fill). The other five get the Kit Gallery and the chat.
- **Motion:** every gesture's limits are tested as plain sums (how far, how fast, what it snaps to). A test for each part proves
  the tap that does the same as the drag, and that Reduce Motion skips the travel.
- **Phones:** sliders and flings inside a scrolling chat, the line's drawing on the Samsung without dropped frames, the menu's finger slide against Android's back swipe, one
  VoiceOver and one TalkBack round, and dropped frames while a card opens in a long chat (the open check
  L18 in `todos/P3-2026-12-24-coach-v2-phone-checks.md`).

The mockups have only been tried in a desktop browser. That is why stage 2 ends with the
parts on both phones, and why the recipe card goes there before the other cards copy it.

## 10. What needs the owner

- **Approval of this document,** then of the plan made from it.
- **App updates, and the new store build** for the icon and the opening: the owner runs these. The build's merge waits for
  the owner's word, because phones without the new build stop getting updates.
- **One production database change** for avatar colours, in stage 6: the owner applies it.
- **Paid AI:** the pantry card (stage 5) teaches the Coach about a new card. Testing that costs money, so it waits for a quote
  and an OK.
- **App Store pictures** if they should match the new look. Not in this design.

## Calls to check

1. Colours first, then the Coach, then new mini apps, then other screens.
2. "1,170 left" at the top replaces the Today line above the message box.
3. Search and the calendar open from the menu, not the top of the chat.
4. A card arrives open when its row can't show everything Save would do.
5. Make opens the big step view; the small timer card stays docked above the message line.
6. The new lettering is used in the whole app, not only the chat.
7. The colour choice is saved on each phone, not in the account.
8. Main buttons are black (white in dark) on every screen, not in the chosen colour.
9. Family switches and dish pictures wait for their own short designs, because they touch allergies.
10. The logo stays orange whatever colour you pick, so it matches the icon.
11. The opening plays only on a cold start. It holds the app back about a second and a quarter, even when the app is ready.
12. Only logging food is a slide. Everything else you save is a button.
13. The controls are built and tried on both phones before the chat uses them.
14. Tapping the log handle twice logs too, for anyone who can't slide.
15. The icon and opening raise the runtime version. After that merge, today's iPhone and Samsung apps get no more updates until
    the new build is installed.
16. Avatar colours wait for the family screen, and need one new column in the production database.

## Not settled

These don't hold up stages 1 to 5. Each is asked when its screen comes up.

- Where the old Home's "For you" recipes, picked recipes and recent shortcuts go, and the recipe chat behind Remix.
- "Pro" (mockup) or "Premium" (app today).
- Family editing and planning past seven days are Pro today. The ruling of 2026-12-22 says Free gets anything that makes no
  AI call.
- One password box instead of two.
- Sound. Nothing makes a sound until the owner says so.

## Left to the builder

File layout, how the set is merged into the theme, exact spring numbers (tune in `kit-motion.ts`), the
order of the parts inside a save card, and how the guard test finds fixed colours.
