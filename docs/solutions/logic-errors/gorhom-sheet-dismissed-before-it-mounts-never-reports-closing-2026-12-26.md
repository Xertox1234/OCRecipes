---
title: "A gorhom sheet dismissed before it mounts never calls onDismiss, and one asked to open while closing is ignored"
track: bug
category: logic-errors
module: client
severity: medium
tags: [react-native, accessibility, hooks, bottom-sheet, gorhom]
symptoms: ["Screen reader finds nothing on a screen after a sheet was opened and closed quickly", "A sheet asked to open right after another closes never appears"]
applies_to: ["client/components/coach/**/*.tsx", "client/hooks/use*Sheet*.ts"]
created: 2026-12-26
---

# A gorhom sheet dismissed before it mounts never calls onDismiss, and one asked to open while closing is ignored
## Problem

The Coach home hides the chat from screen readers while a sheet is open and shows it again in the sheet's `onDismiss`. In some fast open/close orders `onDismiss` never came, so the chat stayed hidden from TalkBack. In another order the next sheet never appeared.

## Symptoms

- The screen looks normal, but a screen reader finds nothing on it.
- A second sheet does not open when asked right after the first one closes.

## Root Cause

`BottomSheetModal` is not a plain open/closed switch:

- `present()` mounts the sheet a frame later. A `dismiss()` before that closes nothing and reports nothing.
- `dismiss()` on a sheet that was never presented makes the library refuse to show it the next time.
- `present()` while a forced close is still running is ignored.
- `onAnimate` can stay silent for a close that was caught part way. Read `animatedIndex` when that matters.
- Content, handle and backdrop are drawn in the library's portal, so the screen's React contexts do not reach them.

## Solution

- Record whether the sheet was presented, and only call `dismiss()` after a `present()` (`presented` in `CoachHomeSheet.tsx`).
- Do not count a sheet as open for Back or for screen readers until it reports that it is animating.
- Allow one sheet at a time: ignore a second request while one is open, and open the next only after the first reports that it closed (`trip.weekGone` in `useCoachHomeSheets.ts`).
- To hide a covered sheet whole, swap its `containerComponent` for one that listens to a value of its own (`useCoverableSheet.tsx`). Props and context do not reach it.

## Prevention

- A test stand-in for the library must behave the same way: drop the contexts, mount a frame later, and send no signal the library does not send. A kinder stand-in hides every bug above.
- Test open then close in the same tick, and close then open another.

## Related Files

- `client/components/coach/CoachHomeSheet.tsx`
- `client/components/coach/useCoverableSheet.tsx`
- `client/hooks/useCoachHomeSheets.ts`

## See Also

- [onChange fires when the animation completes](gorhom-onchange-fires-on-animation-complete-not-start-2026-07-07.md)
- [A sheet host unmounted while open](conditional-sheet-host-unmounted-while-open-leaves-chat-hidden-from-screen-readers-2026-12-07.md)
