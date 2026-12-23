# Taking down a reported recipe: short design

Date: 2026-12-22. Status: approved by the owner, 2026-12-22.

## Why

People can report a shared recipe (#2453) and the owner gets an email (#2458), but nothing lets the owner act on it. This adds the action: a link in the email that opens a page with a "Take it down" button.

## Goals

- The owner can take a recipe down, and put it back, from a phone.
- A recipe that is taken down leaves search and browsing at once, and can't be shared again by its author.
- Every report reaches the owner, including those over the hourly email cap.

Not in this change: an admin login, a moderation screen in the app, messages to the author or the reporter, blocking a person, deleting recipes.

## Approaches

1. **Link in the alert email (picked by the owner, 2026-12-22).** Works on a phone with no app update or admin account. Whoever holds the email can use the link.
2. **Laptop command.** Least to build, but needs the laptop, and the live server's search copy would need its own refresh.
3. **Moderation screen in the app.** Best with many reports. The server already has an admin list (`ADMIN_USER_IDS`), but the app has no admin screens, so this is the most work and needs an app update.

## What the owner sees

The email gets a "Review this recipe" link. It opens a plain page:

- Title, photo, description, ingredients and steps.
- The number of reports for each reason. Never who reported.
- One button: **Take it down**, or **Put it back** if it is already down. For a recipe its author has made private: **Block sharing**, or **Allow sharing again**.

Opening the link changes nothing. Only the button does, because mail scanners open links on their own.

## How it behaves

- **Take down:** in one update, sets `is_public = false` and `taken_down_at = now()`, then removes the recipe from the search index. It uses the visibility rules the app already has, so other people's lists, saved recipes and the business API (`/api/v1/recipes`) hide it too. The author keeps it in their own list.
- **Already private:** can be taken down too (owner, 2026-12-23), so an author can't hide a reported recipe until we have looked and then share it again. `shared_when_taken_down` records whether it was shared at that moment.
- **Put back:** clears `taken_down_at`. A recipe that was shared when it was taken down is shared again and returns to the search index. One that was private stays private.
- **Sharing again:** `POST /api/recipes/:id/share` refuses to share a recipe that is down (403, code `RECIPE_TAKEN_DOWN`). The check is part of the same update, so two requests at once can't get past it. The app has no button for sharing an existing recipe today, so no app change is needed.
- **Recipe deleted:** the page says so and shows no button.
- **Copies:** versions other people made from the recipe are separate recipes and stay as they are. A phone that already loaded the recipe may show it until it refreshes.

## The link

- A signed token for one recipe, with its own audience (as in `server/lib/verification-token.ts`), so it can't be used to sign in or for anything else. Lasts 90 days.
- `GET /recipe-review?token=…` shows the page. `POST /recipe-review` takes the token and the action, then redirects back to the page.
- Both are rate limited and sent with `Cache-Control: no-store`. The request log already drops query strings.
- All recipe text is escaped. The page has no scripts. Its content policy allows images from our image host only.
- A bad or expired link gets one plain "This link no longer works" page.

## Reports over the cap

- `recipe_reports` gets `alerted_at`, set once an email that covers the report has been sent.
- An hourly job sends one summary email, with a review link for each recipe, for reports older than 10 minutes that have no `alerted_at`. This also covers failed sends and server restarts.
- Reports made before this change have no `alerted_at`, so they arrive in the first summary. That is wanted: mail to support@ was being dropped until 2026-12-22.

## Database

Migration 0057 adds three nullable columns: `community_recipes.taken_down_at`, `community_recipes.shared_when_taken_down` and `recipe_reports.alerted_at`. No existing data changes. **The owner runs it on production before the merge**, because the new code reads all three.

## Pages to update

The privacy page's sentence about shared-recipe reports gains: we may stop sharing a reported recipe. The Terms need no change: they already say we may remove content that breaks them.

## Tests

Failing test first for each: the page never changes anything on GET; take down and put back, including the search index; the share route refuses while down; wrong, expired and other-purpose tokens are refused; recipe text is escaped; no reporter in the page or email; the summary job sends each report once and retries after a failed send. Then a run of the real server, and a security review because the page works without a sign-in.

## Calls made here, open to change

- The link lasts 90 days.
- The author isn't told. They would only see that other people can't find the recipe.
- Put back shares the recipe again if it was shared when it was taken down, even if its author chose private while it was down.
