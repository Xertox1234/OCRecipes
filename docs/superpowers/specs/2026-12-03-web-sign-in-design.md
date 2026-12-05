# Web app: sign-in (W1) — design

Date: 2026-12-03. Parent spec: `2026-10-12-web-cookbook-studio-design.md` §9 (the cookie decision).
Needed by: `2026-12-02-web-meal-planner-design.md` (W1) and the landing page's step L3
(`2026-12-02-web-landing-page-design.md`). Status: **approved by the owner 2026-12-03**.

## Why

The web app's pages that show a person's own data (the Meal Plan tab first, the Cookbook Studio
later) need to know who is using them. People sign in on the website with the account they already
have in the phone app. The Express server stays the only place that checks identity
(`docs/OWNER_RULINGS.md` → Web app).

## Decisions

**Owner (final):**

| #   | Decision                                                                                              | When       |
| --- | ----------------------------------------------------------------------------------------------------- | ---------- |
| D1  | The browser holds the sign-in in an `HttpOnly` cookie set by the API host; the phone keeps its header | 2026-10-12 |
| D2  | First release is email (or username) and password only. Google and Apple on the web come later        | 2026-12-03 |
| D3  | Passwords, the emailed two-step code and the auth rulings of 2026-10-12 are unchanged                 | 2026-10-12 |

**Proposals the owner accepted (2026-12-03, "Approve as written"):**

| #   | Call                                                                                                                                                                                                                    | Why                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| C1  | **One address: `https://ocrecipes.com`.** Sign-in lives beside the landing page. This departs from the parent spec's `app.ocrecipes.com` and closes the planner spec's open question 4 for the address (not the brand). | The site is static, so one host serves everything; a second host adds a deploy and a redirect for nothing |
| C2  | `www.ocrecipes.com` redirects to the bare address at the host. The server accepts exactly one web origin.                                                                                                               | The origin check is an exact match                                                                        |
| C3  | First release: sign in, the emailed two-step code, forgot password, sign out, and a small account page.                                                                                                                 | The least that makes the planner usable                                                                   |
| C4  | **No account creation on the web at first.** The page says accounts are made in the app.                                                                                                                                | Sign-up brings email verification and the AI-sharing consent screens; none is needed to open the planner  |
| C5  | **Web "Sign out" ends this browser's sign-in only.** Today's `POST /api/auth/logout` signs out every device (it bumps `tokenVersion`); the web does not call it.                                                        | Signing out of a website should not sign the phone out                                                    |
| C6  | **No "trust this browser" at first.** An account with two-step on enters a code at each web sign-in (a sign-in lasts 7 days).                                                                                           | The trust key is returned in the reply body today; on the web it would need its own cookie                |

## How sign-in works today (measured 2026-12-03)

- `requireAuth` (`server/middleware/auth.ts:128`) accepts only `Authorization: Bearer <token>`. The
  token is a 7-day JWT; `tokenVersion` revokes it. There is no refresh token.
- `POST /api/auth/login` (`server/routes/auth.ts:357`) answers `{ user, token }`, or a two-step
  challenge from `startMfaChallenge`. It reads an optional `trustKey` from the body.
- `POST /api/auth/mfa/verify` (`server/routes/auth-mfa.ts:145`) answers `issueSession(...)` — `{
status, user, token }` — plus `trustKey` when the phone asked to be trusted.
- Tokens are issued in ten places: `auth.ts:345` (register), `auth.ts:437` (login),
  `auth-mfa.ts:240,332,405`, `auth-social.ts:301,331,427,581`, `auth-password.ts:188`; all but the
  first two go through `issueSession` (`server/services/auth-session.ts:128`).
- `POST /api/auth/reset-password` does **not** sign the user in.
- CORS (`server/index.ts:115-170`): an allowed origin is reflected with
  `Access-Control-Allow-Credentials: true`. `isAllowedOrigin` passes a **missing** origin, `exp://…`,
  `EXPO_PUBLIC_DOMAIN`, `WEB_ORIGIN` and, outside production, localhost and tunnel hosts. Its comment
  asks for a fresh CORS + CSRF pass if cookies are adopted. This spec is that pass.
- No cookie code exists on the server (`cookie-parser` is not installed). `helmet` is on;
  `trust proxy` is 1. Sentry scrubbing already drops `cookie` and `set-cookie`
  (`server/lib/error-reporter.ts:117-118`).
- The API is at `https://api.ocrecipes.com`. With the site on `ocrecipes.com` the two are the same
  site, so browsers send the cookie on the site's `fetch(..., { credentials: "include" })`.

