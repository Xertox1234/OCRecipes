---
title: "Telling a pushed-down page that its insets are 0 also reaches the modals, sheets and keyboard sums inside it"
track: bug
category: logic-errors
module: client
tags: [react-native, design-system, accessibility, client-state, safe-area, navigation]
applies_to: ["client/navigation/PagePill.tsx", "client/lib/page-place.ts", "client/screens/**/*.tsx", "client/components/**/*Modal*.tsx", "client/components/**/*Sheet*.tsx"]
symptoms: ["A modal opened from a page with a pill sits under the status bar", "The keyboard covers the field while a pill shows", "Double gap at the top of a page while a pill shows"]
severity: medium
created: 2026-12-28
---

# Telling a pushed-down page that its insets are 0 also reaches the modals, sheets and keyboard sums inside it
## Problem

The pill sits above the page and pushes it down. So that the page doesn't leave room for the status bar twice, `WithPagePill` gives it a top inset and a header height of 0. That is right for the page, and wrong for whatever is measured from the top of the window.

## Symptoms

- A window or message opened from a pushed page sits under Android's clock.
- The keyboard covers part of the field.
- A screen with a fixed top space (80 points on Quick Log) shows a double gap.
- A hidden title bar shows beside the pill.

## Root Cause

- React context goes through `Modal`: an RN modal is a new window, but it reads the page's faked insets.
- `KeyboardAvoidingView` takes its place from its parent, so it doesn't know that the page starts lower.
- A number written into a style doesn't follow the faked header height.
- Pages park things just above their top edge. Nothing was there to show them before.

## Solution

Hand on where the page really is, next to the faked insets (`client/lib/page-place.ts`):

- in a modal, a sheet or a toast: `useWindowTopInset()`, not `useSafeAreaInsets().top`
- on a `KeyboardAvoidingView`: add `useKeyboardPush()` to `keyboardVerticalOffset`
- for the space under a see-through header: `useHeaderContentInset()`, never a fixed number. This goes for modal pages too, which have the see-through header by default: the first item of a receipt was hidden under it.
- the page is clipped at its edge, as wide as the window, because on tablets some bars reach past the column

## Prevention

- When a provider changes a layout value for its children, list who else reads it: modals, sheets, toasts, keyboard sums.
- `onLayout` doesn't fire when only something above moves the view. Add an inset when you **read** a saved place, not when you save it.

## Related Files

- `client/navigation/PagePill.tsx`, `client/lib/page-place.ts`

## See Also

- [a scroll inset for iOS only leaves Android's header over the content](ios-only-scroll-inset-prop-leaves-android-header-overlap-2026-07-02.md)
- [fixed content above a KeyboardAvoidingView](fixed-content-above-keyboard-avoiding-view-leaves-input-no-room-2026-11-02.md)
