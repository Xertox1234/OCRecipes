---
title: "Label calorie range: two misreads it still lets through"
status: done
priority: low
created: 2026-11-26
updated: 2026-12-01
assignee:
labels: [deferred, server]
github_issue:
---

# Label calorie range: two misreads it still lets through

## Summary

`labelEnergyAgrees` in `shared/lib/label-energy.ts` guards the Coach's label
reads: the phone read, the server photo read, and the `/label` endpoint. The
nutrition review's confirmation pass found two low misreads it still accepts.
The owner chose a fix for both on 2026-12-01 (see Acceptance Criteria).

## Background

1. **Carbs with fibre unread count for nothing in the floor.** This is so EU
   labels, which list fibre outside the carbs, and sugar-alcohol bars are
   never refused. The `/label` body has no fibre field, so that endpoint always
   checks this way, and so does the server photo read when the model returns
   no fibre. A carb-heavy, low-fat label that loses a digit gets through:
   200 kcal with 50 g carbs, 1 g protein and 0 fat, read as "20".
2. **The 250 kcal alcohol room swallows kilojoules on small foods.** On the
   server and `/label` paths, kJ read as kcal passes when the macros make about
   95 kcal or less. For example, a 60 kcal snack read as 251 is logged. A
   ratio test alone can't tell this from light beer.

This is a label-read plausibility check (did the reader get the number right),
not the Coach's calorie safety screen; the "stop tightening the calorie screen"
ruling does not apply to it.

## Acceptance Criteria

- [x] Gap 1 (owner 2026-12-01: count them at 1.5 kcal a gram, no API change): when fibre was not read, carbs add 1.5 kcal a gram to the floor instead of 0. The 200-kcal / 50 g carbs, 1 g protein, 0 fat label read as "20" is refused on the `/label` path.
- [x] Every existing accept row in `shared/lib/__tests__/label-energy.test.ts` (fibre cereal, bran cereal with fibre unread, protein bar, keto bar, both beers, seltzer, spirits, peanut butter and the rest) still passes unchanged.
- [x] Gap 2 (owner 2026-12-01: fix it): the 250 kcal alcohol room applies only to drink-like macros: fat ≤ 0.5 g and protein ≤ 2 g. A 60 kcal snack (1 g protein, 10 g carbs, 2 g fat) read as 251 is refused; the existing "a beer" (1.6 g protein) and "a light beer" (1 g protein) rows still pass.
- [x] New test rows for both misreads, plus a row that documents a per-100 g erythritol-type sweetener (about 0 kcal, 100 g carbs, fibre unread) as refused: a known, accepted cost of the 1.5 kcal/g floor.

## Implementation Notes

- Gap 1: the floor is `fewestCalories` at `shared/lib/label-energy.ts:34-41`; its `m.fibre === null || m.fibre === undefined` branch returns 0. Change only that branch to `1.5 * carbs` and update the doc comment above it. The read-fibre branch (`2 * Math.max(0, carbs - m.fibre)`) stays.
- Why 1.5 and not 1 (measured 2026-12-01 against the formula): refusal is `kcal < 0.75 * floor - 30`. At 1 kcal/g the floor is 54 and the threshold 10.5, so "20" passes; refusal needs more than about 1.25 kcal/g. At 1.5 every existing row in the test file passes both as written and with fibre treated as unread (how the `/label` path sees them).
- Gap 2: `ALCOHOL_ALLOWANCE` (`:44`) is added in `labelEnergyAgrees` (`:52-65`). Gate it on fat ≤ 0.5 g and protein ≤ 2 g (beer lists 1–1.6 g protein a can) and say why in a comment. A fat-free snack still gets the room; that is accepted. The existing `{ alcohol }` option (the phone read passes `false`) keeps working.
- No change to `client/lib/coach-label-pre-read.ts` or `server/routes/chat-barcode.ts`; the owner chose the no-API-change option.
- TDD: write the failing "20" and "251" rows first.
- Review: ai-reviewer (nutrition logic).

## Scope Contract

- **Mechanisms to use:** the existing floor/ceiling maths only.
- **Files in scope:** `shared/lib/label-energy.ts`, `shared/lib/__tests__/label-energy.test.ts`.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Risks

- A floor that is too high refuses real labels. The existing accept rows are the control; if one fails, stop and ask the owner rather than changing the rate or editing the row (below about 1.25 kcal/g the "20" case is no longer caught).

## Updates

### 2026-11-26

- Initial creation (nutrition review confirmation pass).

### 2026-12-01

- Owner triage: gap 1 → count unread-fibre carbs at about 1 kcal a gram (no API change); gap 2 → fix, alcohol room only when fat and protein are about 0. Rewritten to the template with those decisions as criteria.
- Correction (owner, same day, after review): 1 kcal/g does not catch the "20" misread (threshold 10.5); owner chose 1.5 kcal/g. Alcohol-room tolerance set to fat ≤ 0.5 g, protein ≤ 2 g so the existing beer rows pass. Both checked by running the formula on every test row.

### 2026-12-02

- Criterion 1 evidence: `shared/lib/__tests__/label-energy.test.ts` "refuses a carb-heavy label that lost a digit, fibre unread" (fibre null and field absent).
- Criterion 2 evidence: all listed accept rows unchanged and green. Not met as worded for one non-row assertion: the "without the alcohol room" test's `misread` fixture (250 kcal, 5 g protein, 31 g carbs, 2 g fat) was asserted accepted with the alcohol room; gap 2 (not drink-like) now refuses it, so that expectation flipped to refused and a beer row carries the `{ alcohol }` toggle check. needs a person: confirm that flip is intended.
- Criterion 3 evidence: "refuses kilojoules read as calories on a small food"; beer rows still pass.
- Criterion 4 evidence: the three "weak spots" rows incl. the erythritol sweetener.
