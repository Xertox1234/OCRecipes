---
title: "A snapping horizontal grid ends on a partial column — pad the content so its scroll end is a whole number of snap steps"
track: bug
category: logic-errors
tags: [react-native, design-system, layout, scrollview]
module: client
applies_to: ["client/components/meal-plan/week-grid-utils.ts", "client/components/meal-plan/WeekGrid.tsx", "client/**/*.tsx"]
symptoms: ["Late in the week the Plan grid opens with a sliver of the previous day pressed against the meal labels", "Swiping a snapping list to its end leaves part of an item cut off at the left"]
created: '2026-12-12'
severity: low
---

# A snapping horizontal grid ends on a partial column — pad the content so its scroll end is a whole number of snap steps

## Problem

The Plan tab's week grid scrolls seven day columns sideways beside a fixed
column of meal labels, with `snapToInterval` set to one column plus its gap.
From Thursday to Saturday it opened at the furthest point it could scroll, and
a few points of the previous day showed between the labels and the first
whole column.

## Symptoms

- On a 402pt phone the scroll end was 398pt: 3.9 snap steps of 102pt.
- The same partial column showed when the user swiped to the end by hand.

## Root Cause

On iOS, `snapToInterval` always lets the content reach its true end (content
width minus visible width), even when that is not a multiple of the interval.
The grid's end padding was a fixed 16pt gutter, so the end landed between
snap points. Clamping the opening offset to that end
(`Math.min(index × stride, maxOffset)`) reproduced the same position.

## Solution

`getGridLayout(width)` in `client/components/meal-plan/week-grid-utils.ts`
sets the end padding to `gap + peek + the rounding remainder` of the column
width. Then content width minus visible width equals exactly
`(7 − visibleColumns) × stride`, so the scroll end IS a snap point, and the
opening offset is `min(todayIndex, 7 − visibleColumns) × stride`, which keeps
today fully in view. Tests assert the identity at seven widths, and assert a
whole-column offset with today visible on every weekday.

## Prevention

Applies when items are narrow relative to the viewport, and especially beside
a fixed column, where the sliver reads as a broken grid. It does NOT apply to
the one-card-and-a-peek carousels (`RecipeCarousel`, `CuratedRecipeCarousel`,
`PresetRecipeRow`: cards at 85% or 72% of the width). Their end, with the last
card flush right and part of the previous one showing at the left, mirrors how
they open, and is the normal look of a card carousel.

## Related Files

- `client/components/meal-plan/week-grid-utils.ts` (`getGridLayout`, `getInitialScrollOffset`)
- `client/components/meal-plan/WeekGrid.tsx`
- `client/components/meal-plan/__tests__/week-grid-utils.test.ts`

## See Also

- PR #2305 (meal plan audit fixes)
