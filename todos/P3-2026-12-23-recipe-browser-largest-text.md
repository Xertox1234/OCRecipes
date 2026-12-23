---
title: "Browse Recipes: + Add, See all and the search hint are cut off at the largest text sizes"
status: backlog
priority: low
created: 2026-12-23
updated: 2026-12-23
assignee:
labels: [accessibility, client]
github_issue:
---

# Browse Recipes: + Add, See all and the search hint are cut off at the largest text sizes

## Summary

At the largest iOS text size, three things on the Browse Recipes screen don't fit.

## Background

Seen on 2026-12-23 on the iPhone 17 Pro simulator (dark mode, `accessibility-extra-extra-extra-large`) while checking "Add a meal" from the Coach's full week. The faults are in the screen's existing layout, not in that change, but the Coach now sends people to this screen. All three controls keep their screen-reader labels.

- "+ Add" (beside the filter chips): only the top of the word shows.
- "See all" beside a row's heading runs off the right edge.
- The "Search recipes" hint runs under the microphone and off the edge.

## Acceptance Criteria

- [ ] At the largest text size, "+ Add" and "See all" are fully readable and tappable.
- [ ] The search hint no longer overlaps the microphone.
- [ ] No change at the default text size.
- [ ] Checked on the iOS simulator in light and dark.

## Implementation Notes

`client/screens/meal-plan/RecipeBrowserScreen.tsx` and the discovery rows it draws. The filter chips on this screen already limit how far their text grows; the "+ Add" text beside them does not. A row heading and its "See all" can stack at large text.

## Scope Contract

- `client/screens/meal-plan/RecipeBrowserScreen.tsx`
- `client/components/meal-plan/`

## Updates

### 2026-12-23

- Filed from the Phase 4 "Add a meal" check.
