---
title: "A box that grows with its text needs a fixed concentric corner radius, not BorderRadius.full — the full curve cuts across buttons in its corners"
track: knowledge
category: design-patterns
module: client
tags: [design-system, react-native, borderradius, composer, multiline]
applies_to: ["client/components/**/*.tsx"]
symptoms: ["A multiline input styled as a pill: at 2–3 lines the round buttons in its corners poke out past the edge", "borderRadius: BorderRadius.full on a container whose height follows its content"]
created: 2026-12-16
---

# A box that grows with its text needs a fixed concentric corner radius, not BorderRadius.full

## When this applies

A container is a pill at one line, grows taller as its text wraps, and holds controls in its corners. The Coach message box has "+" at bottom-left, and the mic and Send at bottom-right, all 44pt circles inset 4pt.

## Why

`BorderRadius.full` (9999) is clamped by React Native to half the box's height, so the curve's radius grows as the box grows. At one line (52pt tall) the curve is 26pt and wraps the 44pt buttons. At three lines the curve is far larger and its arc crosses the bottom corners, where the buttons sit. On the owner's Samsung, "+" and Send poked out of the box (#2370).

A fixed radius equal to the corner button's radius plus its inset (22 + 4 = 26) keeps the box's corner and the button's edge concentric at any height. One line still reads as a pill, because 26 is half of 52.

## Examples

```ts
// client/components/coach/CoachChatBase.tsx
/** The round buttons in the capsule (44pt) and their inset, as one corner. */
const CAPSULE_RADIUS = 44 / 2 + Spacing.xs;

field: { borderRadius: CAPSULE_RADIUS /* not BorderRadius.full */ },
```

The constant is named for what it follows and spells out its derivation, so it isn't the unexplained arithmetic the [named BorderRadius convention](../conventions/use-named-borderradius-not-magic-numbers-2026-05-12.md) bans. If a second component needs the same corner, move it to `BorderRadius` in `theme.ts`.

## Exceptions

- A box that never grows (a single-line field, a chip) can keep `BorderRadius.full`.
- With no controls in its corners, a growing box may take any fixed radius. The concentric value matters only where something round sits in the corner.

## Related Files

- `client/components/coach/CoachChatBase.tsx` — `CAPSULE_RADIUS`, the composer field style
- `client/components/coach/__tests__/CoachChatBase.test.tsx` — pins the 26px radius

## See Also

- [Use named BorderRadius constants](../conventions/use-named-borderradius-not-magic-numbers-2026-05-12.md) — when a derived value gets a theme name
