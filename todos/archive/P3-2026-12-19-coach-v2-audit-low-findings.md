---
title: "Coach v2 audit: low-severity findings (client, data, speed, accessibility)"
status: done
priority: low
created: 2026-12-19
updated: 2026-12-24
assignee:
labels: [deferred, coach, accessibility, performance]
github_issue:
---

# Coach v2 audit: low-severity findings

## Summary

The 2026-12-19 audit of the Coach v2 stack (PRs #2371–#2405) fixed its 18 Medium findings and left these Low ones. None breaks a flow; each is small and independent.

## Background

Deferred at triage: the owner chose "Fix all Medium". Several rows are reviewer reports that were not reproduced ("reviewer only") — confirm each before changing code. Do not touch `client/components/CoachChat.tsx` (the legacy chat is being redesigned).

## Acceptance Criteria

Each item is done when fixed with a test, or closed with a one-line reason it is not a defect.

- [x] L1 / M9 remainder — `client/hooks/useWriteCard.ts:27-30` invalidates the whole v2 timeline on every card save, switch on or off, and with several pages loaded refetches each one. `refreshCoachTimeline` (newest page only) cannot be used as is: the live card can sit on a reply older than the newest page.
- [x] L3 — `scripts/feedback-review.ts:18` imports `server/db` and queries `chatMessages` itself; read through a storage function.
- [x] L9 — `client/components/coach/HoldToTalk.tsx:111-121`: a "no-speech" result closes the mic with no message.
- [x] L10 — `HoldToTalk.tsx:163-170`: a quick release before the first partial result cancels the turn. Timing not measured on a device.
- [x] L11 — `client/hooks/useReplyRating.ts` casts the server response into the caches; use `readChatMessageFeedback`.
- [x] L12 — `client/components/coach/blocks/RecipeHero.tsx`: unchecked `useQuery<FullRecipe>`; `recipeId <= 0` leaves the skeleton up for good.
- [x] L13 — `blocks/recipe-hero-utils.ts` `yieldChoices`: a fractional yield (2.5) leaves no chip selected.
- [x] L14 — `client/components/coach/card-host-utils.ts` `blockReceipt` and `blocks/write-cards/meal-estimate-utils.ts:17` cast block payloads; a recipe block with no calories reads "NaN kcal".
- [x] L15 — `server/services/write-cards/food.ts`: the meal-estimate save rounds per row, the button rounds once; totals can differ by a few kcal.
- [x] L16 — `server/storage/chat.ts:175-189`: health-data withdrawal rewrites the whole `blocks` array from an earlier read (no other writer today).
- [x] L17 — `server/services/coach-photo.ts:79-132`: the estimate range covers matched foods only; the card does not say items were left out.
- [ ] L18 — `CoachCardHost.tsx` / `client/components/kit/Morph.tsx`: every card slot in every mounted row registers a layout animation.
- [x] L19 — `server/services/coach-pro-chat/load-turn-context.ts:146`: an unbounded `getDailyLogItems` read on every Coach turn; 12 names are used.
- [x] L20 — `client/hooks/useCoachHomeTurn.ts` `refreshSoon`: late-refresh timers created after unmount are never cleared.
- [x] L21 — `client/hooks/useCoachPhotoSend.ts:273-294`: a recovered camera photo stays in the picker cache after Discard.
- [x] L22 — `RecipeHero.tsx`: toggle shows "Show recipe"/"Show less" but is spoken "Full recipe, <title>"; start the label with the visible words.
- [x] L23 — `client/components/coach/TimelineList.tsx:126`: the day separator's header role sits on a View that is not accessible.
- [x] L24 — `client/components/kit/Slider.tsx:147,156-157`, `kit/Ring.tsx:63`: track and thumb are about 1.2–1.5:1 against the background (3:1 needed). Ratios not recomputed; stay within `theme.ts` tokens.
- [x] L2 (rest) — files over 600 lines: `server/storage/chat.ts` 774, `server/services/chat-turn.ts` 631, `server/services/coach-context-builder.ts` 628. Split only where a clean seam exists (the feedback functions in `storage/chat.ts` are one).
- [ ] Review notes from the audit's fixes: a photo or barcode send that hits a deleted main chat does not look for a new one itself (a typed send does); the daily-limit banner is cleared only by a new send; screen-reader focus on an opened card and on the menu (`client/lib/a11y-focus.ts`) has not been checked on a phone.

## Implementation Notes

- L2's `CoachHomeScreen.tsx` part was fixed by the audit (820 → 569 lines, `useCoachHomeTurn`).
- Security-flavoured Low findings (L4–L8) are in `todos/archive/P3-2026-12-19-coach-v2-audit-low-security-findings.md`.

## Updates

### 2026-12-24

- Criterion 1 evidence: `client/hooks/__tests__/useWriteCard.test.ts` ("which timeline pages a save refetches").
- Criterion 2 evidence: `server/storage/chat-feedback-review.ts`, its test, and `scripts/__tests__/feedback-review.test.ts`.
- Criteria 3 and 4 evidence: `client/components/coach/__tests__/HoldToTalk.test.tsx` ("letting go quickly, or saying nothing"). A release before the recognizer has started still cancels; no timing was measured on a device.
- Criteria 5, 6, 14, 15, 16 evidence: tests in `useReplyRating.test.ts`, `RecipeHero.test.tsx`, `useCoachHomeTurn.test.tsx`, `useCoachPhotoSend.test.ts`.
- Criterion 7 evidence: not a defect. Both recipe `servings` columns are integers (`shared/schema.ts`), so a yield of 2.5 cannot be stored.
- Criterion 8 evidence: not a defect. `savedBlocks` in `CoachHomeScreen.tsx` drops any block that fails `coachBlockSchema`, where `recipe_card.calories` is a required number.
- Criterion 9 evidence: not a defect. `performFoodSave` does no whole-calorie rounding: counts are whole and the portion moves in quarters, per-unit values are stored to 2 decimals, and the day total is one SQL `SUM`.
- Criterion 10 evidence: not a defect. No other `chatMessages` update writes `metadata.blocks` (feedback and `savedRecipeId` writers only touch their own keys).
- Criterion 11 evidence: not a defect. The Coach's line above the card says "I left out N items I couldn't find nutrition for" (`photoReplyText`, `server/services/coach-photo.ts`).
- Criterion 12 needs a person: whether the layout animations cost anything has not been measured on a device; the wrapper has to stay mounted for a card to fold without remounting. Tracked in `todos/P3-2026-12-24-coach-v2-phone-checks.md`.
- Criterion 13 evidence: not a defect. The read is one user's one local day (`getDailyLogItems`), and every row is needed for the "and N more" count.
- Criterion 17 evidence: already fixed on main: `DayDivider` in `TimelineList.tsx` is `accessible` with the header role.
- Criterion 18 evidence: `client/components/kit/__tests__/input-parts.test.tsx` ("Slider contrast"). `Ring` is not a defect: its value is written in the centre and the arc (`link`) is over 3:1.
- Criterion 19 evidence: `server/storage/chat.ts` (769 lines) is now under the 500-line storage limit: the thumbs ratings and their ownership helper are in `chat-ratings.ts`, the limit-checked send in `chat-limited-send.ts`, the Coach answer cache in `coach-response-cache.ts`. `chat.ts` re-exports them, so `server/storage/index.ts` and every import path are unchanged.
- Criterion 19 evidence: `reportChatMessage` stays in `chat.ts`: it is a report, not a rating, and shares neither the ratings' helper nor their column (it inserts into `chatMessageReports`).
- Criterion 19 evidence: `server/services/chat-turn.ts`: the recipe and remix loop is in `chat-turn-recipe.ts`. `server/services/coach-context-builder.ts`: the per-turn context assembly is in `coach-turn-context.ts` and re-exported; the context panel and suggestion chips stay.
- Criterion 19 evidence: all moved bodies are verbatim. No new module imports the one it came from at runtime (`chat-turn-recipe.ts` imports only the `TurnContext` type).
- Criterion 20 needs a person: screen-reader focus on an opened card and the menu needs a phone. The photo/barcode send to a deleted chat is fixed (`coach-photo-utils.test.ts`); the daily-limit banner is not a defect (it shows the server's last answer, and the next send or an upgrade clears it). The phone check is tracked in `todos/P3-2026-12-24-coach-v2-phone-checks.md`.
