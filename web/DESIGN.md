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
