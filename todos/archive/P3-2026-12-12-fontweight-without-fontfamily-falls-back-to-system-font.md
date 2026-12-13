---
title: "fontWeight without a Poppins fontFamily draws text in the system font"
status: done
priority: low
created: 2026-12-12
updated: 2026-12-13
assignee:
labels: [deferred, design-system]
github_issue:
---

# fontWeight without a Poppins fontFamily draws text in the system font

## Summary

A style that sets `fontWeight: "600"` (or 500/700/bold) and no `fontFamily` can render in the iOS system font instead of Poppins. Seen on the recipe detail screen on the iPhone 17 simulator (iOS 26.5): the "Contains:" label drew in the system font until `fontWeight: "600"` was replaced with `fontFamily: FontFamily.semiBold`.

## Background

Found during a design pass on the recipe detail screen (branch `claude/cook-skill-mobile-6e5b8d`). Three sites on that screen were fixed there: `RecipeAllergenLabel.tsx`, `RecipeTriedBar.tsx`, `RecipeInstructions.tsx`. A sweep of the rest of the app was out of scope.

Deferred because the count is large: a grep for `fontWeight: "[5-9]00"` or `"bold"` finds 228 lines in 100 non-test `.tsx` files under `client/`. Not every hit is a defect: a style that also sets a Poppins `fontFamily`, or text that is meant to use the system font, is fine. Only the "Contains:" site was confirmed by eye; the other two were fixed by the same reasoning.

## Acceptance Criteria

- [x] Each `fontWeight` 500/600/700/bold site in `client/` is classed as: already has a Poppins `fontFamily`, should get `FontFamily.medium|semiBold|bold`, or is system font on purpose.
- [x] The sites that should be Poppins use `FontFamily.*` from `client/constants/theme.ts` in place of `fontWeight`.
- [x] One screen with several fixed sites is checked on the iOS simulator and on Android. (iOS: iPad simulator, Edit Preferences. Android: Samsung, sign-in screen, after the merge.)
- [x] If a lint rule can catch a `fontWeight` with no `fontFamily`, say so in the PR; adding it is optional.

## Implementation Notes

- Find the sites: `grep -rn 'fontWeight: "[5-9]00"\|fontWeight: "bold"' client --include=*.tsx | grep -v __tests__`
- `ThemedText` sets a Poppins family per `type`; a `style` override with only `fontWeight` is the pattern that fell back.
- Check Android separately: font weight fallback behaves differently there, and this was only seen on iOS.

## Resolution (2026-12-13)

- AST scan of client/: 244 fontWeight sites. 191 heavy weights had no fontFamily (164 plain, 20 `selected ? "600" : "400"`, 7 beside a `...Typography.x` spread); all now use `FontFamily.*`. 52 already named the matching face. QuickLogDrawer `logAllText` paired `medium` with "600" and now uses `semiBold`. CookbookCoverPlate's system serif is on purpose and stays.
- New lint rule `ocrecipes/no-fontweight-without-fontfamily` (client/ only) with RuleTester cases.
- iPad simulator, Edit Preferences: before the fix a selected health-condition row drew in Poppins Regular (the "600" was dropped, not a system-font fallback here); after, Poppins SemiBold.

## Updates

- 2026-12-13: Criterion 3 not met: Android check open (no emulator on this Mac; the phones run preview builds and get branch code only by OTA, held to roadmap end). iOS checked on the iPad simulator.
- 2026-12-13: Criterion 3 met after the merge. #2320 (14d1496) went to the preview channel as OTA 275d301f; on the Samsung (preview build vc11) the sign-in screen's "Sign Up" link (type body + `FontFamily.semiBold`) draws in Poppins SemiBold beside the Regular "Don't have an account?".