## Approaches

| Approach                                                                                            | Trade-off                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Same endpoints; the reply is chosen by the request's `Origin` (picked)**                       | One sign-in code path for phone and web. Every place that issues a token must use one helper; a source check enforces it                                           |
| B. Separate `/api/auth/web/*` endpoints                                                             | Phone paths untouched, but the login and two-step handlers must be split into shared cores inside the highest-risk files, and two sets of handlers can drift apart |
| C. Token in the reply body, kept by page script (memory or `localStorage`), sent as a Bearer header | No server change, but any script injected into a page can read the token and use it elsewhere for 7 days. Rejected by D1                                           |

A is picked. A browser always sends `Origin` on a cross-origin request, the phone app never sends
the web origin, and the same test ("is the origin exactly the web origin?") is also the guard
against another site signing a visitor in or out.

## Server design

### 1. The web origin

`webOrigin()` returns the exact origin a browser request must carry to be treated as the web app:

- production: `WEB_ORIGIN` (to be set to `https://ocrecipes.com`). Unset ⇒ there is **no** web
  origin and everything below is off; the server behaves as today.
- outside production: `WEB_ORIGIN` if set, else `http://localhost:4321` (the Astro dev server).

`isWebRequest(req)` is `webOrigin() !== undefined && req.header("origin") === webOrigin()`. The
first half matters: a phone request has no `Origin`, so without it an unset `WEB_ORIGIN` would make
every phone request a "web request" (`undefined === undefined`) and phone sign-ins would get a
cookie and no token. It does **not** reuse
`isAllowedOrigin`, which passes a missing origin, `exp://` and `EXPO_PUBLIC_DOMAIN`.

### 2. The cookie

| Attribute | Production                                            | Outside production    |
| --------- | ----------------------------------------------------- | --------------------- |
| Name      | `__Host-ocr_session`                                  | `ocr_session`         |
| Value     | the same JWT `generateToken` returns                  | same                  |
| Flags     | `HttpOnly; Secure; SameSite=Lax; Path=/`; no `Domain` | same without `Secure` |
| Lifetime  | `Max-Age` 7 days, matching the token                  | same                  |

The `__Host-` prefix makes the browser refuse the cookie unless it is `Secure`, has `Path=/` and has
no `Domain`, so it can never be widened to `img.ocrecipes.com` or another subdomain. Replies that
set or clear it carry `Cache-Control: no-store`. Clearing uses the same name and attributes with
`Max-Age=0`.

`SameSite=Lax` is **not** the defence: every `*.ocrecipes.com` host is the same site. The origin
check in §4 is.

### 3. Issuing a sign-in

One helper, `sendSession(req, res, session, status = 200)`, is the only way a route answers with a
session:

- **web request:** set the cookie; answer the session **without** `token` and without `trustKey`.
- **anything else:** answer exactly as today. No cookie is ever set.

All ten issuing places move to it (register and login build the same shape first). On the web, the
login handler ignores a `trustKey` in the body and `mfa/verify` ignores `trustDevice` (C6).

Only login and the `purpose: "login"` branch of `mfa/verify` are used by the first web release. The
other eight go through the helper so that no route can ever hand a token to page script; the web
does not call them, and the parent spec (§9) records that the social ones accept only the phone's client ids today.

Because the cookie is set only for the exact web origin, another site cannot sign a visitor in to
an account of its choosing (login CSRF): its request gets the phone-style reply, which the browser
will not let it read, and no cookie.

### 4. Reading a sign-in (`requireAuth`)

1. An `Authorization` header is present → today's path, unchanged. No origin rule. A bad header is
   a 401; the cookie is **not** tried as a fallback.
2. Otherwise, the session cookie is present:
   - the request is not a web request (origin missing or different) → `403 ORIGIN_NOT_ALLOWED`,
     for **every** method including `GET`;
   - else verify the cookie's token exactly as a header token (issuer, audience, payload,
     `tokenVersion`).
3. Neither → `401 NO_TOKEN`, as today.

Requiring the origin on every method means a link or a navigation to the API from another site
never acts as the user, so no audit of state-changing `GET` routes is needed. It also means a
signed-in `<img src="https://api…">` does not work; the web fetches such data instead.

The guard lives inside `requireAuth`, so no route can skip it. The Cookie header is parsed by a
small helper in `server/lib/` (builder's choice: the `cookie` package or a few lines by hand; not
`cookie-parser`, which would add `req.cookies` to every request for one cookie).

On a `401` for a token that came from the cookie (`TOKEN_EXPIRED`, `TOKEN_REVOKED`,
`TOKEN_INVALID`), the reply also clears the cookie.

