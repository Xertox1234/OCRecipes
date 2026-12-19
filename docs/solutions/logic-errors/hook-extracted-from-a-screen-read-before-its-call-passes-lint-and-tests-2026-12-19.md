---
title: "After moving a screen's state into a hook, code above the hook call that still reads that state crashes on open — lint, the targeted tests and three reviewers all passed it"
track: bug
category: logic-errors
tags: [typescript, hooks, react-native, testing]
module: client
applies_to: ["client/screens/**/*.tsx", "client/hooks/**/*.ts"]
symptoms: ["TS2448: Block-scoped variable used before its declaration, after an extract-hook refactor", "ESLint is clean and every targeted vitest file passes", "The screen is mocked wherever a test would load it"]
created: 2026-12-19
severity: medium
---

# A value read above the hook call that now provides it

## Problem

`CoachHomeScreen.tsx` had its turn lifecycle moved into `useCoachHomeTurn` (audit 2026-12-19, M2). The hook needs values computed late in the screen, so its call sits low in the body. A block higher up still read `sentText`, which now comes from the hook: a temporal-dead-zone error on the first render.

## Root Cause

Nothing that ran before the full gate could see it:

- ESLint's `no-use-before-define` is not on for this case, and single-file `eslint` was clean.
- No test renders the screen (`ChatStackNavigator.test.tsx` mocks it); the new hook's own test passed.
- Reviewers read the diff as a move and confirmed every name resolved to the hook's return, which was true. Order was the defect.

Only `npm run check:types` reported it (TS2448/TS2454).

## Solution

Move the readers below the hook call. Here the `timelineBody` block and its effect went below `useCoachHomeTurn(...)`.

## Prevention

- After an extract-hook or reorder refactor of a screen that no test renders, do not treat lint plus targeted tests plus a review as verification. The type check is the first thing that will see a use-before-declaration; get it before the review, not after.
- A reviewer's clean pass describes the tree it read. Edits made after it (here the type-check fixes) are unreviewed; say so.

## Related Files

- `client/screens/CoachHomeScreen.tsx`
- `client/hooks/useCoachHomeTurn.ts`, `client/hooks/__tests__/useCoachHomeTurn.test.tsx`
