---
title: "Coach v2: small fixes from the stack review (#2371–#2384)"
status: done
priority: low
created: 2026-12-18
updated: 2026-12-18
assignee:
labels: [deferred, client]
github_issue:
---

# Coach v2: small fixes from the stack review (#2371–#2384)

## Summary

The baseline reviews of the 13 Coach v2 PRs, run on each final head before it merged, found seven non-blocking problems that are still open. Fix them together. All of them sit behind the coachV2 switch (a "preview" row in Settings, shown in every build since #2393), apart from the kit parts, which only the v2 home and the Kit Gallery use.

## Background

Each PR's review ended "No blocking findings". These warnings and suggestions were deferred so the stack could land in order without another CI cycle on every PR (about 45 minutes each). Every item was checked to still exist on main at 81fca8fa6 (2026-12-18), and again at 17dd8feda the same evening.

## Acceptance Criteria

- [x] **Ring with no goal** (`client/components/kit/Ring.tsx:35`): when `goal <= 0`, `ringState` returns `remaining: 0`, so the ring shows "0" with "left" under it, which is false. Show a placeholder (for example "–", with a "no goal" caption) and add a test.
- [x] **Unused ruler helper** (`client/components/kit/input-utils.ts:89`): `valueFromRulerDrag` is not used. `PortionRuler.tsx`'s `onUpdate` repeats the same maths inline (with a `startX` offset), so the tests cover a copy. Either make PortionRuler call the helper, or delete the helper and its tests. Prefer calling it: unused is not the same as removable.
- [x] **Stepper decimals** (`client/components/kit/Stepper.tsx:33`): `String(step).split(".")[1].length` throws for exponent-form steps such as `1e-7`. Use `String(step).split(".")[1]?.length ?? 0`, or count decimals from the exponent, and add a test.
- [x] **Failed switch save** (`client/hooks/useCoachV2.ts:26`): `setEnabled` ignores `setCoachV2Enabled`'s `false` return, so a failed write still shows the success toast. Return the result, show an error toast, and roll back the cache. Add a test.
- [x] **Timeline error state** (`client/hooks/useCoachTimeline.ts:27,48` + `client/screens/CoachHomeScreen.tsx`): the queries use `silentError`, but the home never shows an error state. A failed first page shows the empty "What are we cooking today?" view, which breaks docs/rules/client-state.md. Branch on `timeline.isError && rows.length === 0` and show an error with Retry.
- [x] **Spec wording** (`docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md:21,37`): "Older write cards stay read-only receipts" and "newest reply's cards act" are the opposite of the code. The live write card acts wherever it sits until a newer write card replaces it, as in today's Coach (see `CoachCardHost`'s `liveCardId` branch). Only locked write cards fold to receipts. Reword both lines.
- [x] **Tests for the home's wiring:** CoachHomeScreen has no screen test. At minimum, move the photo `onSettled` decision (arrived or not, daily-limit or null failure message, "went through" error, late-refresh scheduling, `sentText` handover) into a pure helper next to `coach-thinking-utils.ts` and add a table test. Also add a render test for ChatStackNavigator's `coachV2 ? CoachHomeScreen : CoachProScreen` swap.

## Implementation Notes

- Client only, no server or schema change.
- Today's Coach must stay unchanged with the switch off.
- The review findings came from PRs #2372 (Ring), #2373 (ruler, Stepper), #2376 (failed save, navigator swap), #2379 (timeline error), #2381 (spec wording) and #2382 (onSettled tests).

## Scope Contract

- **Mechanisms to use:** existing kit parts, React Query cache, existing toast and error-state components. Nothing new.
- **Files in scope:** `client/components/kit/{Ring,Stepper,PortionRuler}.tsx`, `client/components/kit/input-utils.ts`, `client/components/kit/display-utils.ts`, `client/screens/SettingsScreen.tsx`, `client/hooks/useCoachV2.ts`, `client/hooks/useCoachTimeline.ts`, `client/screens/CoachHomeScreen.tsx`, `client/components/coach/coach-thinking-utils.ts`, `client/navigation/ChatStackNavigator.tsx`, the matching `__tests__/` files, and the spec file above.
- No new mechanisms, files, or abstractions beyond those listed, apart from new test files.

## Dependencies

- None. The whole Coach v2 stack (#2371–#2384) is on main.

## Risks

- CoachHomeScreen is large. Keep the onSettled extraction to a behaviour-preserving move.

## Updates

### 2026-12-18

- Initial creation, from the code-reviewer passes run while merging the Coach v2 stack.
- Later that evening: the Settings toast item ("Reopen the app to start there") was dropped, because #2393 fixed it (the toast now says "New Coach home on"). #2393 also shows the switch in release builds, so these items now reach TestFlight and the production Android build.

### 2026-12-19

- Done on `fix/coach-v2-stack-review-followups`. Ring shows "–" and "no goal" with no goal; PortionRuler calls `valueFromRulerDrag`; Stepper counts decimals with the new `stepDecimals` (exponent form included); `useCoachV2.setEnabled` returns the save result and puts the switch back on failure, and Settings shows an error toast; the spec lines describe the live write card as the code does; `photoSettleOutcome` in `coach-thinking-utils.ts` holds the home's photo `onSettled` decision with a table test, and the navigator swap has a render test.
- Timeline error state: already fixed on main by #2395 (`timelineBody` plus an error view with Try again in CoachHomeScreen), so this branch adds nothing for it.
