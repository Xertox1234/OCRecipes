---
title: "CNF scorer: the length and many-parts penalties favour a short wrong row over CNF's canonical one"
status: done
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
      per-word list, fixes at least half of the gold-set misses above. Not met: measured, no
      such change fixes any of them (see the 2026-11-29 update)
- [x] The committed gold set (`fuzzyMatchCNF — committed gold set`) gains no new wrong
      or no-match entries, and the exact-residual-set assertion is updated
- [x] A before/after diff over a broad real-list query set (the gold set plus about 150
      common foods) is recorded in the PR, so other moved matches are visible
- [x] Decide whether the existing patches (dehydrated, Spices exemption, species,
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

### 2026-11-29 (measured; closed with no code change, owner decision)

The premise was wrong. The length and part penalties are not the shared cause of these
misses. Measured against the real 5,690-row CNF EN list, using the 70-entry gold set and 144
broad queries (the gold set plus common foods, dairy, flavours, eggs and meats). Each
direction replaced the current penalty in a scratch copy of `scoreCNFMatch`:

| Direction                                                                                | Gold misses fixed | Other effects on the 144 queries                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Charge length only for description words the query did not match (0.06 or 0.12 per word) | 0 of 11           | "milk, whole" breaks (to buttermilk); 21 results move, mostly between equal siblings (Florida → California avocado, white → yellow corn). Worse: "potato" → "Potato, O'brien", "turkey" → giblets. Better: only "egg, raw" → whole egg |
| Charge parts only when they hold no query word                                           | 0                 | 1 sideways move ("turkey sausage")                                                                                                                                                                                                     |
| +2 when the query's comma parts appear, in order, as whole description parts             | 0                 | 1 better ("ice cream, vanilla" → the ice cream row), 1 worse ("milk, dry" → dry buttermilk)                                                                                                                                            |
| Combinations of the above                                                                | 0                 | 24 to 25 moves, "milk, whole" broken                                                                                                                                                                                                   |

What each miss actually loses on:

- "salmon": "Fish oil, salmon" is a different food (an oil), not a wordier name. The fish rows
  lose 0.64, the length and part penalties combined, but no length change tried flips it
  without the churn above.
- "rice": "Rice, Spanish rice" gets the head-part edge. CNF files plain rice under the
  category head "Grains, rice, …".
- "chicken breast": the plain row is "Chicken, broiler, breast, meat, …", so no comma part
  holds both query words. "Deli-meat, chicken breast, …" has one that does.
- "cherries": "Candied foods, cherries" matches the plural exactly (1.0). "Cherry, sweet, raw"
  is a 0.8 singular/plural match.
- "taco"/"tacos"/"1 taco": the expected "Fast foods, mexican, taco with beef, cheese and
  lettuce, soft" is a long dish name. "Snacks, tortilla chips, taco" has an exact "taco" part.
- "cocoa", "currant"/"currants", bare "egg": the label is arguable. The winners are fresh
  currants, hot chocolate and an egg yolk row, against a gold label of dried currants, cocoa
  powder and a whole egg.
- Not in the gold set: "whole milk" and "chocolate milk" lose to a flavoured row and a milk
  shake. The cause is word order and the dish row's exact parts, not length.

Criterion 1 not met: no general length or part-count change fixes any of the 11 misses (table above).

Decision: no general scorer change. The existing patches (dehydrated, Spices exemption,
species, flavour) stay, since nothing replaced them. A future fix should take one cause above
(category head, split parts, plural spelling) as its own measured rule, the way #2124 and #2128
did. Each needs a two-sided test and a before/after diff of the broad query set.
