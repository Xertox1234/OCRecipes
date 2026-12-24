---
title: A speech turn can end with no words and no error, so a caller waiting on an error says nothing
track: bug
category: logic-errors
tags: [react-native, hooks]
module: client
applies_to: ["client/hooks/useSpeechToText.ts", "client/components/coach/HoldToTalk.tsx"]
symptoms: [A hold-to-talk release plays the success haptic then nothing is sent or said, The mic closes with an empty transcript and errorKind stays null]
created: 2026-12-24
severity: low
---

# A speech turn can end with no words and no error

## Problem

Hold-to-talk was changed to wait for the recognizer's last words when released
before the first ones showed. It handled the `no-speech` error, but not a turn
that just ends: the pending send ran with an empty string and returned quietly.

## Symptoms

- A hold-to-talk release plays the success haptic, then nothing is sent and nothing is said
- The mic closes with an empty transcript and errorKind stays null

## Root Cause

In `expo-speech-recognition` 58.0.1, an empty final result on iOS sends only the
`nomatch` event and returns. `useSpeechToText` listens for `start`, `end`,
`result`, `error` and `volumechange`, not `nomatch`, so the caller sees
`isListening: false` with no `errorKind`. This is read from the library source,
not measured on a device.

## Solution

Where a finished turn is delivered, treat empty text as "nothing heard" and say
so there, whether or not an error arrived first.

## Prevention

Test a speech caller with three endings: words, a `no-speech` error, and a plain
end with neither.

## Related Files

- `client/components/coach/HoldToTalk.tsx`
- `client/hooks/useSpeechToText.ts`

## See Also

- [screen-reader focus moves](screen-reader-focus-moves-need-the-modal-gone-and-a-real-native-view-2026-12-19.md) — another device-only behaviour that jsdom tests cannot show
