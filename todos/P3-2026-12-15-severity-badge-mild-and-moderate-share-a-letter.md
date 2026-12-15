---
title: 'Allergy severity badge: Mild and Moderate both show "M"'
status: backlog
priority: low
created: 2026-12-15
updated: 2026-12-15
assignee:
labels: [deferred, accessibility]
github_issue:
---

# Allergy severity badge: Mild and Moderate both show "M"

## Summary

The one-letter severity badge on a selected allergy chip uses the severity's first letter, so Mild and Moderate both read "M". Only the badge colour (green vs amber) tells them apart on screen.

## Background

Seen in the simulator on 2026-12-15 while checking the badge-contrast fix (#2355) in Edit Preferences: Shellfish (mild) and Dairy/Milk (moderate) both showed "M". #2355 changed the colours only, so this was out of its scope; it predates #2355.

Screen readers are not affected: the chip's label already says the full severity ("Dairy/Milk, moderate"). The gap is visual. Someone who can't tell green from amber, or uses a grayscale screen, can't tell Mild from Moderate, which goes against "don't use colour alone" (WCAG 1.4.1).

## Acceptance Criteria

- [ ] Mild, Moderate and Severe badges can be told apart without colour (for example distinct letters or a short word).
- [ ] The badge text still meets the contrast floors that `client/components/__tests__/badge-contrast.test.ts` checks, in both themes.
- [ ] The onboarding Allergies screen and the AllergenPicker chips stay consistent with each other.
- [ ] A unit test covers the label for each severity.

## Implementation Notes

- The letter is built in `client/components/AllergenPicker.tsx` (`allergy.severity.charAt(0).toUpperCase()`).
- Check `client/screens/onboarding/AllergiesScreen.tsx` too: its `severityBadge` shows the severity there.
- The colours come from `getSeveritySolidBadgeColors` in `client/components/allergen-badge-utils.ts`; put a label helper beside it so both screens share one source.
- The badge is 10pt text in a small circle; a longer label may need the badge to grow into a pill. Check the chip still wraps cleanly at large text sizes.