### 5. Web sign-out

`POST /api/auth/web/sign-out`: behind an IP-keyed limiter from `server/routes/_rate-limiters.ts`
(builder picks or adds one), requires a web request (else `403 ORIGIN_NOT_ALLOWED`), clears the
cookie, answers `{ success: true }`. It needs no valid session, so it also works after the token
expired, and it does not bump `tokenVersion` (C5). Having no `requireAuth`, it needs an entry, with
this reason, in `PUBLIC_ROUTES` of `server/routes/__tests__/auth-route-wiring.test.ts`.

The token it drops stays valid on the server until it expires, but it existed only in that cookie.
Signing out in the phone app, a password reset or a password change still ends every sign-in,
the web's included.

### 6. CORS

No behaviour change: with `WEB_ORIGIN` set, the origin is already reflected with credentials
allowed. The comment at `server/index.ts:131-136` is rewritten to describe the cookie and point
here. `Access-Control-Allow-Credentials` stays.

### 7. Left alone, listed so later steps do not miss them

- `server/routes/auth-social.ts:155` reads `Authorization` itself (the Google and Apple step).
- `server/middleware/api-key-auth.ts` (API keys) and `server/routes/store-webhooks.ts:70`.
- Rate limiters, the breach check, `tokenVersion` and its cache.
- Web use counts as app activity for the retention cleanup (`recordAppActivity`), like phone use.
- The parent spec's `/oauth/authorize` (M7) reads the cookie on a page navigation, which carries no
  `Origin`. It cannot go through `requireAuth` as designed here and needs its own design; the guard
  in §4 must not be loosened to make it work.
- Only replies that set or clear the cookie are `no-store`. Whether anything in front of the API
  could cache a cookie-authenticated `GET` is checked at the hosting step (W1c).

## Web design

All under `web/`, as React islands on static pages. The API address comes from a build-time
setting (`PUBLIC_API_ORIGIN`: `https://api.ocrecipes.com`, or `http://localhost:3000` in dev).
Every call uses `credentials: "include"`. Page script never sees a token.

| Page               | What it does                                                                                                                                                                                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/sign-in`         | Email or username, password → `POST /api/auth/login`. If the reply is a two-step challenge, the same page asks for the emailed code → `POST /api/auth/mfa/verify`; "Send a new code" → `POST /api/auth/mfa/email/resend` with the challenge. A line says accounts are created in the app (C4). Link to `/forgot-password`. |
| `/forgot-password` | Email → `POST /api/auth/forgot-password`; then code + new password → `POST /api/auth/reset-password`; then back to `/sign-in`. Both routes are public and unchanged; a reset does not sign the user in.                                                                                                                    |
| `/account`         | "Signed in as …" and a Sign out button. The place a sign-in lands until the planner exists.                                                                                                                                                                                                                                |

- **Am I signed in?** `GET /api/auth/me`. A `200` gives the user; a `401` means signed out. One
  small module (`web/src/lib/session.ts`) owns this and the redirect below.
- **Signed out or the sign-in ended:** any `401` with `NO_TOKEN`, `TOKEN_EXPIRED`, `TOKEN_REVOKED`
  or `TOKEN_INVALID` (the phone's three codes at `client/lib/query-client.ts:125`, plus `NO_TOKEN`, which the phone never meets) sends the browser to
  `/sign-in?next=<current path>`. There is no refresh; after 7 days the person signs in again.
- **`next` is a path on this site only.** It is used only if it parses, against the site's own
  origin, to that same origin, and starts with a single `/`. Anything else becomes `/account`.
  The single-`/` test is made on the path that is handed to the browser, not only on the text in
  the address bar: `/.//evil.example` parses as this site with the path `//evil.example` (found
  in the W1b review, 2026-12-03).
