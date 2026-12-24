---
title: Dynamic Type overflow prevention with maxScale on fixed-height containers
track: knowledge
category: conventions
module: client
tags: [react-native, accessibility, dynamic-type, fonts, themedtext]
applies_to: [client/components/**/*.tsx, client/screens/**/*.tsx]
created: '2026-05-13'
last_updated: '2026-12-24'
---

# Dynamic Type overflow prevention with maxScale on fixed-height containers

## Rule

iOS Dynamic Type scales all `<Text>` by default — correct for accessibility. But text in **fixed-height containers** (tab bars, badges, chips, toasts) will overflow at extreme sizes. Use `ThemedText`'s `maxScale` prop to cap scaling.

## Examples

```typescript
import { MAX_FONT_SCALE_CONSTRAINED } from "@/constants/theme";

// Cap at 1.5x in a fixed-height badge
<ThemedText maxScale={MAX_FONT_SCALE_CONSTRAINED} style={styles.badgeLabel}>
  {label}
</ThemedText>
```

## Why

**Rules:**

- Always use `maxScale` on `ThemedText` — never pass `maxFontSizeMultiplier` directly (ThemedText strips it to prevent conflicts)
- Use `MAX_FONT_SCALE_CONSTRAINED` (1.5) for standard constrained containers; use a custom value (e.g. 1.3) for very tight spaces like camera overlays
- Never apply `maxScale` to body text in scrollable areas — that defeats the accessibility purpose
- Only constrain text that lives in a genuinely fixed-height layout (tab bar, badge pill, chip, toast, progress bar label)

## Fixed numbers around text that scales

Text grows with the system setting; a hard-coded row, height or line does not.
`FocusField`'s floating label showed three forms of this (2026-12-24):

- **A fixed row.** The label's 26pt row put it over the value from about 1.15x.
  `scaledLabelGeometry(fontScale)` now grows the row; the label stops at 2x and
  ends at `labelRight`, which a caller with a trailing control must pass.
- **A fixed `height` on the box.** Added padding then comes out of the value's
  space. A labelled field treats `height` as a minimum at large text.
- **A line height for one type size.** 18pt suits 14pt type and cut the top off
  16pt type, even at normal text. Use `labelledInputText(fontSize)`;
  `LABELLED_INPUT_TEXT` is its 14pt value.

Rows of choices or a name plus badge need a stacked layout instead: branch on
`stackCardRow(useWindowDimensions().fontScale)`, as `AllergenPicker` does. A
pill that becomes two lines also needs card corners.

Unit tests check these numbers but not whether glyphs are clipped or overlap.
Look at the screen with text typed in the field, at normal and largest sizes.

## Exceptions

Where it's applied: Tab bar labels, CalorieBudgetBar, Chip, VerificationBadge, AllergenBadge, FastingStreakBadge (compact), Toast, OfflineBanner, ScanScreen reticle text, HistoryScreen stat values.

**Deliberate exception: the Plan tab's week grid (owner decision 2026-11-22).** Day cells are ~100pt wide and fixed-height, so every grid text caps at `GRID_MAX_FONT_SCALE` (1.2x) in `client/components/meal-plan/WeekGridCell.tsx`. Screen readers get full cell labels and the day screen shows every meal at full size. Because a sighted large-text user would otherwise see truncated titles with no hint, `WeekGrid` shows a short line above the grid ("Tap a day to see it at full size") only when the system text size passes the cap (`isGridTextCapped`). The hint itself scales in full and is hidden from screen readers. Cell size and the 7-column layout do not change.

## Related Files

- `client/constants/theme.ts` — `MAX_FONT_SCALE_CONSTRAINED`
- `client/components/ThemedText.tsx`
- `client/components/FocusField.tsx`
- `client/components/text-input-utils.ts` — `scaledLabelGeometry`
- `client/components/field-focus-utils.ts` — `labelledInputText`
- `client/screens/meal-plan/RecipeBrowserScreen.tsx` — large-text search hint
