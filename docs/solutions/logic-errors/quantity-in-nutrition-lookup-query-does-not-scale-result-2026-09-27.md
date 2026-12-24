---
title: "A quantity in a nutrition lookup query does not scale the result — CNF/USDA answer per 100 g whatever the query says, so \"2 eggs\" logged 470 kcal"
track: bug
category: logic-errors
tags: [architecture, ai-prompting, nutrition, unit-conversion, caching]
module: server
applies_to: [server/services/portion-nutrition.ts, server/services/food-nlp.ts, server/services/nutrition-lookup.ts, server/services/cooking-session.ts, server/routes/photos.ts, server/routes/beverages.ts, server/services/write-cards/food.ts, server/routes/nutrition.ts, client/hooks/usePhotoAnalysis.ts, client/lib/photo-upload.ts]
symptoms: ["A logged entry's calories are the food's per-100 g values regardless of the amount typed — \"2 eggs and toast\" = 470 + 305 kcal", "The lookup result carries servingSize \"100g\" while the UI shows the user's own quantity", "The only source that returns a per-serving value (API Ninjas) is the last-resort fallback, so the bug hides on the rare path that happens to work"]
created: 2026-09-27
last_updated: 2026-12-22
severity: high
---

# A quantity in a nutrition lookup query does not scale the result — CNF/USDA answer per 100 g whatever the query says, so "2 eggs" logged 470 kcal

## Problem

Quick Log (`server/services/food-nlp.ts`) asked the LLM for `{ name, quantity, unit }`, called `lookupNutrition(\`${quantity} ${unit} ${name}\`)`, and copied `calories`/`protein`/`carbs`/`fat`/`servingSize` straight into the parsed item. The client logged those as the portion. "2 eggs and toast" came back as egg 470 kcal + toast 305 kcal, both labelled `servingSize: "100g"`.

