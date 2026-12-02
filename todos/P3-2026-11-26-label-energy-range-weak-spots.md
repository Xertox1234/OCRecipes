---
title: "Label calorie range: two misreads it still lets through"
status: backlog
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

- [ ] Gap 1 (owner 2026-12-01: count them at about 1 kcal a gram, no API change): when fibre was not read, carbs add about 1 kcal a gram to the floor instead of 0. The 200-kcal / 50 g carbs label read as "20" is refused on the `/label` path.
- [ ] The fibre-cereal, EU-label and keto-bar rows in `shared/lib/__tests__/label-energy.test.ts` still pass unchanged.
- [ ] Gap 2 (owner 2026-12-01: fix it): the 250 kcal alcohol room applies only when fat and protein are both about 0. A 60 kcal snack with fat or protein read as 251 is refused; a light beer (no fat, no protein) still passes.
- [ ] New test rows for both misreads and the light-beer control in `shared/lib/__tests__/label-energy.test.ts`.

## Implementation Notes

- Gap 1: the floor's carb term is at `shared/lib/label-energy.ts:31-39` (`m.fibre === null || m.fibre === undefined` gives the "every carb as fibre" case). Change only that branch to about 1 kcal a gram; the read-fibre branch (`2 * Math.max(0, carbs - m.fibre)`) stays.
- Gap 2: `ALCOHOL_ALLOWANCE` (`:44`) is added in `labelEnergyAgrees` (`:52-65`). Gate it on fat and protein both being about 0 (pick a small tolerance such as ≤ 0.5 g and say why in a comment). The existing `{ alcohol }` option (the phone read passes `false`) keeps working.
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

- A floor that is too high refuses real labels. The keto-bar and EU-label rows are the control; if one fails, lower the per-gram figure rather than editing the row.

## Updates

### 2026-11-26

- Initial creation (nutrition review confirmation pass).

### 2026-12-01

- Owner triage: gap 1 → count unread-fibre carbs at about 1 kcal a gram (no API change); gap 2 → fix, alcohol room only when fat and protein are about 0. Rewritten to the template with those decisions as criteria.
