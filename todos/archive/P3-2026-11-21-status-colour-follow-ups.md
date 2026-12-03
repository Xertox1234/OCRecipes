---
title: "Status-colour follow-ups from the accessibility audit"
status: done
priority: low
created: 2026-11-21
updated: 2026-12-01
assignee:
labels: [deferred, accessibility, client, design-system]
github_issue:
---

# Status-colour follow-ups from the accessibility audit

## Summary

Accessibility audit 2026-11-21 finding, deferred at triage by the owner (or a part of a fixed finding that needs a design call). Source: `docs/audits/2026-11-21-accessibility.md` (local manifest).

## Background

Parts of H1/H2/M11 left for a design pass: (1) other white-content fills still on `theme.success`/`theme.error` in dark mode (e.g. `client/components/coach/CoachMicButton.tsx`, `client/components/VoiceLogButton.tsx`, swipe-delete backgrounds in `client/components/SwipeableRow.tsx` / `client/components/SwipeAction.tsx`, `client/screens/CookSessionCaptureScreen.tsx` / `client/screens/MenuScanResultScreen.tsx` toasts) — check each, use successSolid/errorSolid where white content sits on them; (2) CookSessionCapture's allergen-check banner text over the live camera (allowlisted in `client/constants/__tests__/status-text-colour-guard.test.ts`); (3) `client/components/weekly-report/DidYouKnowCard.tsx`'s link-coloured eyebrow and action on backgroundSecondary (4.43:1) needs a mode-aware shade or a different card fill; (4) the theme.ts comment about textSecondary on tinted surfaces and badgeNeutralText (#656565) now being lighter than textSecondary (#626262).

## Acceptance Criteria

- [x] Each listed site measured and fixed or declined with a reason
- [x] status-text-colour-guard allowlist emptied or justified

## Implementation Notes

Use test/utils/wcag-contrast.ts for the maths. Files as listed plus `client/constants/theme.ts`.

## Updates

### 2026-11-21

- Filed from the accessibility audit

### 2026-11-22

- Owner decision: for the DidYouKnow card, show the tinted variant on the white `surface` with a light accent border (light-mode link measures 5.48:1 on white; dark surface = dark backgroundSecondary, where link is 4.78:1). The other three items in this todo are unchanged.

### 2026-12-01

- Triage: full paths added so `/todo`'s scheduler sees the overlap with the gallery-pick todo (`CookSessionCaptureScreen.tsx`).

### 2026-12-02

- Item 1 fixed (fills under white content now successSolid/errorSolid): CoachMicButton, VoiceLogButton, CookSessionCapture (permission button, ingredient badge, Done button), MenuScanResult toast, CommitmentCard checkbox, and every SwipeableRow caller (History, SavedItems, BatchSummary, ReceiptReview, Pantry x2, CookbookDetail, GroceryList, MealSlotSection x2). SwipeableRow's inline (screen-reader/reduced-motion) row no longer reuses the fill as text colour (errorSolid is 3.87:1 light / 3.21:1 dark as text on its own tint); it uses theme.text over the tint.
- Declined with reason: MainTabNavigator unread dots, CalorieBudgetBar, DayProgress, WeekProgress, InlineChart bar fills carry no text or icon; the lighter text tone is the intended fill. They are the FILL_ALLOWED set in status-text-colour-guard.test.ts. MenuScanResult line 339/361 are icon/text uses, unchanged.
- Item 2 fixed: the allergen-check-failed banner sits on an opaque backgroundRoot panel, not on the camera; text and icon now badgeWarningText (>= 4.5:1 on the 0.08 tint, both modes). Guard allowlist emptied.
- Item 3 fixed per the owner decision: tinted DidYouKnow card on surface with a 0.3 link border.
- Item 4 fixed: light badgeNeutralText aliased to textSecondary (#626262); comment ratios updated and textSecondary dropped from the "fails on tint" list.
- Criterion 1 evidence: client/constants/**tests**/status-text-colour-guard.test.ts (fill guard), theme.test.ts, SwipeableRow.test.tsx, DidYouKnowCard.test.tsx.
- Criterion 2 evidence: ALLOWED is empty in status-text-colour-guard.test.ts.
- Needs a person: no simulator or device look at the changed fills, the DidYouKnow border, or the inline swipe row.
