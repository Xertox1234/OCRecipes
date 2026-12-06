# Web design record

The direction is the owner-approved mockup (design canvas "OCRecipes web", boards `Main`,
`Landing-Phone` and their dark wrappers) and the phone app's theme. The owner ruled "keep the
current design" (2026-10-29), so nothing here is a new identity: tokens in `src/styles/site.css`
are the web copy of `client/constants/theme.ts`.

Spec: `docs/superpowers/specs/2026-12-02-web-landing-page-design.md`.

## Landing page and Cookbooks placeholder (2026-12-02)

### What people touch

| Thing                       | How it shows the direction                                                    |
| --------------------------- | ----------------------------------------------------------------------------- |
| Main button ("Get the App") | Terracotta fill (`--accent-solid`), darker on hover, 2 % smaller on press     |
| Text links                  | Terracotta, underlined where they stand alone in body text                    |
| Keyboard focus              | One 2 px ring in `--focus-ring`, 3 px clear of the element, on every link     |
| "Recipe changed" card       | A picture of the studio's notice (`role="img"`); its two choices are not live |
| Store line                  | Plain text until the store listings exist                                     |

Nothing on these pages loads, fails or submits: there is no form, no data call and no script.

### Moments

| Moment        | How often           | What it means                         | Budget                                 |
| ------------- | ------------------- | ------------------------------------- | -------------------------------------- |
| Hero clip     | Once per visit      | A phone recipe becomes a printed page | The one bold moment: 5–6 s, plays once |
| Button press  | A few times a visit | "You pressed it"                      | 150 ms, no overshoot                   |
| Anchor scroll | A few times a visit | Moving to a section                   | Browser smooth scroll                  |

### Motion

| Element   | Trigger   | What changes          | Timing      | Reduced motion                     |
| --------- | --------- | --------------------- | ----------- | ---------------------------------- |
| Hero clip | Page load | Video over the still  | Its own     | Not fetched; the still photo stays |
| Button    | Press     | Scale to 0.98, fill   | 150 ms ease | Fill change only, no scale         |
| Page      | Nav link  | Scroll to the section | Browser     | Jumps                              |

### States checked

Built preview, 2026-12-02 (`npm run build`, then `npm run preview`):

- 1440, 1024 and 821 px, light and dark: the clip of the matching theme plays once and ends on
  the open book. Text over the photo, measured on the still and on five frames of each clip
  (2nd-percentile pixel under each text block): lowest 7.8:1 in light, 9.4:1 in dark.
- 390 px, light and dark: the photo is a 280 px band, no clip is requested (light: 0 video
  requests counted in the page), nothing overflows sideways.
- Reduced motion at 1440 px: no clip is requested (0 video requests, against 1 in the same
  capture without reduced motion) and the still photo shows.
- A clip that does not autoplay paints nothing (`preload="none"` leaves it empty), so the still
  shows through.
- No request leaves the site: fonts, images and clips are all served from it.
- Keyboard: the focus ring was seen on the hero button over the photo at 1440 px (light). The
  band of page colour inside the ring was added after that capture and has not been looked at.

Not checked: Safari and Firefox; a real phone.

Known and left as the mockup has it: between 821 and about 1100 px wide the photo is cropped
from the right, so the book is mostly out of frame (at 1024 px only its right edge shows) while
the clip still plays. Raising the breakpoint would fix it; that is the owner's call.

## Sign-in pages (2026-12-03)

