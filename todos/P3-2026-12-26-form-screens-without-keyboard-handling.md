---
title: "Check seven forms that have no keyboard handling on Android"
status: backlog
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, react-native, android]
github_issue:
---

# Check seven forms that have no keyboard handling on Android

## Summary

Seven forms have text fields and no keyboard handling of their own. On Android 15 and later the keyboard can cover a field near the bottom. Check each one, and fix those where it does.

## Background

The same fault was found and fixed on the list fields (OCRecipes#2567, https://github.com/Xertox1234/OCRecipes/pull/2567). These were noticed then and not looked at.

## Acceptance Criteria

- [ ] Each form below is opened on the Android emulator with the keyboard up, at normal and at the largest text size, and the focused field and its button can both be reached.
- [ ] Every form where they cannot is fixed, and the result is listed in the PR.

## Implementation Notes

- Screens: `client/screens/VerifyEmailScreen.tsx`, `client/screens/GoalSetupScreen.tsx`, `client/screens/TwoStepSetupScreen.tsx`.
- Modals and controls: `client/components/ChangeEmailModal.tsx`, `client/components/PasswordConfirmModal.tsx`, `client/components/DeleteAccountModal.tsx`, `client/components/ServingControls.tsx`.
- `react-native-keyboard-controller` is already installed. Its `bottomOffset` is measured from the text cursor on iOS.

## Dependencies

- None

## Risks

- Do not confirm the delete-account form while testing.

## Updates

### 2026-12-26

- Initial creation
