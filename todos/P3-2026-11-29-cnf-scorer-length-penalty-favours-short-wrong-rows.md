---
title: "CNF scorer: the length and many-parts penalties favour a short wrong row over CNF's canonical one"
status: backlog
priority: low
created: 2026-11-29
updated: 2026-11-29
assignee:
labels: [deferred, nutrition]
github_issue:
---

# CNF scorer: the length and many-parts penalties favour a short wrong row over CNF's canonical one

## Summary

`scoreCNFMatch` subtracts `length / 100` and `0.5` per comma part beyond three. CNF's plain,
canonical rows tend to have long, many-part names ("Milk, fluid, whole, pasteurized,
homogenized, 3.25% M.F."; "Egg, chicken, whole, fresh or frozen, raw"), so a shorter variant
or dish often wins. Since 2026-09 each case has been patched with a one-off penalty
(dehydrated forms, the Spices exemption, uncommon species in #2124, flavours in #2128). The
misses below share this cause and are still open.

## Background

Measured against the real 5,690-row CNF EN list (2026-11-28). These are the 11 wrong entries
in the committed gold set, plus two seen while measuring #2128:

- bare "egg" → "Egg, chicken, yolk, cooked"; "eggs" → "Fish, salmon, native, eggs, raw"
- "rice" → "Rice, Spanish rice"; "taco", "tacos" and "1 taco" → short dish or snack rows
- "salmon" → "Fish oil, salmon"; "chicken breast" → a deli-meat row
- "cocoa", "currant"/"currants", "cherries" → a processed or plural-spelled sibling
- "whole milk" (in that word order) → "Milk, fluid, chocolate, whole"
- "chocolate milk" → "Milk shake, chocolate, thick"
- Near miss: "milk, whole" beats buttermilk by only 0.01 (`scoreCNFMatch` comment)
- Near miss: bare "ice cream" picks the chocolate ice cream row, 0.47 ahead of
  "Ice cream cone, …"

Not measured: how often these query shapes reach CNF in production (lookup logs).

## Acceptance Criteria

- [ ] A general change to how name length and part count are weighed, not another
      per-word list, fixes at least half of the gold-set misses above
- [ ] The committed gold set (`fuzzyMatchCNF — committed gold set`) gains no new wrong
      or no-match entries, and the exact-residual-set assertion is updated
- [ ] A before/after diff over a broad real-list query set (the gold set plus about 150
      common foods) is recorded in the PR, so other moved matches are visible
- [ ] Decide whether the existing patches (dehydrated, Spices exemption, species,
      flavour) are still needed after the change, and remove any that are not

## Implementation Notes

- `scoreCNFMatch` and its helpers in `server/services/cnf-lookup.ts`; word helpers in
  `server/services/food-query-words.ts`.
- Candidate directions, none measured yet:
  - charge length only for words the query did not match;
  - charge for unmatched qualifier parts rather than total parts;
  - give a bonus when the query's comma parts each equal a description part, in order.
- Measure on the full list before choosing. The PR #2124 and #2128 sessions scored the
  real list with a scratch copy of the scorer, with `scoreCNFMatch` exported, against the
  downloaded EN list
  (`https://food-nutrition.canada.ca/api/canadian-nutrient-file/food/?lang=en&type=json`).
- The test subset in `nutrition-lookup.test.ts` must keep reproducing the full-list
  result for every gold-set query.

## Dependencies

- None.

## Risks

- This changes every CNF match, including barcode cross-validation and the Scan screen.
  The broad before/after diff is the regression check.

## Updates

### 2026-11-29

- Initial creation (deferred after the duck egg (#2124) and whole milk (#2128) fixes).