`/sign-in`, `/forgot-password`, `/account`. Spec:
`docs/superpowers/specs/2026-12-03-web-sign-in-design.md`. Same direction as above; the only
new token is `--error` (the app's error red, light and dark).

### What people touch

| Thing          | How it shows the direction                                                        |
| -------------- | --------------------------------------------------------------------------------- |
| Text field     | Real `<label>` above it; raised surface, 1 px border; the page's focus ring       |
| Main button    | The landing page's terracotta button, full width; dimmed while locked             |
| Quiet button   | Outline on the page colour ("Sign Out", "Send the link again")                    |
| Problem notice | `--error` text and border on a tint, `role="alert"`, directly above the button    |
| Other notice   | Plain text, `role="status"`                                                       |
| Small actions  | Underlined terracotta, as text links ("Send a new code", "Forgot your password?") |

Words are the app's own: "Sign In", "Sign Out", "Email or username". One message covers an
unknown account and a wrong password.

### Moments

| Moment          | How often             | What it means                 | Budget                                  |
| --------------- | --------------------- | ----------------------------- | --------------------------------------- |
| Typing          | Many times a minute   | —                             | Nothing moves                           |
| Sending a form  | Once or twice a visit | "We are checking"             | Button label changes and locks; no spin |
| A problem       | Now and then          | "That didn't work, and why"   | Appears in place above the button       |
| Code step       | Two-step accounts     | A new screen on the same page | Swaps in place; focus goes to its title |
| Signed in / out | Once a visit          | Done                          | The browser moves to the next page      |

### Motion

| Element | Trigger | What changes  | Timing      | Reduced motion  |
| ------- | ------- | ------------- | ----------- | --------------- |
| Field   | Focus   | Border colour | 150 ms ease | Changes at once |

Nothing else is added: steps and notices swap in place with no travel, and the button press is
the landing page's.

### States checked

Dev server against this branch's API, built-in browser (Chromium), 2026-12-03:

- Real, with the local demo account: wrong password (one shared message, stays on the page);
  sign in → `/account`; `next=//evil.example` and `next=/.//evil.example` ignored (the second also with no click, for someone already signed in), `next=/privacy` followed; script on the
  page sees no cookie and nothing in storage; `/sign-in` while signed in moves on; sign out →
  `/sign-in`, and the API then answers 401; `/account` while signed out → `/sign-in`.
- Real: forgot password with an address that has no account (same "if an account uses…" line),
  a too-short new password (stopped on the page, no request), a wrong code (the API's 400 shown).
- Simulated replies (the page's `fetch` was swapped): "confirm your email" with its
  send-the-link-again form, and the two-step code screen (focus lands on its heading, the
  password field is gone).
  "Send the link again" was pressed twice: after a failed send the form and the typed email are
  still there with the problem shown; after a good one the neutral "if that account needs
  confirming" line shows.
- 1024 px dark and 375 px light: nothing overflows sideways; the focus ring shows on a field.

Not checked: Safari and Firefox; a real phone; a real two-step sign-in and a completed password
reset in the browser; the production cookie over HTTPS (step W1c).

## Meal plan, slice S1: read-only (2026-12-05)

`/meal-plan`. Spec: `docs/superpowers/specs/2026-12-02-web-meal-planner-design.md`. Same
direction as above. New tokens, all copied from the app's theme: `--background-tertiary`,
`--focus-fill`, and the four nutrition accents (`--calorie-accent`, `--protein-accent`,
`--carbs-accent`, `--fat-accent`), light and dark.

S1 only reads. A control that a later slice makes work is **not drawn** yet, so nothing on the
page looks pressable and does nothing: empty cells have no "+", sections have no "Add" row, a
meal has no Confirm, Who's it for?, View recipe, Remove or Change. "Eaten" shows as a state.

### What people touch

| Thing          | How it shows the direction                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| App header     | Wordmark; tabs Meal Plan · Cookbooks (the current one a filled terracotta pill); Account on the right |
| Day switcher   | Two arrow buttons around the date range; under it "6 of 16 planned"                                   |
| Next arrow off | `aria-disabled`, dimmed, still focusable; the reason is a line of text beside it                      |
| Audience chips | All · Me · each profile, as toggle buttons; only with family planning on and a profile                |
| Day header     | A button; the chosen day gets a terracotta outline                                                    |
| Planned cell   | A button: photo with the title on a dark band, or the title on a tinted cell; "+1" for more items     |
| Empty cell     | A dashed outline, not a button                                                                        |
| Pane row       | A button with title, who it is for, allergen lines and the macro line; an eaten row is green          |
| Calorie ring   | Planned calories against the goal, with the three macro figures in the app's accent colours           |

### Moments

| Moment             | How often           | What it means         | Budget                                                   |
| ------------------ | ------------------- | --------------------- | -------------------------------------------------------- |
| Picking a day/meal | Many times a visit  | "Show me that one"    | Outline moves at once; the pane fades in 150 ms          |
| Stepping four days | A few times a visit | New days              | Grid swaps in place; grey blocks while loading           |
| Changing the chips | Now and then        | "Just this person"    | The grid shows only that person's meals; nothing travels |
| Load failed        | Rare                | "We couldn't load it" | A card in place of the grid, with Try Again              |

No signature moment in S1: nothing is completed on this page yet.

### Motion

| Element    | Trigger         | What changes | Timing      | Reduced motion  |
| ---------- | --------------- | ------------ | ----------- | --------------- |
| Pane body  | Day/meal change | Opacity      | 150 ms ease | Changes at once |
| Photo cell | Hover, press    | Opacity      | 150 ms ease | Changes at once |

### States checked

Dev server against this branch's API, built-in browser (Chromium), local demo account and its
existing plan, 2026-12-05:

- Signed out: `/meal-plan/` goes to `/sign-in` (the bare page is where a sign-in lands anyway; an
  address with a day keeps it as `?next=`) and comes back after sign-in.
- Grid with planned and empty cells, the kcal row, the planned count; chips All / Me / a profile;
  day pane with ring and sections; meal pane with "Also for dinner".
- Keyboard and focus: choosing a day or meal moves focus to the pane heading; Escape in a meal
  goes back to the day and puts focus back on the cell; the browser's Back restores the meal.
- The forward limit on the premium plan (90 days): arrow off, reason shown.
- Simulated (the page's `fetch` was swapped): the meal-plan call failing (card with Try Again,
  then recovery), and a meal marked eaten (green row with the tick).
- A photo cell, with a stand-in picture: local recipe photos are relative paths, which the page
  never shows (see the README).
- Dark and light; 375 px: the page does not scroll sideways, the grid scrolls inside its own box,
  the pane sits under it.
- Home page: "Sign In" and "Open Meal Plan" in the header and hero; two header rows at 375 px.

Not checked: real recipe photos from `img.ocrecipes.com` and a real account's plan (production,
the owner's sign-in); the free plan's 7-day limit in the browser (unit-tested); Safari and
Firefox; a real phone; a screen reader; reduced motion in the browser.

## Meal plan, slice S2: confirm, who it's for, remove (2026-12-05)

Same direction and tokens; nothing new but `--error` on Remove. A meal can now be confirmed as
eaten, given to someone else, or removed. Add and Change are still not drawn (S3–S5).

### What people touch

| Thing            | How it shows the direction                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| Confirm as eaten | The pane's one filled terracotta button. Once eaten it gives way to the green "Eaten" line                         |
| Row circle       | In the day pane, a 44 px circle button beside each meal that can be confirmed; the row turns green with a tick     |
| Who's it for?    | A quiet button that opens Everyone · Just me · each profile in place (the grid's chip style); only with a family   |
| Remove           | A quiet button with red words, pushed to the far side, away from the two used far more often                       |
| A failed change  | One red line under the buttons (or under the row), in plain words; the change is undone on screen                  |
| Free plan        | Confirm is drawn in a meal's pane and opens a line saying to upgrade in the phone app; the row circle is not drawn |

### Moments

| Moment           | How often         | What it means       | Budget                                                                 |
| ---------------- | ----------------- | ------------------- | ---------------------------------------------------------------------- |
| Confirm as eaten | A few times a day | "I ate this"        | Shows at once (before the server answers): green row, tick. No travel  |
| Who's it for?    | Now and then      | "This one is Ivy's" | The label and the grid badge change at once; the chooser closes        |
| Remove           | Now and then      | "Not this"          | The meal leaves the grid at once; the pane shows its day (150 ms fade) |
| A change refused | Rare              | "That didn't stick" | The meal comes back as it was, with the reason beside the control      |

No confirmation step before Remove, as on the phone: it is one meal, and the plan is easy to
refill. No signature moment: marking a meal eaten happens several times a day, so it stays quiet.

### Motion

Nothing new moves. The pane's existing 150 ms fade plays when Remove swaps the meal for its day;
under reduced motion it changes at once.

### States checked

Dev server against this branch's API, built-in browser (Chromium), local demo account (premium,
one family profile) with four meals added for the test, 2026-12-05:

- Who's it for?: opens, marks the current choice, the label changes at once and stays after the
  server's answer; focus returns to the button; a screen reader is told.
- Confirm from the pane and from a row's circle: "Eaten" at once; focus moves to something that
  stays (the heading, the row). A family profile's meal gets no Confirm and no circle.
- An eaten meal moved to a profile: refused, undone, "already marked as eaten" under the buttons.
- Remove: the pane shows the day, focus on its heading, the address drops the meal without a new
  history entry.
- API stopped, then Remove: the meal stays, "We couldn't reach OCRecipes" shows. This found that
  a failed re-read used to replace the whole plan with "couldn't load"; that card now shows only
  when there is nothing loaded.
- 375 px: no sideways scroll; every new button is 44 px tall.

Not checked in a browser: the free plan's upgrade line (the local account is premium; the rule is
unit-tested), light theme for the new controls, a screen reader, Safari and Firefox.

