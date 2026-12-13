---
title: "Link-coloured text on a tint of the link colour fails contrast — the tint pulls the background toward the text"
track: bug
category: logic-errors
tags: [design-system, accessibility, contrast, wcag, theme, dark-mode, react-native]
module: client
applies_to: ["client/constants/theme.ts", "client/**/*.tsx"]
symptoms: ["A chip or button label in the link colour reads faint on its own pale orange chip", "Contrast for a chip label measures 4.42:1 on the light page background", "The same chip passes in light mode but fails on a dark card"]
created: '2026-12-12'
severity: medium
---

# Link-coloured text on a tint of the link colour fails contrast — the tint pulls the background toward the text

## Problem

The common chip and secondary-button look in the client is a pale tint of the
link colour with a link-coloured label: `backgroundColor:
withOpacity(theme.link, 0.1)` and `color: theme.link`. The meal plan audit
(2026-12-12) measured the Plan tab's top chips at 4.42:1, under the 4.5:1 that
12–14pt labels need. A survey then found nine more labels built the same way
(Cookbook "Add Recipes", Pantry "Scan Receipt", recipe detail "Remix" and
"Start Cooking", Home recent-action chips, diet tags, the adjusted servings
count, the "Suggest" chip, and the Substitution "Ratio" chip).

## Symptoms

- Light mode, on `backgroundRoot`: 4.42:1 at a 0.1 tint.
- Dark mode, on a `surface` card (`#2C2420`): 4.15:1 at a 0.1 tint; even 0.06
  gives 4.39:1.

## Root Cause

A tint of colour X composited over the page makes the background closer to X,
so text in X always loses contrast on it, and loses more as the opacity
rises. `link` itself has little headroom: 5.09:1 on light `backgroundRoot`,
4.78:1 on dark `surface`, 4.43:1 on light `backgroundSecondary`. The design
rule said "use `withOpacity(theme.link, …)` tints" with no ceiling, and the
0.1 literal was copied from one chip to the next.

## Solution

`LINK_TEXT_TINT_OPACITY = 0.04` in `client/constants/theme.ts`: the largest
tint that keeps link text at 4.5:1 on `backgroundRoot` and `surface` in both
themes (tightest: dark surface, 4.54:1). Every tint that carries link TEXT
uses it; tints behind only an icon keep 0.1 (icons need 3:1). On light
`backgroundSecondary` untinted link text already fails: use
`theme.linkOnSecondary` there.

Measured with sRGB relative luminance and alpha compositing
(`test/utils/wcag-contrast.ts` → `compositeOver`). Control: `#777` on white
reads 4.48 (a fail).

## Prevention

- `client/constants/__tests__/theme.test.ts` → "link text on its own tint":
  the constant passes on both surfaces in both themes, and a control asserts
  the old 0.1 fails, so the test cannot pass vacuously.
- `docs/rules/design-system.md` names the constant.
- Not guarded: a NEW chip written with a literal opacity. A source scan would
  have to pair a tint with the text colour inside it, which a regex cannot do
  reliably; the rule is injected on every client edit instead.

## Follow-up sweep (same day)

The first survey grepped `withOpacity(theme.link, 0.1)` and found 10 sites. A
second pass over every opacity (65 more tints) found 19 more with link text,
including Chip's outline variant, written `selected ? 0.06 : 0` — invisible to
any search for a literal. **Sweep by the call shape** (`withOpacity(theme.link,`
with any argument; also `${theme.link}1A`-style hex suffixes), never by one
written value.

It also found surfaces where no translucent link tint passes, because the
tint picks up what is underneath:

| Under the chip | untinted | 0.04 tint |
| --- | --- | --- |
| light `backgroundSecondary` | 4.43 | 4.22 (`linkOnSecondary` 4.41) |
| light `text@0.04` panel over root | 4.70 | 4.45 |
| dark `text@0.04` panel over a surface card | 4.30 | 4.06 |

So a shared component (Chip, used in 23 places), or a chip or badge on one of
those surfaces, takes `theme.linkTintSolid`: the 0.04 tint baked over
`backgroundRoot` as an opaque colour (#F7EFE8 / #261C16, link 4.82 / 5.24:1
on any surface). `theme.test.ts` pins the token to that definition, and
`chip-utils.test.ts` checks every Chip variant × state × theme on five
surfaces, plus that each selectable variant keeps a cue besides the fill (a
0.04 fill alone does not read as "selected").

## Related Files

- `client/constants/theme.ts` (`LINK_TEXT_TINT_OPACITY`)
- `client/constants/__tests__/theme.test.ts`
- The ten call sites: `grep -rn "LINK_TEXT_TINT_OPACITY" client`

## See Also

- `docs/solutions/logic-errors/status-tone-used-as-both-text-and-fill-fails-contrast-2026-11-21.md`
  (the same family: one colour token used where two roles need two values)
