# Web landing page and Cookbook Studio placeholder: design

**Date:** 2026-12-02 · **Status:** proposals L1–L6 accepted by the owner 2026-12-02 ("All fine")
**Mockups:** Design canvas "OCRecipes web", page "Landing": boards `Main` (1440 wide),
`Landing-Phone` (390 wide) and their `-Dark` wrappers. Hero option A ("counter", with the
phone-to-cookbook clip) is the one the owner picked.
**Related specs:** `2026-10-12-web-cookbook-studio-design.md` (the web app's stack and the
studio), `2026-12-02-web-meal-planner-design.md` (the Meal Plan tab).

## Why

The web address shows a five-link stub today (`site/index.html`). The owner approved a landing
page as mockups and, on 2026-12-02, asked for it to be built. The same day the owner ruled that
the Cookbook Studio is **a placeholder only** for now: it is a big project and out of scope.

## Owner decisions (final)

- The landing page is in the build plan (2026-12-02).
- Cookbook Studio gets a placeholder page only (2026-12-02). No editor, PDF, print or pricing work.
- Hero A with the phone-to-cookbook clip; the logo is the text-only wordmark; the orange is the
  wordmark's coral `#d5674a` (all 2026-12-02, mockup rounds).

## The conflict this spec has to settle

The approved mockup is a **studio** landing page. Its headline, its "Start a Cookbook" buttons, its
four steps and its "Free PDF / printed copy" cards all describe a product that will not exist when
the page goes live. A button that promises a cookbook and opens "coming soon" is a dead end, and
"The home PDF is free" is not yet a true statement.

## Proposals the owner accepted (2026-12-02, "All fine")

| #   | Proposal                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Keep the approved layout and sections, but present the studio as **coming soon**: the hero's small label reads "Cookbook Studio · Coming soon", and the studio sections stay as a preview of what is coming.                                                        |
| L2  | No button says "Start a Cookbook" until the studio exists. The main button is **"Open Meal Plan"** (the one web feature being built); the header's second link is "Sign In". Both appear only once web sign-in ships; before that the main button is "Get the App". |
| L3  | The print cards show **no price and no shipping time** (the mockup has `[YOUR PRICE]` and `[X]` placeholders). The line under the hero ("The home PDF is free…") is removed until it is true.                                                                       |
| L4  | The app-store buttons become plain text ("Coming to iPhone and Android") until the store listings exist. They turn into links at launch.                                                                                                                            |
| L5  | The placeholder is one static page, "Cookbooks" in the web app's nav: a heading, two sentences on what the studio will do, and a link back. **No email sign-up form** (it would be a new collection of personal data).                                              |
| L6  | The landing page replaces the stub at the site's root. The legal pages keep their addresses (`/privacy`, `/health-privacy`, `/terms`, `/delete-account`) and the footer links to them; "Support" is the existing support email link.                                |

## Page content (from the `Main` board)

| Section         | Content                                                                                              | Change from the mockup                           |
| --------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Header          | Wordmark; links How it works · Printing · The app; Sign In; main button                              | L2                                               |
| Hero            | Photo of an open cookbook on a counter with the clip playing over it; label, headline, one paragraph | L1, L2, L3                                       |
| How it works    | Four steps: choose recipes, arrange chapters, pick a style, download or print                        | heading notes "coming"                           |
| Saved as it was | Explains that a book keeps its own copy of each recipe; the "recipe changed" card                    | shown as a picture, the two buttons are not live |
| PDF or print    | Two cards: Home PDF, Printed copy                                                                    | L3                                               |
| The app         | Four things the phone app does; store buttons                                                        | L4                                               |
| Footer          | Wordmark, year, Privacy · Terms · Support                                                            | L6                                               |

The hidden "book cover" block in the mockup's hero (an earlier hero idea, `display: none`) is not
carried over, so the Libre Caslon typeface is not loaded.

## How it is built

- A static page in the `web/` Astro app (planner spec, slice W0). No React island and no data
  calls. The only moving part is the hero video, which needs no script.
- Styling from the design-system tokens the mockup uses (`colors_and_type.css`), light and dark.
- Poppins is self-hosted in `web/` instead of loaded from Google Fonts, so a visit sends nothing to
  a third party.
- Assets move from the canvas into the repo: the hero photo, the light and dark clips, and the
  light and dark wordmark SVGs. The clips are committed as approved, not re-encoded: light
  7.9 MB (10 s, played to 6 s), dark 4.5 MB (5 s), both 2200 × 940. Each is fetched only on a
  wide screen, in its own theme, without reduced motion.
- The legal pages stay in `site/` and are copied into the web build, so one deploy serves both.

## States

- **Under about 820 px wide:** the photo becomes a 280 px band above the text and the clip is not
  loaded (as in `Landing-Phone`).
- **Dark theme:** follows the device setting; dark tokens, dark wordmark, dark clip.
- **Reduced motion:** no clip; the still photo only.
- **Clip fails to load or autoplay is blocked:** the still photo stays; nothing else changes.
- **Keyboard:** every link has a visible focus ring; one `h1`; header and footer navs are labelled.
- Text over the photo must meet 4.5:1 contrast in both themes at 1440, 1024 and 820 px.

## Build order

| Slice  | Scope                                                                   | Needs                    |
| ------ | ----------------------------------------------------------------------- | ------------------------ |
| **W0** | `web/` app, hosting, CI (shared with the planner spec)                  | owner: hosting project   |
| **L1** | Landing page, with the pre-sign-in buttons (L2) — built 2026-12-02      | W0                       |
| **L2** | Cookbooks placeholder page — built 2026-12-02                           | W0                       |
| **L3** | Switch the buttons to "Open Meal Plan" and "Sign In" — built 2026-12-05 | web sign-in + planner S1 |

L1 and L2 need no sign-in, so they can ship before the planner.

## Testing

Static markup has no logic to unit-test. Checks: the `web/` build passes; every link on the page
resolves (legal pages, anchors, placeholder); screenshots at 390, 820 and 1440 px in light and
dark, plus one with reduced motion, compared with the boards.

## Open questions

1. ~~L1–L6~~ — accepted by the owner 2026-12-02.
2. **Address:** does the landing page live at `ocrecipes.com` with the app at `app.ocrecipes.com`
   (the parent spec's assumption), and is that one hosting project or two? How `site/` is deployed
   today was not traced.
3. ~~Headline~~ — settled by L1: the cookbook headline stays, under a "coming soon" label.

## Out of scope

The Cookbook Studio itself; prices; an email list; analytics; search-engine work beyond a title,
description and share image.