## Meal plan, slice S3: add a meal from your recipes (2026-12-05)

Same direction and tokens; nothing new. An empty cell and each section of the day pane can now
add a meal, picked from the person's saved recipes. Simple Entry, Suggest and Import are still
not drawn (S4 and later), so the pane shows the recipes straight away instead of a one-row menu.

### What people touch

| Thing          | How it shows the direction                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| Empty cell     | The dashed cell is now a button with a quiet "+"; the open one takes the terracotta outline and tint               |
| Add … item     | Under each meal of the day pane, a quiet terracotta text row with a "+", as on the phone's day screen              |
| Who's it for?  | The grid's chip style, shown open (it is the first decision); only with a family. Starts where the phone starts    |
| Search         | One 44 px field over the list; it filters the titles already loaded                                                |
| Recipe row     | The day pane's row with a 44 px photo (or a blank tile), the title, "420 kcal · 35 min". The whole row is the pick |
| Allergy check  | Takes the list's place: the recipe, each clash in the clash colour, **Add anyway** (filled) and Cancel             |
| A failed add   | One red line above the list, in plain words; the list stays as it was                                              |
| Past the limit | No "+" and no Add rows on a day past 7 (free) or 90 (premium) days; the day pane says why                          |

### Moments

| Moment         | How often           | What it means         | Budget                                                                    |
| -------------- | ------------------- | --------------------- | ------------------------------------------------------------------------- |
| Open the pane  | Several per session | "Something goes here" | The pane's 150 ms fade; the cell takes its outline at once                |
| Type to search | Many times a minute | "Find it"             | The list narrows on each key; nothing moves or fades                      |
| Pick a recipe  | Several per session | "This one"            | The row says "Adding…", the rest dim; then the pane shows the new meal    |
| Allergy check  | Rare                | "Wait: Ivy and nuts"  | The question replaces the list and takes focus; no shake, no colour flash |
| An add refused | Rare                | "That didn't stick"   | The reason above the list; nothing was drawn early, so nothing is undone  |

