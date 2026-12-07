---
title: "A confirmation sheet host rendered behind a condition can unmount while open — onDismiss never fires and the content behind stays hidden from screen readers"
track: bug
category: logic-errors
module: client
severity: medium
tags: [accessibility, react-native, bottom-sheet, gorhom, confirmation-modal]
applies_to: ["client/components/**/*.tsx", "client/screens/**/*.tsx"]
symptoms: [A useConfirmationModal host is rendered as {cond ? <Modal /> : null}, The condition can turn false while the sheet is open (screen reader switched on, subscription or permission change), After that the list behind the sheet is unreachable by VoiceOver or TalkBack until the screen remounts]
created: 2026-12-07
---

# A confirmation sheet host behind a condition can unmount while open

## Problem

V3 voice's first-call notice was rendered as `{voiceCouldShow ? <VoiceNoticeModal /> : null}`.
`voiceCouldShow` includes `!screenReaderEnabled`. Turning VoiceOver on while the sheet was open
made the host unmount. `useConfirmationModal` resets `isOpen` only in `handleClosed`, which runs from
`BottomSheetModal`'s `onDismiss`. In @gorhom/bottom-sheet 5.x, `onDismiss` fires only from the
sheet's own dismiss/close path, never from being removed from the tree. So `isOpen` stayed true,
`behindContentA11yProps` kept `accessibilityElementsHidden` / `no-hide-descendants` on the chat
list, and the chat was invisible to the screen reader that had just been switched on.

## Root Cause

Unmounting a sheet is not closing it. Any "open" flag that is cleared only by the sheet's close
callback goes stale when the host leaves the tree instead.

## Solution

Render the `useConfirmationModal` host unconditionally, as every other host does; it is invisible
until `confirm()` presents it. Gate the *trigger* (the button), not the host. If a host truly must
be conditional, dismiss the sheet before the condition closes so `onDismiss` runs.

## Prevention

Review red flag: `{cond ? <SomethingModal /> : null}` where the modal hides content behind it.
Test it by turning the condition false while open and asserting the behind-content is
accessible again.

## Related Files

- `client/components/coach/CoachChat.tsx`: the `VoiceNoticeModal` host
- `client/components/ConfirmationModal.tsx`: `useConfirmationModal`, `handleClosed`

## See Also

- [render-null-does-not-unmount-cleanup-effect-never-fires](render-null-does-not-unmount-cleanup-effect-never-fires-2026-08-28.md): the reverse case
- [gorhom-bottomsheetmodal-collapses-a11y-subtree-on-ios](gorhom-bottomsheetmodal-collapses-a11y-subtree-on-ios-2026-09-05.md)
