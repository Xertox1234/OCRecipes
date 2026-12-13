---
title: "fontWeight without a Poppins fontFamily draws text in the system font"
status: backlog
priority: low
created: 2026-12-12
updated: 2026-12-12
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

- [ ] Each `fontWeight` 500/600/700/bold site in `client/` is classed as: already has a Poppins `fontFamily`, should get `FontFamily.medium|semiBold|bold`, or is system font on purpose.
- [ ] The sites that should be Poppins use `FontFamily.*` from `client/constants/theme.ts` in place of `fontWeight`.
- [ ] One screen with several fixed sites is checked on the iOS simulator and on Android.
- [ ] If a lint rule can catch a `fontWeight` with no `fontFamily`, say so in the PR; adding it is optional.

## Implementation Notes

- Find the sites: `grep -rn 'fontWeight: "[5-9]00"\|fontWeight: "bold"' client --include=*.tsx | grep -v __tests__`
- `ThemedText` sets a Poppins family per `type`; a `style` override with only `fontWeight` is the pattern that fell back.
- Check Android separately: font weight fallback behaves differently there, and this was only seen on iOS.
