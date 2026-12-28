---
title: "Moving screen-reader focus: send the focus event (setAccessibilityFocus is deprecated), return focus only after the modal panel has unmounted, and keep the target a real native view"
track: bug
category: logic-errors
tags: [accessibility, react-native]
module: client
applies_to: ["client/lib/a11y-focus.ts", "client/components/**/*.tsx"]
symptoms: ["A menu or sheet opens and VoiceOver or TalkBack stays on the button behind it", "Closing it leaves focus nowhere, or the focus call silently does nothing on iOS", "A tapped receipt is replaced by a card and the screen reader is left on a view that no longer exists", "An announcement made in the same tap as a focus move is cut off on iOS"]
created: 2026-12-19
severity: medium
---

# Moving screen-reader focus into and out of a view

## Problem

The Coach v2 side menu and the card opened from a receipt appeared without moving the screen reader (audit 2026-12-19, M16 and M17). The first fix moved focus but had three faults a reviewer caught.

## Root Cause

- `AccessibilityInfo.setAccessibilityFocus` is deprecated since React Native 0.85. The replacement is `AccessibilityInfo.sendAccessibilityEvent(node, "focus")`.
- **Return focus too early.** The drawer stays mounted while it slides out and its panel still has `accessibilityViewIsModal`. A focus request for a button outside a modal view is ignored by VoiceOver, so returning focus when `open` turns false does nothing.
- **A ref on a bare `View`.** Android flattens a `View` with no style or props, so the ref has no native view to focus.
- **Announce and focus in one tap.** On iOS the focus move speaks the target and cuts the announcement off.

## Solution

- `focusForScreenReader(ref)` in `client/lib/a11y-focus.ts` (typed with React Native's `ViewInstance`; the optional call keeps web and tests safe).
- `client/components/coach/CoachDrawer.tsx`: focus the title (an `accessible` header `View` around the text) once open and mounted; return focus to the opener only when `!open && !mounted`.
- `client/components/coach/CoachCardHost.tsx`: the wrapper holding the ref has `collapsable={false}`; "Card opened" is announced on Android only.
- Test the close path with an animation mock that finishes (`kitAnimate` calling `done`), or the unmount branch never runs.

## Prevention

- Use `focusForScreenReader`; do not call `setAccessibilityFocus`.
- A focus target must exist as a native view and must not sit behind a modal view at the moment of the call.
- TalkBack ignores a wrapper that is not itself an accessible element (Android 16 emulator, 2026-12-25): the green box stayed on
  the old control. It did move to a `Pressable`. Where the old control is about to unmount, aim at one, or at another accessible element (not tried).
- TalkBack also ignores a target that is still fully see-through (same emulator, 2026-12-28). A card fading in through `Morph` starts at
  opacity 0, so focus sent when it mounts is lost; sent after `MORPH_SHOWN_MS` it lands. No unit test shows this: look with TalkBack on.

## Related Files

- `client/lib/a11y-focus.ts`, `client/lib/__tests__/a11y-focus.test.ts`
- `client/components/coach/CoachDrawer.tsx`, `client/components/coach/CoachCardHost.tsx`
