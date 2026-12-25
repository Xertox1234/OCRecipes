---
title: "Lowering a shared width cap strands every threshold above it: the wide layout silently stops existing"
track: bug
category: logic-errors
tags: [design-system, react-native, tablet, layout, breakpoint, max-width]
module: client
applies_to: ["client/constants/theme.ts", "client/components/**/*-utils.ts"]
symptoms: ["A tablet shows the phone layout, stretched, after an unrelated font or spacing change", "Every test of the wide layout still passes, because it passes its own hard-coded width"]
created: 2026-12-25
severity: medium
---

# Lowering a shared width cap strands every threshold above it

## Problem

`MAX_CONTENT_WIDTH` (`client/constants/theme.ts`) went from 680 to 560 with a narrower font. The week
plan switched to its tablet layout at 600. No screen could be 600 wide any more, so an iPad fell back
to three stretched columns. Tests, type check and lint all passed.

## Root Cause

The cap and the threshold depend on each other but sat in two files with nothing joining them. The
layout's tests used `getGridLayout(600)` and `getGridLayout(680)`: right answers for widths the app no
longer produced.

## Solution

- Search for the consumers of the measured width (`useContentWidth()`), and for `_MIN_WIDTH`, before
  changing the cap.
- Test the wide layout at the cap itself, not at a number: `getGridLayout(MAX_CONTENT_WIDTH)`.

## Prevention

A breakpoint compared against a capped width needs one test that reads the cap from its constant and
expects the wide side. It fails the moment the two drift apart.

## Related Files

- `client/components/meal-plan/week-grid-utils.ts` — `GRID_WIDE_MIN_WIDTH`
- `client/components/meal-plan/__tests__/week-grid-utils.test.ts`
