---
title: "A React Native Modal opened while a field is focused closes the Android keyboard — draw the popover in the screen instead, then trap TalkBack yourself"
track: bug
category: logic-errors
module: client
tags: [react-native, accessibility, modal, keyboard, android, talkback, overlay]
applies_to: ["client/components/coach/**/*.tsx", "client/components/**/*Menu*.tsx"]
symptoms: ["Tapping a button beside a text field opens a menu and the Android keyboard drops", "The menu, pinned to the keyboard's top, slides down with the keyboard or is left stranded mid-screen", "iOS keeps the keyboard; only Android closes it"]
created: 2026-12-16
severity: medium
---

# A React Native Modal opened while a field is focused closes the Android keyboard — draw the popover in the screen instead, then trap TalkBack yourself

## Problem

The Coach "+" menu (beside the message box) was an RN `<Modal>`. On the owner's Samsung, tapping "+" with the keyboard up closed the keyboard. The first fix (#2366) made the menu follow the box down, which did not stop the keyboard from closing. The owner wanted the keyboard to stay up.

## Symptoms

- With the keyboard open, a tap on "+" opens the menu and the keyboard closes.
- A menu anchored to the box slides down with the keyboard, or is left mid-screen when it was positioned once at open.
- The iPhone simulator shows none of this.

## Root Cause

An RN `<Modal>` is its own native window. When it shows on Android, the window takes focus, and the `TextInput` in the window behind loses it, so the IME closes. No prop on `<Modal>` keeps the focus behind it. Measuring and following the keyboard treats the symptom, not the cause.

## Solution

Draw the popover inside the screen, not in a Modal (#2369, `client/components/coach/CoachPlusMenu.tsx`):

- Put the panel in a slot that already ends where the anchor is: the chat's message area (`CoachChatBase` children, `flex: 1`) ends at the message box's top edge. A panel there that is absolute at `bottom`/`left` sits above the box and follows the keyboard with no measuring.
- Add a full-size backdrop `Pressable` ("Close menu") for taps outside the menu. Add a `BackHandler` listener while open that closes the menu and returns `true`.
- The panel cannot be a child of the "+" button or the composer row. Android draws children outside a parent's bounds but sends them no touches.

A Modal also gave a screen-reader focus trap on both platforms for free; the in-screen panel does not. Its `accessibilityViewIsModal` covers iOS only. #2369 shipped without the Android half, and TalkBack could still reach the messages behind the open menu. The fix (#2375) hides every surface behind the open menu, each one directly with no wrapper:

- **The message list:** `behindPlusMenuA11y` in `client/components/coach/coach-composer-utils.ts` sets `importantForAccessibility="no-hide-descendants"`. It keeps whatever the voice-call sheet already set.
- **The hands-free and voice-call bars:** they take an `importantForAccessibility` prop for this.
- **"Jump to latest":** it is not shown while the menu is open.
- **Still reachable on purpose:** the message box and its "+", which closes the menu.

Check every element behind the overlay, not just the largest. A reviewer found the jump button and the bars only after the first commit.

## Prevention

- Before putting a menu or picker in a `<Modal>`, ask whether a field may be focused when it opens. If it may and the keyboard should stay, draw the panel in the screen.
- Replacing a Modal with an in-screen overlay removes its free TalkBack trap: add the Android half in the same change ([in-screen overlay convention](../conventions/in-screen-overlay-needs-android-focus-trap-2026-06-22.md)).
- Send overlay changes to `mobile-reviewer`, not only `code-reviewer`. Its checklist already has the Android-trap rule; #2369 went to `code-reviewer` alone and passed with the gap.

## Related Files

- `client/components/coach/CoachPlusMenu.tsx` — `usePlusMenu`, `CoachPlusButton`, the in-screen panel
- `client/components/coach/CoachChat.tsx` — mounts the panel in the message area; message list a11y
- `client/components/coach/coach-composer-utils.ts` — `behindPlusMenuA11y`

## See Also

- [In-screen overlays need an Android focus trap](../conventions/in-screen-overlay-needs-android-focus-trap-2026-06-22.md) — the TalkBack half this change has to add
- [A Modal presents in its own native window](../conventions/rn-modal-own-window-no-nested-a11y-modal-trap-2026-06-24.md) — the same window, seen from the accessibility side