The new meal is not drawn before the server answers (it has no id until then), unlike the S2
changes. The pick stays busy until the meals have been read again, so the pane opens the new meal
in one step. No signature moment: adding is routine.

### Motion

Nothing new moves. Under reduced motion the pane changes at once, as before.

### States checked

Dev server against this branch's API, built-in browser (Chromium), local demo account (premium,
one family profile allergic to tree nuts, nine saved recipes), 2026-12-05, dark and light:

- "+" on an empty cell: the add pane opens, focus on its heading, the address names the slot.
- Search "oat": one row, "1 recipe found" told to a screen reader.
- Pick a recipe with no ingredients, for everyone: added; the pane shows the new meal, focus on
  its heading; "Allergens not checked" is said and shown.
- Pick a recipe with pine nuts, for everyone: the allergy check names Ivy and takes focus; Escape
  and Cancel go back to the list; "Add anyway" adds it and the meal shows its clash line.
- Add for Ivy while the grid shows "Me": the pane still opens the new meal.
- Escape in the add pane: back to the grid, focus on the cell. In a search box that holds text
  it empties the box first.
- A typed address 91 days ahead: the day shows with "You can plan up to 90 days ahead", no "+" in
  that column, no Add rows. Day 90 opens the add pane.
- API stopped, then a pick: "We couldn't reach OCRecipes" (this found the line sat under the
  list, out of sight; it is now above it). The rows unlock.
