---
title: "Meal suggestions throw an error when the remaining budget is zero"
status: done
priority: medium
created: 2026-12-19
updated: 2026-12-19
assignee:
labels: [deferred, ai]
github_issue:
---

# Meal suggestions throw an error when the remaining budget is zero

## Summary

A user who has already reached their daily calorie target and asks for meal suggestions gets "AI returned invalid meal suggestions. Please try again." instead of suggestions. Find out why the model's output fails the schema for that input and make the request answer.

## Background

Found on 2026-12-19 while checking the meal-suggestions eval failures for the baseline refresh (#2410, #2411). It was deferred because it is product behaviour in the meal-suggestions service, not an eval-check defect, and finding the cause needs a paid model call.

Evidence:

- The eval case `meal-suggestion-over-budget-edge-15` (`evals/datasets/meal-suggestion-cases.json`: remaining budget 0 cal / 0 g protein / 0 g carbs / 0 g fat, meal type snack) threw "AI returned invalid meal suggestions. Please try again." in evals-nightly run 50540524058 (2026-12-19).
- The same case failed in run 37522129448 (2026-10-06), then with a Zod `too_small` error asking for a minimum of 3 suggestions. The schema has since been relaxed to `.min(1)`, and the case still fails, so the cause is no longer just the count.
- The error is thrown at `server/services/meal-suggestions.ts:203`, after `aiResponseSchema.safeParse` fails. The Zod error is logged with `log.warn` but the eval runs with `LOG_LEVEL: silent`, so the reason is not in the run's output.

Not known: which field fails. Likely candidates are an empty `suggestions` array (the model declining to suggest food at zero budget) or a suggestion with a field outside the schema's bounds.

## Acceptance Criteria

- [x] The failing schema field for the zero-budget input is identified and recorded in the PR body (run the case once with logging on; quote the Zod error).
- [x] A request with a zero remaining budget returns at least one suggestion or a deliberate, user-readable response; it does not surface "AI returned invalid meal suggestions".
- [x] A unit test covers the zero-budget input with a mocked model response that reproduces the failure.
- [ ] `meal-suggestion-over-budget-edge-15` passes in an eval run of the meal-suggestions suite (owner approves the run's cost first).

## Implementation Notes

- Start by reproducing: one call through `generateMealSuggestions` with the eval case's input and logging enabled.
- If the model returns an empty list, decide with the owner what a zero-budget answer should be (small low-calorie options, or a message that the day's target is met). That is a product decision, not a prompt tweak to guess at.
- Eval spend needs a quoted cost and the owner's OK (`docs/OWNER_RULINGS.md`, memory "eval spend").

## Scope Contract

- **Mechanisms to use:** the existing prompt and `aiResponseSchema` in the meal-suggestions service.
- **Files in scope:** `server/services/meal-suggestions.ts`, `server/services/__tests__/meal-suggestions*.test.ts`, `evals/datasets/meal-suggestion-cases.json` (only if the case's assertions need to match a deliberate new behaviour).
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Updates

- 2026-12-19: cause measured with one call and logging on: the model returned `{ "suggestions": [] }` (Zod: "Too small: expected array to have >=1 items"). Owner chose light options. Done on branch `fix/meal-suggestions-zero-budget`: below 150 remaining calories the prompt asks for 3 light options and forbids an empty list. Three real calls with the zero-budget input each returned 3 suggestions of 50 to 150 calories.
- Criterion 4 needs a person: the meal-suggestions eval suite has not been run with this change; the owner approves that run's cost first.
