---
title: "Test that a refused duplicate drink log stays quiet after the sheet closes"
status: done
priority: low
created: 2026-12-22
updated: 2026-12-24
assignee:
labels: [deferred, testing]
github_issue:
---

# Test that a refused duplicate drink log stays quiet after the sheet closes

## Summary

`BeveragePickerSheet` skips the "wasn't logged" toast when a duplicate log is refused after the sheet closed. No test covers that branch.

## Background

Found by the confirmation review of PR #2438 and deferred, because a confirmation pass does not reopen review. The only closed-sheet rejection under test is a `TypeError`, so removing the `!isDuplicateInFlight(err)` guard should leave the suite green. The user would then be told a drink "wasn't logged" while it is still being saved.

## Acceptance Criteria

- [x] A test closes the sheet, rejects the pending log with `new ApiError("409: {}", "REQUEST_IN_FLIGHT", 409)`, and asserts that the error toast was not called
- [x] The test fails when the `!isDuplicateInFlight(err)` guard is removed, and passes with it

## Implementation Notes

- The guard is in the `catch` of `logBeverage` in `client/components/BeveragePickerSheet.tsx`.
- Model the test on "a log that fails after the sheet was closed says so in a toast and does not touch a newer log" in the same test file.
- No production code change is expected.

## Scope Contract

- **Mechanisms to use:** the existing sheet, `apiRequest` and toast mocks in the test file
- **Files in scope:** `client/components/__tests__/BeveragePickerSheet.test.tsx`
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None

## Risks

- None known

## Updates

### 2026-12-22

- Initial creation

### 2026-12-24

- Added the closed-sheet refused-duplicate test. No production code change.
- Criterion 2 evidence: with `if (!isDuplicateInFlight(err))` replaced by `if (true)` in `client/components/BeveragePickerSheet.tsx`, `npx vitest run client/components/__tests__/BeveragePickerSheet.test.tsx` gave 1 failed, 9 passed (the new test: toast called with "Water wasn't logged. Please try again."). With the guard restored it gave 10 passed.