Three more callers had the same shape and were filed as P1 todos (#1119): photo analysis (`"${quantity} ${name}"`), cooking sessions (`"${quantity} ${unit} ${name}"`), and beverage logging (`"${oz}oz ${name}"`, written straight to the diary).

## Symptoms

- Every logged value is per 100 g: usually inflated for dense foods, deflated for drinks (a 16 oz latte = 27 kcal).
- `servingSize: "100g"` on an item whose quantity says "2 large".
- The quantity also degrades matching: "2 piece egg" matched a 470 kcal/100 g egg product, not whole egg.

## Root Cause

`lookupNutrition` tries CNF → USDA → API Ninjas. CNF and USDA return **per-100 g** values labelled `"100g"`, and a quantity inside the search text changes neither the values nor the basis. Only API Ninjas parses a quantity from the query and returns a per-serving amount (`servingSize: "<n>g"`). The callers assumed the quantity in the query did the scaling.

A second trap sits behind the obvious fix: the basis cannot be read from `source`. `getCachedNutrition` rewrites `source` to `"cache"` on every hit, so after the first lookup you cannot tell a per-100 g CNF row from a per-serving API Ninjas row by its source.

## Solution

Look up the **food** and scale **afterwards** (PR #1118, `toPortion` in `server/services/food-nlp.ts`):

1. The LLM also returns `grams` (whole-portion edible weight, bounded 0 < g ≤ 5000, validated per item so a bad value degrades one item) and a database-style `lookupName` (`"egg, chicken, whole, cooked"`).
2. Look up `lookupName ?? name`, never the quantity string.
3. Normalize through the weight in the result's **`servingSize`** (`parseServingGrams`), never `source`: `factor = grams / basisGrams`. A per-serving API Ninjas result is thereby divided back to per 100 g first and never scaled twice.
4. Scale with `scaleNutrients`. Unknown weight → per 100 g with `servingSize: "100 g (portion unknown)"`. An unweighable basis ("1 serving") → keep values and label as-is. Never silently per 100 g.

Measured live: "2 eggs and toast" → 141 + 92 kcal (5 of 5 runs); a can of coke 146; 1 cup of rice 208. The LLM's gram estimate needed reference weights in the prompt ("1 large egg ≈ 50, so 2 ≈ 100"); without them it drifted to 136 g for two eggs.

The new fields cost ~46 completion tokens per item. Measure `usage.completion_tokens` on a long multi-item phrase before shipping: 13 items needed 597 tokens and would have truncated at the old 500 cap, failing the whole parse.

### Scaling multiplies whatever the lookup matched: measure the bare names first

Before scaling, the per-100 g value of a wrong match is wrong by the food's density. After
scaling, it is wrong by density × portion. So scale a caller only after measuring what its
**bare names** match (the quantity is gone from the query, so matching changes too). Run
that through the real chain, in the caller's own name shape.

- Beverages (#1124): bare "coffee" matched instant powder (355 kcal/100 g). Scaled to 355 ml
  that would have logged ~1,260 kcal. Fixed with pinned lookup names per drink type.
- Cooking (#1127): bare "milk" matched dry milk powder. 1 cup would have logged 1,190 kcal.
  The user ruled to fix the matcher first (#1126, dehydrated forms lose near ties).
- Photos (#1129): "banana slices" hit dehydrated bananas on USDA (120 g → 415 kcal) and
  "water" a 42 kcal/100 g row. Fixed by asking the model for a `lookupName`, as Quick Log
  does. On the same 41 foods, ~14 matched better and ~3 worse.
- Measuring also surfaced a source defect that every caller already had: USDA SR Legacy
  energy was read in kJ (#1128, see
  [kj-to-kcal-conversion-nutrition-parsers](../conventions/kj-to-kcal-conversion-nutrition-parsers-2026-05-13.md)).

A clean scaling test suite proves none of this. Route tests mock the lookup, so only a live
before/after over real names shows what the user will log.

### Volume units need a density, and water is wrong for solids

A unit table that converts cups at 1 g/ml (water) doubles dry solids. 2 cups of flour
weighed 480 g (1,829 kcal); a cup of flour is ~125 g. 2 cups of spinach weighed 480 g
(110 kcal); real ~60 g. Cooking sessions (#1127) weigh volume units at 0.6 g/ml for the
ingredient's `grain`/`vegetable`/`fruit`/`protein` category and 1 g/ml for liquids
(`dairy`, `beverage`, `other`). Leafy greens are still ~4× high: a residual, disclosed. Read
unit tables with `Object.hasOwn`, since units are free text.

### A fifth caller, and why a "plausible vs the estimate" check did not catch it

The coach food card (`server/services/write-cards/food.ts`, added in #1812) had the same
copy-through shape: `lookupNutrition("1 egg large egg")`, values used as one unit. It carried
a guard, "refuse a lookup more than 3x from the model's per-unit calories", meant to catch a
per-100 g row. That guard only fires when the unit is far from 100 g. An egg is ~50 g, so
"Eggs, Grade A, Large, egg white" per 100 g (55 kcal, 10.7 g protein, 0 g fat) passed for one
egg (#1881).

- A range check on calories is not a basis check. Read the basis from `servingSize` and scale;
  the card now uses a lookup only when the unit label states its weight ("100 g",
  "cup (240 g)") and keeps the model's estimate for a counted unit.
- A 4/4/9 energy check (do the macros add up to the calories?) does not catch a wrong food
  either: the egg-white row adds up to 52 kcal against 55. What rejects it is comparing the
  protein/carbs/fat split with the estimate's.
- The card's test passed because its fixture used `servingSize: "1 large"`, a basis no source
  returns. Build lookup fixtures from a row a source really returned.

### A sixth caller, on the client, that the photo fix missed

PR #1129 fixed the photo **analyze and refine** routes only. The prep-method picker on the
same screen (`handlePrepMethodChange` in `client/hooks/usePhotoAnalysis.ts`) looked up
`"<method> <quantity> <name>"` through `GET /api/nutrition/lookup`, a pass-through of
`lookupNutrition`, and wrote the raw row over the scaled nutrition, which the log then saved.
Found 2026-12-22 by reading the code; "photos: fixed" above was wrong until then.

- The route now takes the portion (`quantity`, optional `grams`) and answers with
  `portionNutrition`. `quantity` switches scaling on, not `grams`: a food of unknown weight has
  no `grams` and must still come back marked "100 g (portion unknown)". A request with only
  `name` (manual product search, installed builds) keeps the raw row.
- Scaling alone would have changed little: with the quantity in the query, CNF matched 0 of 12
  foods and USDA 0 of the 6 tried before its rate limit. Without it CNF matched 7 of 12.
- Order matters too: "raw apple" matched rose-apple (25 kcal) and "boiled carrots" matched peas
  and carrots; "apple, raw" and "carrots, boiled" matched the right rows. Over 20 foods on CNF
  the database-style order was never worse.
- A `lookupName` already ends in a preparation, so adding the new one contradicts it and CNF,
  which needs every query word, finds nothing. Over 24 foods on CNF: display name + method
  matched 3, `lookupName` + method 0, `lookupName` with its old preparation removed + method
  13 (`prepLookupName` in `shared/constants/preparation.ts`). Renaming a food drops its
  `lookupName`, which describes the food the analysis saw.

## Prevention

- A server-side grep of `lookupNutrition` callers misses client code that reaches it through a
  route. Grep the client for `/api/nutrition/lookup` too.
- Any caller of `lookupNutrition` / `batchNutritionLookup` that logs or displays values must scale them to a known portion through the result's `servingSize`. Grep the callers when touching the lookup chain. The copy-through shape recurs.
- Test a per-100 g source, a per-serving source (no double scaling), a **cache hit** (`source: "cache"`), and the unknown-weight case. A mock returning strings with a `productName` field (the old test) exercises none of these.
- Before scaling a caller, print what each bare name it sends matches (row + kcal/100 g). A dense wrong row (powder, dehydrated, flour) is a stop-and-fix, not a disclosure.
- When a result is scaled, make sure every nutrient the caller persists is scaled. `scaleNutrients` computes fiber/sugar/sodium; a helper that returns only four fields silently leaves the rest per 100 g.

## Related Files

- `server/services/portion-nutrition.ts`: `scaleToGrams`, the shared per-100 g → portion conversion (all seven nutrients)
- `server/services/food-nlp.ts`: `toPortion`, `parseNaturalLanguageFood`
- `server/services/nutrition-lookup.ts`: `lookupNutrition`, source chain, cache
- `server/services/barcode-lookup.ts`: `parseServingGrams`, `scaleNutrients`
- `server/services/write-cards/food.ts`: `lookupPerUnit`, the coach food card (PR #1881)
- `server/routes/beverages.ts`: fixed by `todos/archive/P1-2026-09-27-beverage-log-uses-per-100g-nutrition-as-the-drink.md` (PR #1124)
- `server/services/cooking-session.ts`, `server/routes/photos.ts`: fixed by `todos/archive/P1-2026-09-27-photo-and-cooking-nutrition-use-per-100g-as-the-portion.md` (PR #1127 cooking; PR #1129 photo analyze + refine, which also asks the model for a `lookupName`, as Quick Log does)
- `client/hooks/usePhotoAnalysis.ts`, `server/routes/nutrition.ts`: the photo prep-method re-lookup, fixed 2026-12-22

## See Also

- [persisted-label-desyncs-from-its-scaled-companion-values](persisted-label-desyncs-from-its-scaled-companion-values-2026-07-16.md) — the same per-100 g vs per-serving basis mix-up, on the barcode cache write
- [food-name-matcher-whole-words-gold-set](food-name-matcher-whole-words-gold-set-2026-09-27.md) — why the looked-up food was often the wrong food, and how that was measured
