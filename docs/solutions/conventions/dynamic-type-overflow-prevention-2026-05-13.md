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

## When the text cannot be capped from the caller

`FocusField`'s floating label is absolutely positioned with only `left`, has no
`right` bound and takes no scale cap, so at large text it runs under a trailing
control. A caller that may not change the shared field can, from
`stackCardRow(useWindowDimensions().fontScale)`, pass no `label` and put a short
hint in the input's `placeholder`, which the input's own width bounds. Without a
label `FocusField` also drops its 56pt minimum height and the input no longer
needs `LABELLED_INPUT_TEXT`, so the caller sets both.

## Exceptions

Where it's applied: Tab bar labels, CalorieBudgetBar, Chip, VerificationBadge, AllergenBadge, FastingStreakBadge (compact), Toast, OfflineBanner, ScanScreen reticle text, HistoryScreen stat values.

**Deliberate exception: the Plan tab's week grid (owner decision 2026-11-22).** Day cells are ~100pt wide and fixed-height, so every grid text caps at `GRID_MAX_FONT_SCALE` (1.2x) in `client/components/meal-plan/WeekGridCell.tsx`. Screen readers get full cell labels and the day screen shows every meal at full size. Because a sighted large-text user would otherwise see truncated titles with no hint, `WeekGrid` shows a short line above the grid ("Tap a day to see it at full size") only when the system text size passes the cap (`isGridTextCapped`). The hint itself scales in full and is hidden from screen readers. Cell size and the 7-column layout do not change.

## Related Files

- `client/constants/theme.ts` — `MAX_FONT_SCALE_CONSTRAINED`
- `client/components/ThemedText.tsx`
- `client/components/FocusField.tsx`
- `client/screens/meal-plan/RecipeBrowserScreen.tsx` — large-text search hint
