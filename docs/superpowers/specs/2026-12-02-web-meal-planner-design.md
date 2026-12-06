# Web app: Meal Plan tab — design

Date: 2026-12-02. Mockups: Design canvas `11216ce2-6ce6-41b9-8dcc-28ddb40dda08`
(<https://claude.ai/artifact/37h4FQCFBHccnK6Knu9rGX>, page "Meal Planner", version
`1796253873-5c2c`), boards `Planner-Week`, `Planner-Meal`, `Planner-Add`, `Planner-Week-Phone` and
the three `-Dark` wrappers. Parent spec: `2026-10-12-web-cookbook-studio-design.md` (the web app's
stack, hosting and sign-in). Phone feature this follows: `2026-11-16-plan-week-grid-family-profiles-design.md`.

## Why

The phone app plans meals on a week grid: days across, Breakfast / Lunch / Snack / Dinner down, a
photo in each planned slot. The owner wants the same planner as a tab in the web app, where a wide
screen can keep the grid and the detail of what was clicked side by side.

## Owner decisions (final, 2026-12-02)

1. **The web app gets a Meal Plan tab.** It is the phone's planner, not a new design.
2. **Not the full week.** The grid shows a few days, not seven; round 1 (seven days) was rejected
   as too wide.
3. **A right-hand pane stays open** and shows what was clicked: a day → that day; a planned meal →
   that meal; an empty slot → the add-meal menu.
4. **The pane holds the app's existing interfaces.** No invented controls (a servings stepper and a
   move-to-day picker were drawn and removed).
5. **The meal pane is a way to change the selected meal**, not the whole recipe. It shows a short
   summary, the existing actions, and "Change this meal".

## Proposals the owner accepted (2026-12-02, "All fine")

| #   | Proposal                                                                                                                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | This is a tab of the **OCRecipes web app**, not the separate "Family Meal Planner" property the cookbook spec mentions.                                                                                                       |
| P2  | **Four days** on desktop, starting today. The arrows step four days. The count reads "N of 16 planned" (4 days × 4 meals).                                                                                                    |
| P3  | Top nav: **Meal Plan · Cookbooks · Recipes**. "Recipes" is not built by this spec; "Cookbooks" opens a placeholder page (owner, 2026-12-02: the studio is out of scope for now; see `2026-12-02-web-landing-page-design.md`). |
| P4  | "Change this meal" is **one new server call** that swaps the meal in place (below), not remove-then-add.                                                                                                                      |
| P5  | A meal already **confirmed as eaten** shows "Eaten" and hides "Change this meal"; Remove stays.                                                                                                                               |
| P6  | Narrow screens (under ~900 px): the grid scrolls sideways as on the phone and the pane drops **below** the grid.                                                                                                              |
| P7  | The phone's top chips (Recipes, Pantry, Grocery Lists, Cookbooks) and "Plan from pantry" are **left out of v1**; the mockups do not draw them.                                                                                |

## Prerequisites (not designed here)

Nothing of the web app exists yet; `site/` holds only static legal pages.

- **W0 — the `web/` app.** Astro + React islands, static build on Cloudflare, CI (typecheck,
  build), `WEB_ORIGIN` set. This is the web part of the parent spec's M0 (§3, §12); the cookbook
  schema and sample prints in M0 are not needed for the planner.
- **W1 — web sign-in.** Parent spec §9: an `HttpOnly; Secure; SameSite=Lax` cookie on the API host,
  `requireAuth` accepting cookie or header, an `Origin` check on state-changing requests. The
  parent spec rules that **M1 gets its own spec and a security review**. The planner needs only
  email + password sign-in to start; Google and Apple on the web can follow.

The planner cannot ship before W1. No dev shortcut around sign-in is proposed. The cookie is a
change to today's Bearer-only rule (`server/index.ts:131-135` asks for a fresh CORS + CSRF pass if
cookies are adopted); that pass belongs to the W1 spec, not this one.

## What the page shows

Layout as drawn: content max-width 1080 px; left, the week switcher and grid; right, the pane
(340–420 px).

**Left column**

- Switcher: previous / next arrows, the date range ("Dec 2 – 5, 2026"), "N of 16 planned".
- Audience chips All / Me / one per family profile — only when family planning is active for the
  user (same rule as the phone: the server returns profile meals only then).