- 375 px: no sideways scroll; rows 66 px, the field 44 px.

Not checked in a browser: more than 50 saved recipes (the "newest 50" line; covered by a unit
test), no saved recipes, a recipe deleted on the phone between the list and the pick (404 text;
unit test), the free plan, a screen reader, Safari and Firefox, real photos (local photos are
relative paths and show the blank tile).

## Meal plan, slice S4: Simple Entry and Suggest a meal (2026-12-05)

Same direction and tokens; nothing new. The add pane gains the phone's menu: two rows above the
saved recipes, each opening its flow inside the pane.

### What people touch

| Thing            | How it shows the direction                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| Menu row         | The day pane's row, 56 px, a title, one quiet line saying what it does, a chevron                                |
| Flow header      | The flow's name and a quiet terracotta "Other ways to add" back link                                             |
| Dish name        | One 44 px field with its label above; it takes focus when the flow opens, Enter estimates                        |
| Food row         | Name, "2 large · 100 g · 193 kcal", and two round 44 px buttons; the minus becomes "×" when the next tap removes |
| Drink and side   | Small outline chips ("+ Coffee") and a "Something else" field; a chip says "Adding…" while its estimate is out   |
| Total            | The one large number of the flow: kcal per serving, with the macro line under it                                 |
| Servings         | The same round buttons around a number                                                                           |
| Suggestion       | A row with a bold title, one line about the dish, "480 kcal · 30 min · Medium". The whole row is the pick        |
| Upgrade          | One quiet line under the menu rows; no request is sent                                                           |
| A failed request | Estimate: one red line under the field. Suggest: the pane's error card with Try Again                            |

### Moments

| Moment           | How often           | What it means     | Budget                                                                 |
| ---------------- | ------------------- | ----------------- | ---------------------------------------------------------------------- |
| Open a flow      | A few per session   | "This way"        | The body swaps at once; focus moves to the field or the flow's heading |
| Estimate         | A few per session   | "Count it for me" | The button says "Estimating…"; the foods replace the field in one step |
| Change an amount | Many times a minute | "More, less"      | The row's line and the total change in place; nothing moves or fades   |
| Add a side       | A few per session   | "And a coffee"    | The chip says "Adding…"; the new row appears at the end of the list    |
| Suggest          | Rare (ten a day)    | "Give me ideas"   | Three grey blocks and a line saying what is happening, then the rows   |
| Pick or add      | A few per session   | "This one"        | "Adding…" on what was pressed; then the pane shows the new meal        |

No signature moment: adding is routine. Amount changes are the most-seen moment and have no
motion at all; a screen reader hears the new amount.

### Motion

Nothing new moves. Under reduced motion the pane changes at once, as before.

### States checked

Dev server against this branch's API, built-in browser (Chromium), local demo account (premium,
one family profile allergic to tree nuts), 2026-12-05, dark theme. **The AI answers came from a
local stand-in, not a model, and pictures were switched off: nothing was spent.** The routes, the
nutrition lookups and the saves were the real ones.

