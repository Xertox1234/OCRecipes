---
title: "Receipt scan saves savings and gift-card lines as pantry food"
status: backlog
priority: low
created: 2026-12-25
updated: 2026-12-25
assignee:
labels: [deferred, ai]
github_issue:
---

# Receipt scan saves savings and gift-card lines as pantry food

## Summary

Lines on a receipt that are not things you bought ("YOU SAVED $…", "$ GC") come back as food and end up in the pantry.

## Background

Seen on 2026-12-25 in a real pantry on a phone. `RECEIPT_ANALYSIS_PROMPT` in `server/services/receipt-analysis.ts` gives bags, cleaning supplies, household items and health/beauty products as its non-food examples. It never mentions savings, discounts, coupons, gift cards, tax or totals. The service then keeps every line the model marked `isFood: true`.

## Acceptance Criteria

- [ ] Lines whose printed text is a saving, discount, coupon, gift card, tax, deposit, subtotal, total or payment are not returned as items.
- [ ] A real food whose name contains one of those words is kept (for example "Total 0% Greek yogurt", "Gift basket fruit").
- [ ] Tests cover both, on the service's output.

## Implementation Notes

- Two layers: name these lines in the prompt's rule 3, and drop them after parsing by `originalName` (the text as printed), matching whole phrases such as `YOU SAVED`, `GIFT CARD`, `SUBTOTAL`.
- The filter can be tested for free. Checking the prompt needs a paid run on real receipts: quote the cost and ask the owner first.

## Scope Contract

- **Files in scope:** `server/services/receipt-analysis.ts`, `server/services/__tests__/receipt-analysis.test.ts`
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None

## Risks

- A filter that is too wide hides real food. Prefer letting one odd line through.

## Updates

### 2026-12-25

- Initial creation
