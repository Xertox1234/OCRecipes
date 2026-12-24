---
title: "Drink log: blame the nutrition lookup only when the lookup failed"
status: done
priority: low
created: 2026-12-22
updated: 2026-12-24
assignee:
labels: [deferred, client]
github_issue:
---

# Drink log: blame the nutrition lookup only when the lookup failed

## Summary

`beverageLogErrorMessage` picks its nutrition-lookup messages by HTTP status alone, so any 503 says "Nutrition lookup is temporarily unavailable", including a general outage.

## Background

Found by the confirmation review of PR #2438 and deferred, because a confirmation pass does not reopen review. A 503 from a proxy or a deploy carries no `NUTRITION_LOOKUP_FAILED` code, yet the user is told the nutrition lookup is down, even when logging water, which needs no lookup.

## Acceptance Criteria

- [x] A 503 without the `NUTRITION_LOOKUP_FAILED` code shows the generic "Couldn't log this drink. Please try again."
- [x] A 422 without that code also shows the generic message
- [x] A 422 and a 503 with that code keep their current messages
- [x] The network, duplicate-in-flight and 429 messages are unchanged
- [x] Tests cover the two no-code cases and fail before the fix

## Implementation Notes

- `beverageLogErrorMessage` is in `client/components/beverage-picker-utils.ts`.
- `server/routes/beverages.ts` sends `ErrorCode.NUTRITION_LOOKUP_FAILED` (`shared/constants/error-codes.ts`) with both 422 (not found) and 503 (lookup down). Check the code first, then split by status.
- Never show `ApiError.message` to the user: it is the raw response body.

## Scope Contract

- **Mechanisms to use:** `ApiError.code` and the shared `ErrorCode` constants
- **Files in scope:** `client/components/beverage-picker-utils.ts`, `client/components/__tests__/beverage-picker-utils.test.ts`
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None

## Risks

- None known

## Updates

### 2026-12-22

- Initial creation

### 2026-12-24

- `beverageLogErrorMessage` now gates the 422 and 503 messages on `NUTRITION_LOOKUP_FAILED`.
- Criterion 5 evidence: with the two new tests added and the helper unchanged, `npx vitest run client/components/__tests__/beverage-picker-utils.test.ts` failed both (2 failed, 18 passed); after the fix it and `BeveragePickerSheet.test.tsx` pass (29 passed).