- **Errors shown in plain words:** wrong details (one message for unknown account and wrong
  password, as the server sends); email not confirmed (`403 EMAIL_NOT_VERIFIED` → "Confirm your
  email first" with a "Send the link again" action on the existing public route); too many tries
  (`429`); wrong or expired code; offline or server error.
- **Form details:** real `<label>`s; `autocomplete` of `username`, `current-password`,
  `one-time-code`, `new-password` so password managers work; errors announced to screen readers;
  the submit button locks while a request is out.
- **Not linked yet.** The landing page keeps "Get the App" until step L3 (sign-in **and** planner
  S1). The three pages are `noindex`.
- **`web/scripts/check-build.mjs`:** the rule "no form or input on any page" becomes "only on
  `/sign-in` and `/forgot-password`"; the landing page's "no Sign In" rule stays until L3; new
  checks: the three pages exist, are `noindex`, and still load nothing from another host.
- No third-party script on any page a signed-in person can open. A cookie cannot be stolen by an
  injected script, but such a script could act as the user while the page is open. Response headers
  (a content security policy) belong to the hosting step.
- **Two limits of the cookie the pages must respect** (found in the W1a review, 2026-12-03):
  a signed-in file is loaded with `fetch` and `credentials: "include"`, never a bare `src` or
  `href` (those send the cookie with no `Origin`, so the server answers `403`); and a page lets its
  open requests finish before it sends a call that replaces the sign-in (a later password change),
  because a `401` for the old token clears the cookie and can arrive after the new one is set.
- The look follows `web/DESIGN.md` and the phone app's sign-in screen; the states (empty, busy,
  each error, dark, phone width, reduced motion) are recorded there when built.

## Build order

| Step    | What                                                                                                                | Needs                        |
| ------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **W1a** | Server: web origin, cookie, `sendSession`, `requireAuth` cookie path, web sign-out, CORS comment — built 2026-12-03 | this spec approved           |
| **W1b** | Web: `/sign-in`, `/forgot-password`, `/account`, `session.ts`, build-check changes — built 2026-12-03               | W1a                          |
| **W1c** | Set `WEB_ORIGIN=https://ocrecipes.com` on Railway; check on the real addresses, Safari included                     | hosting (own step, owner OK) |

Hosting (2026-12-04): the site is a Railway service, described in `web/README.md` → Hosting.
W1c progress (2026-12-05): `ocrecipes.com` points at the Railway service (Cloudflare DNS; the name
was removed from the old Pages project), `npm run test:live` passes on the real address, the
privacy sentence is live, and `WEB_ORIGIN=https://ocrecipes.com` is set on the API and kept by
`.railway/railway.ts`. Still to do: the by-hand checks under Testing.

W1a changes nothing for anyone until `WEB_ORIGIN` is set: with no web origin there is no web
request, so no cookie is set or read in production. W1a is auth work: done in the main session,
never delegated, labelled `security`, with a security review, and merged only on the owner's word.

## Tests

Route tests in this repo mock `requireAuth`; these must run the **real** one.

- `requireAuth`: header path unchanged (existing tests stay green untouched); cookie + web origin
  passes; cookie + missing origin, + `EXPO_PUBLIC_DOMAIN`, + `exp://…`, + another `https` origin all
  `403`, on `GET` and on `POST`; header and cookie both present → header decides; bad header + good
  cookie → `401`; expired and revoked cookie tokens → `401` and the cookie is cleared; `WEB_ORIGIN`
  unset in production → a cookie is never honoured, with and without an `Origin`.
- Login and `mfa/verify`: web origin → `Set-Cookie` with every attribute in §2, no `token` and no
  `trustKey` in the body, `Cache-Control: no-store`; no origin → body as today and **no**
  `Set-Cookie`; a non-web allowed origin → body as today, no cookie.
- Login and `mfa/verify` with `NODE_ENV=production`, `WEB_ORIGIN` unset and **no** `Origin` (the
  phone, on the day W1a deploys): the body carries `token` and there is no `Set-Cookie`.
- Web sign-out: clears the cookie; refuses a non-web origin; leaves `tokenVersion` alone (a header
  token for the same user still works).
- A source check: no file under `server/routes/` answers with `issueSession(...)` or
  `generateToken(...)` except through `sendSession`.
- Web: `next` handling (accepts `/meal-plan?x=1`; rejects `//evil.example`, `/\evil`, `https://…`,
  empty); the `401` codes that trigger the redirect; each sign-in step and error state.
- By hand before W1c is called done: sign in, two-step, forgot password, sign out and a 7-day-old
  cookie on Chrome, Safari and Firefox against the real addresses; confirm in the browser's tools
  that no script can read the cookie and no reply body holds a token.

## Open questions

1. ~~C1, C4, C5, C6~~ — accepted by the owner 2026-12-03.
2. **Privacy page wording.** The owner accepted adding one sentence saying the website sets one
   cookie, only to keep you signed in, and no consent banner. The exact wording is still the
   owner's and is needed before W1c.

## Out of scope

Google and Apple sign-in on the web (parent spec §9 lists the provider work); web sign-up and email
verification pages; "trust this browser"; turning two-step on or off, changing the email or
password, connected accounts and account deletion on the web (the app and `/delete-account` cover
them); a refresh token or longer sessions; hosting and response headers; the landing page's button
switch (L3).
