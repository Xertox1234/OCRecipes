# Line: the parts, with their numbers and limits

The rules for each part of the Line redesign, copied from the design system page so they sit beside the code.
The page has a working version of each: https://claude.ai/artifact/EwE9VKv8SavCxvySHS5ffa. Why and when:
`docs/superpowers/specs/2026-12-24-line-redesign-design.md`.

Sizes are points. Springs and haptics are names from `client/constants/kit-motion.ts`. Notes about "this preview" are left out.

## Whole path

### OneLine

The whole system in one go: the line under your question draws what the Coach is doing, becomes the card, then the slider, then the tick.

- **Use it for** the main path only: ask, wait, card, amount, log. Elsewhere the line does one job at a time.
- **One line on screen.** It never splits or doubles. If two things are happening, the older one goes into the pill (see WaitingLine).
- **Words step aside** while the line crosses them, and come back once it lands.
- **Springs:** the line follows with `settle`; the picture grows with `morph`.
- **Reduce Motion:** each step simply appears.

### LineShapes

The drawings the line can make. Each is one stroke with the same 96 points, so any drawing can turn into any other.

- Colour is `control`. Width 2.4 to 4 on a big drawing; round ends and corners.
- While working, the drawing is at 30% with a full-strength piece running along it. When finished, it is solid.
- A new drawing must be one stroke, recognisable at 40 by 25, and mean one thing. Jar is the pantry, basket is shopping or choosing, pan is cooking, bowl is serving, tick is done.

### Springs

Everything moves with one of these four, and nothing overshoots except the slider line.

- `snappy`, `settle` and `morph` are already in `client/constants/kit-motion.ts` with these numbers. `string` is new.
- **`celebrate` retires.** It bounces, and the choice was calm everywhere. A win uses WinLine instead.
- Always pass `mass`. A finger can grab anything mid-move, and a throw keeps its speed.
- **Reduce Motion:** changes are instant. Sizes, colours, numbers and words still change.

### WaitingLine

Waiting for the Coach. The line draws what is really happening, and the job follows you if you leave.

- Tap the question, then go to another page: the work shrinks into a pill at the top. When it's done, the pill says so and opens the result.
- Words come from what the server reports ("Checking your pantry"). If it reports nothing, say "Thinking" with a plain running line. Never invent progress.
- Pages make room for the pill; it never covers anything. It is `text` colour with `backgroundRoot` words, and its little line uses the `control` of the opposite theme so it shows.
- The job must keep going when its screen closes. Photo reading and receipts stop today and need fixing first.
- Fails: the line goes slack (OfflineSag) with the reason and Try again.
- **Reduce Motion:** the drawing stays still and only the words change.

### WinLine

Something worth marking. One line draws a pan, then a bowl, then a tick.

- For rare things only: a week of dinners, a first cookbook. At most once a day.
- Say the fact ("Five dinners cooked this week"), not praise for eating less.
- No confetti and no bounce. Haptic `success` on the tick. It never blocks a tap.
- **Reduce Motion:** the finished tick.

### OfflineSag

Offline or something broke. The line goes slack; pull it tight to try again.

- Say what happened and what still works: "You're offline. Your list still works. Nothing is lost."
- "Try again" is always there as a button too. Pulling is a nicety.
- It mends itself when the signal returns, without being asked.
- When the retry fails, it sags again and stays calm. No red, no shaking.

## Everyday controls

### Button

Solid and plain. The main button is `text` colour with `backgroundRoot` words, whatever colour the user picked.

- **Main:** one per card or screen: Make, Save, Continue. **Quiet:** `backgroundSecondary`, for everything beside it. **Accent:** only for talking and sending. **Delete:** `errorSolid`, and always followed by Undo or a question.
- **Text only** (a suggestion): `link`, 16, still 44 tall.
- 48 tall, radius 14, words 14/600. The words say what will happen.
- **Pressed:** sinks to 94% and tips toward the thumb, `snappy`, haptic `tap`. Reduce Motion dims it instead.
- **Busy:** keep the words ("Saving") and run the short line beside them. Never a spinner. **Disabled:** 40%.
- Logging food uses SlideToLog, not a button.

### Chip

Filters and choices where several can be on.

- Off: `backgroundSecondary` with `text`. On: filled `accentSolid` with `onAccent`, never just tinted. 44 tall, words 14/600.
- Colour changes at the tap; nothing travels. Haptic `detent`.

### Tabs

Two to four choices where one is always on: Breakfast, Lunch, Dinner.

- A solid `control` block slides behind the words; its front edge leaves first, so it stretches toward your choice. Words on it are `onControl`.
- 50 tall, words 16. More than four choices: use Chip in a scrolling row.
- For moving between pages, use PageStack, which has the thin line instead.