- The menu shows both rows above the saved recipes.
- Suggest a meal: three rows and "9 new suggestions left today"; picking one adds it and opens
  the new meal.
- Simple Entry: the field has focus on opening (found and fixed: it was on the heading, so typing
  went nowhere); Enter estimates; plus, minus and "×" change the rows and the total; "water" in
  "Something else" adds a row; two servings; Add opens the new meal with 2 × the total and
  "Allergens not checked", said and shown.
- An estimate the stand-in refused: "We couldn't estimate that. Try a simpler description." under
  the field; the text stays.
- Escape in a flow: back to the menu, focus on the pane's heading, the address unchanged.
  With an estimate on screen Escape stays in the flow, and a failed add's reason shows beside
  the Add button, not above the flow (both seen later the same day).
- A suggestion that clashes with the profile's allergy stops at "Allergy check"; "Add anyway"
  adds it and the cell carries the warning mark (seen later the same day).
- 375 px: no sideways scroll in the review step.

Not checked in a browser: a real model's answers, the free plan's upgrade line, AI sharing
switched off, the day's limit, light theme for the new controls, a screen reader, Safari and
Firefox.

## Meal plan, slice S5: Change this meal (2026-12-05)

Same direction and tokens; no new control. A planned meal gains one quiet button, and the add
pane serves a second purpose.

### What people touch

| Thing              | How it shows the direction                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| "Change this meal" | A quiet small button beside "Who's it for?", before Remove. Not drawn for an eaten meal                 |
| The change pane    | The add pane under "Change Dinner · Sun, Dec 6": a line naming the dish it is now, then the same rows   |
| Back link          | The meal's title in place of the day                                                                    |
| Servings           | No control. One quiet line when the meal has more than one serving: "This meal stays at 2 servings…"    |
| Words              | "Changing…", "Change anyway", "Change dinner to this", "Other ways to change"; the shapes are the add's |
| A failed change    | One red line where the add's would be; the picked row is free again                                     |

### Moments

| Moment          | How often         | What it means    | Budget                                                             |
| --------------- | ----------------- | ---------------- | ------------------------------------------------------------------ |
| Open the change | A few per session | "Something else" | The pane's short fade; focus on the heading                        |
| Pick            | A few per session | "This instead"   | "Changing…" on what was pressed; then the meal, with the new dish  |
| Back out        | A few per session | "Never mind"     | Escape or the back link: one level at a time, focus on the heading |

No signature moment and nothing new moves. Under reduced motion the pane changes at once.

### States checked

Dev server against this branch's API, built-in browser (Chromium), local demo account (premium,
one family profile allergic to tree nuts), 2026-12-05, dark theme. The AI answers came from the
local stand-in and pictures were switched off: nothing was spent.

- A dinner planned for the profile, 2 servings: "Change this meal" opens the change pane with
  focus on its heading and "This meal stays at 2 servings on the plan."
- Suggest a meal, a pick with almonds: "Allergy check … Contains tree nuts — Ivy … Change the
  meal to it anyway?"; "Change anyway" changes it. The meal keeps its address, the profile and
  2 × the numbers; the clash line shows; a screen reader hears "Changed to …".
- A saved recipe with no ingredients: changed, with "Allergens not checked" said and shown. The
  meal's own recipe is not in the list.
- Simple Entry in a change: no servings control; the button reads "Change dinner to this".
- Escape: with an estimate on screen it stays; from the ways of changing it goes back to the
  meal; from the meal to the day.
- An eaten meal shows "Eaten" and no "Change this meal".
- With the API stopped: "We couldn't reach OCRecipes. Check your connection and try again."

Not checked in a browser: a Simple Entry carried through to the change (its request is the
suggestion's, with other contents), a meal eaten in between (the 409's words are unit-tested;
that they show beside the meal is not), the
free plan, light theme, 375 px, a screen reader, Safari and Firefox, production.
