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