- Grid: one column per day, rows Breakfast, Lunch, Snack, Dinner. A planned cell is the first
  meal's photo with its title on a dark strip, "+N" when the slot holds more, and the audience
  badge. An empty cell is a dashed "+". Today's header is accented. Under each day, the kcal total,
  which leaves out meals planned only for a family profile.
- Forward limit as on the phone: 7 days for free users, 90 for premium
  (`MealPlanHomeScreen.tsx:94-95`). Past it, the next arrow is disabled with a one-line reason.

**Right pane — three states**

| Clicked        | Pane shows                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A day header   | The phone's day screen: day label (Today / Tomorrow / date), calorie ring against the goal, the four sections in the phone's order (breakfast, lunch, dinner, snack), each row with confirm circle, title, audience label, allergen clash line, macro line; "Add <meal> item" per section. |
| A planned meal | Back link to the day; "Dinner · Wed, Dec 2 · for everyone"; thumbnail, title, macro line, clash line; actions **Confirm as eaten · Who's it for? · View recipe · Remove**; **Change this meal** with the add menu's four options; "Also for <meal>" listing the slot's other items.        |
| An empty slot  | The phone's add menu: "Add to Dinner · Wed, Dec 2", "Who's it for?" (Everyone / Just me / a profile), then Choose Recipe, Simple Entry, Import Recipe, Suggest a meal.                                                                                                                     |

On load the pane shows today. The selection lives in the URL (`?day=2026-12-02`,
`?day=…&meal=dinner`, `?day=…&item=123`) so reload, back and a shared link keep it.
(Built 2026-12-05: a meal's address keeps its day, so a reload knows which four days to load
without asking the server where item 123 is.)

## What each control does, by slice

| Control                      | Server call (exists today unless marked NEW)                                                                                                                                               | Slice |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Grid, day pane, meal summary | `GET /api/meal-plan?start&end`; `GET /api/family-profiles`; confirmed ids from `GET /api/daily-summary?date=` (one call per day — only the day in the pane is fetched)                     | S1    |
| Remove                       | `DELETE /api/meal-plan/items/:id`                                                                                                                                                          | S2    |
| Who's it for?                | `PATCH /api/meal-plan/items/:id`                                                                                                                                                           | S2    |
| Confirm as eaten             | `POST /api/meal-plan/items/:id/confirm` (premium)                                                                                                                                          | S2    |
| Add → Choose Recipe          | `GET /api/meal-plan/recipes`, then `POST /api/meal-plan/items` with `recipeId`. Web gets a **search-and-pick list of the user's saved recipes inside the pane**. "Create new" is deferred. | S3    |
| Add → Simple Entry           | `POST /api/food/parse-text` (premium) for the estimate, then `POST /api/meal-plan/items` with an inline `recipe` (`sourceType: "quick_entry"`). Traced 2026-12-05: see "S4 is built".      | S4    |
| Add → Suggest a meal         | `POST /api/meal-plan/suggest` (premium, daily cap), then add                                                                                                                               | S4    |
| Change this meal             | **NEW** `PUT /api/meal-plan/items/:id/recipe`                                                                                                                                              | S5    |
| View recipe                  | Deferred: needs a web recipe page. Until then the button is not drawn.                                                                                                                     | —     |
| Add → Import Recipe          | Deferred. The phone imports on the device (`2026-11-08-on-device-recipe-import-design.md`); the web needs its own design. The row is not drawn until then.                                 | —     |

Deferred rows are left out, not shown disabled: every visible control goes somewhere.

**Free users.** As on the phone: a premium-only control (Confirm, Suggest, family audiences) is
shown and opens an upgrade message; nothing premium is shown while the plan is still loading
(owner ruling 2026-11-02, `MealPlanHomeScreen.tsx:195`). The web has no purchase flow, so the
message says to upgrade in the phone app.

## Change this meal (new server call)

Today the app can add, remove, re-assign, confirm and reorder a planned meal. It cannot swap one.
Remove-then-add would lose the meal's audience and its place in the slot, and a failure between
the two calls would leave the slot empty.

`PUT /api/meal-plan/items/:id/recipe`