### Switch

For a setting that takes effect at once. Solid track, round knob.

- Off is `controlOff`, on is `control`, knob is `onControl`. 60 by 34, inside a 44 tall row that is all tappable.
- The knob stretches under the thumb and slides with `settle`. Haptic `confirm` on, `tap` off.
- If saving fails, it slides back and says why.

### Checkbox

A circle that fills and ticks. For anything you mark as done in a list.

- Empty ring in `textSecondary`; filled `control` with an `onControl` tick that draws itself. The words fade to `textSecondary`, with no line through them.
- The whole row is the target. Haptic `confirm`. In shopping lists a swipe does the same (SwipeList).

### Heart

Saving a recipe to favourites. The heart fills from its middle.

- Outline in `textSecondary`, then solid `control`. `morph`, no overshoot. Haptic `success`.
- It fills at the tap and empties again, with words, if saving fails.

### Stepper

For small whole numbers: people, eggs, packets. Use PortionSlider for amounts.

- The number rolls. Each button is 44 wide.
- At the end of its range it doesn't grey out: the whole control tips a little and gives two short taps, so you feel the wall.
- Screen readers get one adjustable control ("People, 3").

### TextField

For forms outside the chat: sign-in, recipe editing, profile. The chat has its own MessageLine.

- The name sits above and never disappears. 52 tall, radius 14, words 16, outline `controlOff`.
- **Typing:** outline turns `control`, 2.5 thick. **Wrong:** `error` outline, a warning sign, and words that say how to fix it. Keep what they typed.
- No movement while typing. The field must stay above the keyboard.

### ColourPicker

Seven round swatches on Profile, right under Appearance. One tap recolours the whole app at once.

- Orange is the start. The choice is saved on the phone; an unknown saved value falls back to orange.
- Each swatch shows `accentSolid` with the mic in `onAccent`. The chosen one has a ring in `text`, and its name is written underneath.
- It is a radio group to a screen reader. Haptic: `detent`.
- **Lemon and all black have words in the text colour**, so colour alone can't say "tap me" there: outline suggestions, underline links inside a sentence.
- Errors, allergy badges, protein, carbs, fat, calories and food photos never change with it.

## Food

### PortionSlider

How much you ate. The line bends to your thumb, and shivers once when you let go.

- Filled part `control`, the rest `controlOff` (`border` is too faint to show where the line ends), handle `backgroundRoot` with a `control` ring. The dots hop as you pass them.
- Drag anywhere along it: the handle comes to the thumb. Quarter steps, half to double, as now (`PORTION_STEPS`).
- The photo grows and the numbers roll as you move. Haptic `detent` per step, at most every 40 ms.
- Springs: handle `snappy`, the bend `string`.
- Screen readers: adjustable, and it says "One and a half servings", not 1.5.
- **Reduce Motion:** it still follows the thumb, but doesn't shiver.

### SlideToLog

Logging food. Throw the handle to the right; slide it back to undo.

- Only for logging food, because that changes your day. Save and Make stay buttons.
- Letting go past halfway, or a quick flick, finishes it. Anything less slides home. A plain tap nudges the handle to show how it works.
- The arrow becomes a tick, "1,170 left" rolls down. Haptic `success`.
- **A second tap logs.** The first one nudges the handle and says "Tap again to log" for 3 seconds.
- **Must also work without sliding:** a double tap with a screen reader, Switch Control or a keyboard logs it straight away.
- If it fails, the handle slides back and the card says "Nothing changed".

### SwipeList

Lists you clear: shopping, pantry. Fling a row to the right to tick it off.

- "Got it" grows behind the row. Past 100 it pops with a haptic, so you know before you let go.
- **Always keep the Checkbox too,** and Undo. A swipe can't be the only way.
- Swipe left is not used, so nobody deletes something by accident.

### CookThread

Following a recipe with messy hands. The steps hang on one line; drag up and down, or tap one.

- The step you're on is 24/600. The rest are smaller, in `textSecondary`. It must read from across a kitchen.
- The screen stays on. A step with a time offers a TimerLine.
- `settle`, haptic `detent` per step, `success` on the last. The Coach reads each step aloud if asked.

### TimerLine

A cooking timer. Pull the end of the line for more time; it burns back as time passes.

- Up to an hour.
- Haptic `detent` per minute while pulling, `success` and a notification at the end. The app must notify even when closed.
- When docked above the message line it shrinks to a straight line with the minutes beside it.
- **Reduce Motion:** the line still shortens once a second; the glow stops.

