---
title: "Coach v2 audit: low-severity findings (client, data, speed, accessibility)"
status: backlog
priority: low
created: 2026-12-19
updated: 2026-12-19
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

- [ ] L1 / M9 remainder — `client/hooks/useWriteCard.ts:27-30` invalidates the whole v2 timeline on every card save, switch on or off, and with several pages loaded refetches each one. `refreshCoachTimeline` (newest page only) cannot be used as is: the live card can sit on a reply older than the newest page.
- [ ] L3 — `scripts/feedback-review.ts:18` imports `server/db` and queries `chatMessages` itself; read through a storage function.
- [ ] L9 — `client/components/coach/HoldToTalk.tsx:111-121`: a "no-speech" result closes the mic with no message.
- [ ] L10 — `HoldToTalk.tsx:163-170`: a quick release before the first partial result cancels the turn. Timing not measured on a device.
- [ ] L11 — `client/hooks/useReplyRating.ts` casts the server response into the caches; use `readChatMessageFeedback`.
- [ ] L12 — `client/components/coach/blocks/RecipeHero.tsx`: unchecked `useQuery<FullRecipe>`; `recipeId <= 0` leaves the skeleton up for good.
- [ ] L13 — `blocks/recipe-hero-utils.ts` `yieldChoices`: a fractional yield (2.5) leaves no chip selected.
- [ ] L14 — `client/components/coach/card-host-utils.ts` `blockReceipt` and `blocks/write-cards/meal-estimate-utils.ts:17` cast block payloads; a recipe block with no calories reads "NaN kcal".
- [ ] L15 — `server/services/write-cards/food.ts`: the meal-estimate save rounds per row, the button rounds once; totals can differ by a few kcal.
- [ ] L16 — `server/storage/chat.ts:175-189`: health-data withdrawal rewrites the whole `blocks` array from an earlier read (no other writer today).
- [ ] L17 — `server/services/coach-photo.ts:79-132`: the estimate range covers matched foods only; the card does not say items were left out.
- [ ] L18 — `CoachCardHost.tsx` / `client/components/kit/Morph.tsx`: every card slot in every mounted row registers a layout animation.
- [ ] L19 — `server/services/coach-pro-chat/load-turn-context.ts:146`: an unbounded `getDailyLogItems` read on every Coach turn; 12 names are used.
- [ ] L20 — `client/hooks/useCoachHomeTurn.ts` `refreshSoon`: late-refresh timers created after unmount are never cleared.
- [ ] L21 — `client/hooks/useCoachPhotoSend.ts:273-294`: a recovered camera photo stays in the picker cache after Discard.
- [ ] L22 — `RecipeHero.tsx`: toggle shows "Show recipe"/"Show less" but is spoken "Full recipe, <title>"; start the label with the visible words.
- [ ] L23 — `client/components/coach/TimelineList.tsx:126`: the day separator's header role sits on a View that is not accessible.
- [ ] L24 — `client/components/kit/Slider.tsx:147,156-157`, `kit/Ring.tsx:63`: track and thumb are about 1.2–1.5:1 against the background (3:1 needed). Ratios not recomputed; stay within `theme.ts` tokens.
- [ ] L2 (rest) — files over 600 lines: `server/storage/chat.ts` 774, `server/services/chat-turn.ts` 631, `server/services/coach-context-builder.ts` 628. Split only where a clean seam exists (the feedback functions in `storage/chat.ts` are one).
- [ ] Review notes from the audit's fixes: a photo or barcode send that hits a deleted main chat does not look for a new one itself (a typed send does); the daily-limit banner is cleared only by a new send; screen-reader focus on an opened card and on the menu (`client/lib/a11y-focus.ts`) has not been checked on a phone.

## Implementation Notes

- L2's `CoachHomeScreen.tsx` part was fixed by the audit (820 → 569 lines, `useCoachHomeTurn`).
- Security-flavoured Low findings (L4–L8) are in `todos/P3-2026-12-19-coach-v2-audit-low-security-findings.md`.
