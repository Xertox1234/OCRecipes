---
title: "Allergen severity badges: white text on text-colour fills fails contrast in dark mode"
status: done
priority: medium
created: 2026-12-14
updated: 2026-12-15
assignee:
labels: [deferred, accessibility]
github_issue:
---

# Allergen severity badges: white text on text-colour fills fails contrast in dark mode

## Summary

The Mild / Moderate / Severe badges in onboarding Allergies put white `theme.buttonText` on `theme.success`, `theme.warning` and `theme.error` fills. In dark mode white on those fills is below WCAG AA (success 2.71:1, error 3.14:1, and lower still on the dark-mode amber `#FFB74D`).

## Background

Found by `/code-review` on PR #2337 (onboarding cook) as a pre-existing defect. Deferred rather than fixed there: the owner ruled during the cook that the allergen severity colours stay as they are, and a fix changes how they look. `docs/rules/design-system.md` says `success`/`error` are text colours, and fills under white content use `successSolid`/`errorSolid`. There is no `warningSolid` token, so Moderate needs a decision (a new solid token in `theme.ts`, or dark text on the amber fill).

## Acceptance Criteria

- [x] The owner picks the Moderate treatment: a solid warning token, or dark text on the amber.
- [x] The Mild and Severe badges use `successSolid` / `errorSolid` fills (or keep their fills with text that passes 4.5:1).
- [x] Each badge's text passes 4.5:1 in light and dark mode, checked with the repo's contrast helper.
- [x] The severity option tiles in the inline question (tinted fills with a coloured border) are checked too.

## Implementation Notes

- `client/screens/onboarding/AllergiesScreen.tsx`: the `severityBadge` fill (`severity === "severe" ? theme.error : …`) and the `SEVERITY_OPTIONS` tiles.
- `client/constants/theme.ts`: `successSolid`, `errorSolid`, and `badgeWarningText` exist; there is no `warningSolid`.
- Owner ruling to respect: the severity system keeps its three distinct colours (green / amber / red).

## Updates

### 2026-12-15

- Owner decision: fix. Mild and Severe use `successSolid` / `errorSolid` fills under white text in both modes; Moderate keeps the amber `warning` fill under the app's dark ink (`Colors.light.text`, since dark mode's `text` is off-white). Replaces the earlier "severity colours stay" ruling for these badges.
- Measured before (white label): dark mode Mild 2.71, Moderate 1.73, Severe 3.14; light mode Moderate 2.70. After: Mild 5.49, Severe 4.98, Moderate 6.71 (light) / 10.49 (dark).
- `AllergenPicker` (Edit Dietary Profile, Family Profile) had the same white-on-fill badge and now uses the same helper, `getSeveritySolidBadgeColors` in `client/components/allergen-badge-utils.ts`.
- Option tiles: already pass in both modes (label and description on each 0.08 tint); `badge-contrast.test.ts` now guards them and the badges.