### ScanHug

Scanning. The frame grabs the barcode the moment it sees it, ticks, then becomes the card.

- Over the camera the line is a lighter orange so it shows on dark; use the chosen set's dark `control`.
- Haptic `confirm` on the grab, `success` on the card. From grab to card stays under 1.5 seconds, and never waits if the answer is ready.
- Not found: the frame opens again and says "Not in our list yet", with "Type it in".

### DayHill

Your day as one line over a hill. Meals land on it as you log them; drag the handle to look back.

- The filled part is what you've eaten against your goal. The number is what's left, and rolls.
- Food photos sit on the line where they were eaten.
- Dragging back shows what was left "After lunch". Let go and it returns to now.
- Over the goal, the line is simply full and the words say "120 over". Never red, never a warning.
- The hill's shape is only decoration: it doesn't mean "good" or "bad" parts of the day.

## Chat

### MessageLine

The bottom of the chat: "Say or type anything", scan, and the mic. Type, and the mic turns into send.

- No box around it. The mic is 60, `accentSolid` with `onAccent`; scan is a plain 44 icon.
- The mic's icon rolls to the arrow with `snappy`. Clear the words and it rolls back.
- It stays above the keyboard, grows to five lines, then scrolls.

### SendLift

Sending: your words lift out of the line and become the message.

- The words themselves travel, turning from `text` to `link`. No copy, no fade. `morph`, haptic `confirm`.
- They must land exactly where the message sits, so nothing jumps.
- Sending again before the first lands is fine: the first finishes at once.
- **Reduce Motion:** the message just appears.

### TalkBloom

Hold to talk. The mic swells with your voice and your words appear above it.

- Hold to talk, let go to send. Slide left past 96 to throw it away: the mic turns `text` colour first, as a warning.
- Slide up past 64 to lock it and talk hands-free, as now.
- The bloom follows the real loudness, in `control` at 16% and 28%.
- Haptic `confirm` at the start, `warning` when it is about to be thrown away.
- Nothing heard: "Didn't catch that. Try again.", as now, and the mic is ready again.
- Screen readers: tap to start, tap to stop. **Reduce Motion:** a still ring while listening.

### Messages

No bubbles. Yours are on the right in `link`; the Coach's are on the left in `text`.

- The newest reply is 18. When another arrives it shrinks to 14 in `textSecondary`.
- A long reply: first sentence 18, the rest 16.
- **Not sent:** your words stay, in `textSecondary`, with the reason and Try again.
- No avatar and no sparkle. Report, thumbs and read aloud sit under the newest reply.

## Cards and pages

### ExpandCard

Every Coach card. It arrives as one row; tap for its parts, one open at a time.

- Row: title 16/600, second line 14, a 60 round picture. Outline `border`, radius 16, no shadow.
- Buttons sit under the card, open or closed: at most three, one of them main.
- **The exception is a card that saves something.** Its Save only appears once everything it saves can be seen. If it removes something, or changes goals, allergies, family or reminders, it arrives open.
- Rows land one after another with `settle`, 34 ms apart. The chat keeps the card in view as it grows.
- Screen readers hear "expanded" or "collapsed", and focus moves into the part.
- To see the whole recipe on its own page, use GrowCard.

### CardStates

What a card looks like when it isn't simply ready.

- **Loading:** still grey lines, only in the part that is loading. The row and the other parts keep working.
- **Failed part:** "This didn't load. Try again", inside that part.
- **Logged or saved:** folds to one line with a tick and Undo, for as long as Undo works today.
- **Couldn't save:** the card stays, with today's exact words. "Nothing changed" and "Can't tell if that saved" mean different things; keep both.
- **Offline:** what is there stays readable. Buttons that need the network say so when tapped.

### GrowCard

Opening something fully: the card itself becomes the page, and you pull it down to put it back.

- Use for a full recipe, the full week and cook mode. For a quick look inside the chat, use ExpandCard.
- The picture leads; the words arrive after it. `morph`, haptic `confirm`.
- Pulling down follows the thumb. Past 130, or with a flick, it goes home; otherwise it springs back open.
- Also needs a close button and Android's back. Scroll the page first; only pull when it is at the top.
- **Reduce Motion:** a 200 ms fade.

### PageStack

Moving between pages. The next one slides over as the old one steps back.

- It follows the finger from the first pixel; letting go past halfway, or a flick, finishes it.
- The page behind shrinks to 90% and fades to 30%. The thin line under the page names stretches from one to the next.
- `settle`, haptic `detent` when the page changes. Tapping a name does the same.
- Leave the left edge to the system's back swipe. **Reduce Motion:** a 200 ms fade.
