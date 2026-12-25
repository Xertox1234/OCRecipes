---
title: "Home and the recipe wizard at the largest text sizes"
status: backlog
priority: low
created: 2026-12-24
updated: 2026-12-24
assignee:
labels: [deferred, accessibility]
github_issue:
human_led: true
blocked_reason: "Home may be redesigned first (reopened 2026-12-24, no direction picked), and the result needs an on-screen check at the largest text size"
---

# Home and the recipe wizard at the largest text sizes

## Summary

At the largest iOS text size the recipe wizard's first step hides its own field,
and Home cuts off the calorie total and some row titles.

## Background

Seen in the iPhone 17e simulator on 2026-12-24 while checking form labels at
large text. None of it shows at normal text.

- **Recipe wizard, step 1:** the pinned heading and the pinned "Next" button fill
  the screen, so the title field cannot be reached. The button also runs under
  the tab bar.
- **Home, calorie bar pinned at the top after scrolling:** "0 of 1,949 kcal" runs
  off both edges, so the calories eaten are not visible.
- **Home, action rows:** "Meal Plan", "Grocery List" and others end in "…".
- **Home, "Scan a barcode…" tip:** it covers most of the screen and breaks
  "barcode" across two lines.

## Acceptance Criteria

- [ ] At the largest text size the wizard's title field can be reached and typed in, and the "Next" button is fully visible
- [ ] The pinned calorie bar shows the whole total at the largest text size
- [ ] Home action row titles are shown in full at the largest text size
- [ ] The scan tip does not break a word across lines or cover most of the screen
- [ ] Normal text size looks the same as before
- [ ] Checked in the iOS simulator at normal and largest text

## Implementation Notes

- `client/components/recipe-wizard/WizardShell.tsx`: at large text, let the
  heading scroll with the step (`stepContent` is `flex: 1` between two pinned blocks).
- `client/screens/HomeScreen.tsx`: the pinned bar around the "Tap for details." label.
- `client/components/home/ActionRow.tsx`: `numberOfLines={1}` on the label.
- Branch on `stackCardRow(useWindowDimensions().fontScale)`; see
  `docs/solutions/conventions/dynamic-type-overflow-prevention-2026-05-13.md`.

## Dependencies

- The app redesign was reopened on 2026-12-24. If Home is redesigned first, only
  the wizard item is left.