- Body: exactly one of `recipeId`, `scannedItemId` or an inline `recipe` — the same three sources
  and the same checks as the add route (`server/routes/meal-plan.ts:320`), including ownership of
  the recipe or scanned item.
- Keeps the item's date, meal, servings, audience, family profile and sort order. Replaces only
  what the item points at. An inline recipe is created in the same transaction.
- Refuses with 409 when the item is already confirmed (P5): the food log would no longer match the
  plan. Uses the row lock the audience change and confirm already share
  (`server/storage/meal-plan-items.ts:336-364`).
- 404 when the item is not the caller's. Rate limit: `mealPlanRateLimit`.

Removing a confirmed meal stays allowed and keeps the log entry, as today (`daily_logs.meal_plan_item_id`
is `ON DELETE SET NULL`).

## Code shared with the phone

The web app may import only from `shared/` (parent spec §3). The grid's arithmetic lived in
`client/components/meal-plan/` and, since slice S0, lives in `shared/lib/meal-plan/`: `grid.ts`
(grid build, planned count, forward limit), `family.ts` (who a meal counts for, clash lines) and
`items.ts` (macros). All three import only from `shared/` and each other.

- The pure functions the web needs moved there with their tests; the phone files
  (`week-grid-utils.ts`, `family-utils.ts`, `meal-plan-utils.ts`) re-export them, so no phone
  screen changes. The phone-only layout numbers (column width,
  peek, scroll offset) stay in `client/`.
- `buildWeekGrid` already takes the list of days, so the web passes four and the phone keeps
  passing its Sunday-first week (`getWeekDates`). The web needs its own four-day date helper and
  derives the count's total from the day list instead of the phone's `SLOTS_PER_WEEK = 28`.

The page is one React island (grid + pane share selection state). Data fetching uses TanStack
Query with the phone's query keys, so both clients invalidate the same way.

## States

- **Loading:** grid cells and pane rows as grey blocks of the final size; no premium control yet.
- **Empty range:** all cells dashed "+"; the day pane shows each section with only its "Add" row.
- **Error loading:** one message in the grid area with Retry; the pane stays empty.
- **Action failed** (add, remove, change, confirm, audience): the pane shows the server's message
  inline beside the control; optimistic changes roll back. 409 on confirm reads "Already marked as
  eaten".
- **Signed out / session ended:** go to web sign-in and return to the same URL.
- **Selected cell or day:** a visible ring on the grid matching the pane. Keyboard: cells and day
  headers are buttons in reading order; Enter selects; focus moves to the pane's heading; Escape
  in the meal or add pane returns to the day and puts focus back on the cell.
- **Dark theme** from the design system tokens, as in the `-Dark` boards.
- **Motion:** the pane swaps content in place with a short fade (no slide); none under reduced
  motion.

## Build order

| Slice  | Scope                                                                                | Review       |
| ------ | ------------------------------------------------------------------------------------ | ------------ |
| **W0** | `web/` app, hosting, CI (parent M0, web part)                                        | server       |
| **W1** | Web sign-in — own spec first                                                         | **security** |
| **S0** | Move the pure planner functions to `shared/`; four-day date helper                   | code         |
| **S1** | Read-only planner: grid, switcher, audience chips, day pane, meal summary, URL state | code         |
| **S2** | Remove, Who's it for?, Confirm as eaten                                              | code         |
| **S3** | Add menu + Choose Recipe                                                             | code         |
| **S4** | Simple Entry and Suggest a meal                                                      | ai           |
| **S5** | Change this meal: new route, then the pane section                                   | server       |

S0 is done: the functions are in `shared/lib/meal-plan/` (`grid.ts`, `family.ts`, `items.ts`), with
`getDayWindow` and `countTotalSlots` added for the four-day grid; the phone files re-export them. S1 needs W0 to build and W1 to show real data.

S1 is built (2026-12-05): `web/src/pages/meal-plan.astro`, `web/src/components/Planner.tsx` and
`PlannerPane.tsx`, logic in `web/src/lib/planner.ts`. What it settled:

- **Read-only means not drawn.** No control for S2–S5 appears yet (no "+", no Add rows, no
  Confirm / Who's it for? / View recipe / Remove / Change). "Eaten" shows as a state.
- **Header:** Meal Plan · Cookbooks, and Account. "Recipes" (P3) waits until there is a page.
- **Four-day blocks count from today**; the arrows step one block. Forward limit as the phone:
  7 days free, 90 premium.
- **Extra calls beyond the table above:** `GET /api/subscription/status` (the forward limit and
  the family flag), `GET /api/user/dietary-profile` (the family switch and the user's allergies),
  `GET /api/goals` (the ring). Family profiles load only when the plan and the switch allow.
- **Server:** the CORS rules moved to `server/lib/cors.ts` and now allow the `X-Timezone`
  header, which the daily-summary call sends. Nothing else on the server changed.
- **Photos** come only from `https://` addresses; the site's `img-src` allows `img.ocrecipes.com`.
- **For S3:** the forward limit only switches the arrow off; a typed `?day=` past it still opens
  those days (harmless while nothing can be added). The add menu must refuse a day past the limit.
- A sign-in now lands on `/meal-plan/`, and the landing page's buttons switched (landing L3).

S2 is built (2026-12-05), web only: the three routes and the CORS rules were already there. What
it settled:

- **Every change shows at once** and is undone if the server refuses it; the meals are read again
  after each one, whatever the answer.
- **Remove** has no confirmation step (as on the phone) and lives in the meal's pane only.
- **Confirm** is in the meal's pane and, as a circle, on each row of the day pane. A family
  profile's own meal is never offered (the server refuses it).
- **Free plan:** the phone's day screen hides Confirm and "Who's it for?" outright. The web follows
  "Free users" above for Confirm in a meal's pane (drawn, opens "upgrade in the phone app"); the
  row circle is drawn only where it works. "Who's it for?" needs family planning on and a profile,
  as on the phone, so a free account never sees it.
- **A failed re-read no longer hides the plan:** "couldn't load" shows only with nothing loaded.

S3 is built (2026-12-05), web only: both routes were already there. What it settled:

- **No one-row menu.** Simple Entry, Suggest and Import are not drawn yet, so the add pane shows
  "Who's it for?" and the saved recipes straight away. S4 adds its rows above the list.
- **Where it opens:** an empty cell ("+") and "Add <meal> item" under each meal of the day pane.
- **The allergy check runs before the add,** as on the phone (owner decision 2026-11-20): the
  picked recipe is read with its ingredients; a clash asks "Add anyway?", a recipe that cannot be
  checked is added with "Allergens not checked". The check itself moved to
  `shared/lib/meal-plan/pick-allergens.ts`; the phone re-exports it.
- **Forward limit, day by day.** The arrows stop by blocks of four, so the last block can hold a
  day past the limit (premium: day 91). `addStep` decides for the "+" cell, the Add rows, a typed
  address and the moment of the pick. The server does not enforce the limit (as for the phone).
- **Search looks through what was loaded.** `GET /api/meal-plan/recipes` sends the newest 50 and
  takes no search word; with more than 50 the pane says so. Follow-up for the server: a `?q=`
  on that route (the storage function already takes a title), then the web searches all of them.
- **The new meal is not drawn early:** it has no id until the server answers. The pick stays
  busy until the meals are read again, then the pane opens the new meal.

S4 is built (2026-12-05), web only: all three routes were already there. What it settled:

- **The add pane is now a menu.** Under "Who's it for?": Simple Entry and Suggest a meal, then the
  saved recipes. A row opens its flow in the pane; "Other ways to add" and Escape go back. With
  an estimate on screen Escape does not leave (it would throw the entry away).
- **Simple Entry, traced.** The phone asks `POST /api/food/parse-text` for the foods, lets the
  person change amounts, then saves a slim recipe (`POST /api/meal-plan/recipes`) and adds it by
  id, keeping the recipe id for a retry. The web sends the same recipe **inline** with the add:
  one request, recipe and meal saved together, nothing to retry around. The maths and copy moved
  to `shared/lib/meal-plan/simple-entry.ts`; the phone re-exports them.
- **No voice entry** on the web. The drink and side chips and "Something else" are kept; each is
  one more estimate, started only by its own click.
- **Suggest is sent by the click on its row, never by the view appearing.** Each new set is one
  of the day's ten. The server keeps a set for six hours, so there is no "Suggest more" button: it
  would return the same three. The pane says how many new sets are left today.
- **Popular picks are not drawn.** The reply carries them, but a pick has no ingredients and no
  steps, and the add route refuses such a recipe unless it is a quick entry. Filed for the phone:
  `todos/P2-2026-12-05-popular-pick-add-refused-no-ingredients.md`.
- **Allergy check.** A suggestion is checked by its ingredient names before the add (the phone's
  rule); a clash asks first. A Simple Entry keeps no ingredients: "Allergens not checked", never
  safe.
- **Premium.** Both rows are hidden while the plan is unknown; a free account sees them and gets
  "upgrade in the phone app" without a request being sent. This makes Simple Entry premium on the
  web as it is in practice on the phone (the estimate route refuses a free account).
- **Refusals the web has no screen for** get their own words: AI sharing not allowed ("Allow AI
  features in the OCRecipes phone app"), AI not configured, the day's limit, and a suggestion
  already being made (the last two share one error code; the message text tells them apart).
- **The new meal's picture** is made after the save, as on the phone. The cell shows the title
  until a later read of the plan brings the picture; the web does not poll for it.

S5 is built (2026-12-05): the new route, then the pane. What it settled:

- **The route** is as specified above. Storage does every check in one transaction under the
  item's row lock (`changeMealPlanItemSource`): not the caller's item, already confirmed, a recipe
  or scanned item that is not the caller's live one. Each refusal comes before a new recipe is
  saved, so a refused change leaves no recipe behind. The body is the source alone; any other
  field is refused with 400, so a client cannot believe it changed the servings.
- **One recipe insert.** `insertRecipesWithIngredients` now serves the change and
  `createMealPlanFromSuggestions`; the add route and the change route share one preparation of an
  inline recipe (`readyInlineRecipe`).
- **The pane reuses the add pane.** "Change this meal" sits with the meal's other actions and
  opens the add pane's ways of picking (Simple Entry, Suggest a meal, the saved recipes) under
  "Change Dinner · Sun, Dec 6". "Who's it for?" is not asked: the meal keeps who it is for, and
  the allergy check runs against those people. The meal's own recipe is not offered.
- **Servings stay.** Simple Entry shows no servings control in a change; when the meal has more
  than one serving the pane says "This meal stays at 2 servings on the plan."
- **Hidden** for a meal that is eaten (P5) and while the day's eaten meals are not known. The
  409 has its own words for a meal eaten in between.
- **Not shown early.** The meal changes on screen when the server has answered and the meals
  have been read again; then the pane goes back to the meal. Escape steps back one level at a
  time: a flow, the ways of changing, the meal, the day.
- **The phone** does not call the route yet.

## Testing (TDD)

- Moved functions: their existing tests move with them; new cases for a four-day list (count out
  of 16, today not in range, kcal row leaving out profile-only meals).
- New route: swaps each of the three sources; keeps date, meal, servings, audience, sort order;
  404 for another user's item, recipe or scanned item; 409 when confirmed; exactly-one-source
  rule; inline recipe and swap roll back together on failure.
- Web: selection ↔ URL round trip; pane state per click target; optimistic remove and rollback;
  premium controls hidden while the plan is unknown.

## Open questions

1. ~~P1–P7~~ — accepted by the owner 2026-12-02.
2. ~~Confirmed meals (P5)~~ — accepted: hide "Change this meal" once confirmed.
3. ~~Web sign-in first step~~ — answered 2026-12-03: email + password first, Google and Apple
   later (`2026-12-03-web-sign-in-design.md`).
4. **Brand:** still open, now the first item of the next planning session
   (`todos/P2-2026-12-05-web-recipe-page-and-brand-planning-session.md`). ~~Address~~ — answered
   2026-12-03: `ocrecipes.com`, not `app.ocrecipes.com`.
5. ~~Recipes on the web~~ — answered 2026-12-05: yes, a web recipe page is the next spec ("View
   recipe", "Create new" and Import wait on it). Planned in the same session, after the brand.

## Out of scope

Drag to move or reorder meals; changing servings; the phone's top chips and Plan from pantry;
grocery lists and pantry on the web; a web purchase flow; a web recipe page and recipe import.
