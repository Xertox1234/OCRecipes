---
title: "Tablet width: bottom sheets, Modals and tinted bands still span the full iPad width"
status: backlog
priority: low
created: 2026-12-12
updated: 2026-12-13
assignee:
labels: [deferred, client]
github_issue:
---

# Tablet width: bottom sheets, Modals and tinted bands still span the full iPad width

## Summary

The app-wide content column (`MAX_CONTENT_WIDTH = 680`, applied through each stack's `screenLayout`) caps screen content on tablets. Three things it doesn't reach: gorhom bottom sheets, React Native `Modal`s, and a few full-width tinted bands that now stop at the column edge.

## Background

The owner chose a whole-app width cap on 2026-12-12, and it shipped in the `fix/app-wide-content-width` PR. That PR deliberately covers only navigator screens. A sheet or Modal is mounted outside the navigator's `screenLayout`, so it still stretches across a 1,000+ pt iPad. The iPad Pro 11" simulator check on 2026-12-12 also showed three bands whose tint now ends at the 680 pt column while the page around them stays full width:

- the Profile header band (`ProfileScreen`);
- the Coach composer bar's tint and top line (Coach chat input);
- the sign-in hero photo (`LoginScreen`), which now has page-colour margins on each side.

Phones are not affected (the widest phone is 440 pt).

## Acceptance Criteria

- [ ] A shared way for a bottom sheet to centre its content at `MAX_CONTENT_WIDTH` on tablets. Candidates: gorhom's `style`/`containerStyle` with `maxWidth` and `alignSelf: "center"`, or the shared `client/components/sheet/SheetChrome.tsx`. Every sheet mount uses it.
- [ ] Same for full-screen RN `Modal` content (`ConfirmationModal`, and any other `<Modal` mount).
- [ ] The three tinted bands either bleed to the full width (background outside the column, content inside) or are restyled so the edge doesn't read as a seam. Check on the iPad simulator.
- [ ] Phones look unchanged (spot-check one sheet on an iPhone simulator).

## Implementation Notes

- Width source: `useContentWidth()` (`client/hooks/useContentWidth.ts`) and `MAX_CONTENT_WIDTH` (`client/constants/theme.ts`). Never read the window width directly. `client/navigation/__tests__/content-width-utils.test.ts` holds an allowlist guard that fails on new window-width readers.
- Sheet mounts as of 2026-12-12: `grep -rlE "BottomSheetModal|@gorhom/bottom-sheet" client --include=*.tsx` (21 files, incl. `useMealPlanSheets.tsx`, `SheetChrome.tsx`, the meal-plan sheets, the camera `HelpSheet`/`ManualBarcodeSheet`).
- Modal mounts: `grep -rlE "<Modal[ >]" client --include=*.tsx`, plus components that wrap `Modal` under another name. Sweep by import, not by JSX spelling.
- For a full-bleed band, the tinted background can sit outside the column if that route opts out (`FULL_BLEED_ROUTES` in `client/navigation/content-width-utils.ts`) and its content gets an inner `maxWidth` column instead. Weigh that against restyling the band.

## Scope Contract

- **Mechanisms to use:** `useContentWidth` / `MAX_CONTENT_WIDTH`; gorhom sheet style props; nothing new beyond one shared sheet/modal width helper if needed.
- **Files in scope:** `client/components/sheet/**`, the sheet and Modal files listed by the greps above, `client/screens/ProfileScreen.tsx`, `client/screens/LoginScreen.tsx`, the Coach composer component, `client/navigation/content-width-utils.ts` and its test.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- The app-wide content-width PR (branch `fix/app-wide-content-width`) merged first.

## Risks

- gorhom sheets measure their own width; a `maxWidth` on the wrong wrapper can break the snap points or the keyboard handling. Check a sheet that has a text input (`QuickAddSheet`, `SimpleEntrySheet`).

## Updates

### 2026-12-12

- Initial creation (deferred from the app-wide content-width PR after the iPad simulator check).

### 2026-12-13

- Owner decision (triage): the three tinted bands go **full width** — the tint or photo runs edge to
  edge and the content inside stays in the centred `MAX_CONTENT_WIDTH` column (the `FULL_BLEED_ROUTES`
  opt-out plus an inner column, or a background layer outside the column). Not restyled as cards.
