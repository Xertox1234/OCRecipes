---
title: "Manual product search reads a per-serving lookup row as per 100 g"
status: done
priority: low
created: 2026-12-22
updated: 2026-12-22
assignee:
labels: [deferred, client-state]
github_issue:
---

# Manual product search reads a per-serving lookup row as per 100 g

## Summary

`handleManualSearch` treats every `/api/nutrition/lookup` answer as per 100 g. An API Ninjas row (or a cached one) is per serving, so its serving maths is wrong.

## Background

Found while fixing the photo prep-method re-lookup (2026-12-22), by reading the code; not reproduced in the app. Low severity: CNF and USDA answer per 100 g and come first, and API Ninjas is the last resort. Out of scope there because it is a different screen and caller.

## Acceptance Criteria

- [x] A lookup row with `servingSize: "170g"` is converted to per 100 g before it becomes `per100g`
- [x] A `"100g"` row is unchanged
- [x] A basis with no weight ("1 serving") is not shown as 100 g
- [x] A test covers each case

## Implementation Notes

- `client/hooks/useNutritionLookup.ts`, `handleManualSearch`: builds `per100g` from the raw values and sets `servingInfo` to `{ displayLabel: "100g", grams: 100 }` whatever `data.servingSize` says.
- Server scaling already exists: `scaleToGrams` in `server/services/portion-nutrition.ts`, reached through the route's `quantity`/`grams` params.
- Background: `docs/solutions/logic-errors/quantity-in-nutrition-lookup-query-does-not-scale-result-2026-09-27.md`

## Dependencies

- None

## Risks

- A request with only `name` must keep its answer for installed app builds

## Updates

### 2026-12-22

- Initial creation

### 2026-12-22 (fixed)

- `normalizeLookupBasis` (`client/lib/serving-size-utils.ts`) reads the basis from `servingSize`: a known serving is kept as the starting choice, and per 100 g is derived from it. A basis with no weight keeps its own values, and the gram choices are hidden. Client only; the route is unchanged.
