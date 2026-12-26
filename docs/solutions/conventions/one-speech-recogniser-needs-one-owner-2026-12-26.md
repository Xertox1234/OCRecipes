---
title: "The phone has one speech recogniser and every mounted hook hears it, so ownership belongs in one shared place"
track: knowledge
category: conventions
module: client
tags: [react-native, hooks, client-state, typescript, speech]
applies_to: ["client/lib/speech-session.ts", "client/hooks/useSpeechToText.ts", "client/hooks/useSpokenWords.ts", "client/hooks/useTTS.ts", "client/components/coach/chat-cook/**/*.tsx"]
created: 2026-12-26
---

# The phone has one speech recogniser and every mounted hook hears it, so ownership belongs in one shared place
## Rule

Start listening only through `claimMicrophone()` in `client/lib/speech-session.ts`, and take recogniser events only while `hasMicrophone(me)` is true. A component may stop only the listening or reading it started itself.

## Why

`expo-speech-recognition` is one native session with global events, and `expo-speech` is one global queue. Tabs stay mounted here, so several hooks hear every event. Without an owner, words spoken to the Coach also reached Quick Log.

What the phones really do:

- iOS sends the old session's `end` after the new one's `start`, which would end the new one. Wait for that `end` before starting, with a time limit in case it never comes.
- Two starts can wait for one `end`. The last one that is still wanted wins.
- A continuous transcript is per phrase on Android and iOS 18+, and accumulates on iOS 17 and older.
- `Speech.stop()` stops everybody's reading, and `Speech.speak()` queues. An alarm has to stop the current reading first.
- Android's permission dialog sends the app to the background. Ask before switching a listening mode on.
- Android can report on-device speech as supported while the language files are missing.
- `allowBluetooth` with a recording session drops music to call quality.

## Examples

- Spoken commands match the whole phrase ("next", "go back 2"), so a sentence that contains "next" does nothing. Keep digits, and accept "1" for "one".
- A long-running listener sorts errors into "stop" and "try again", and resets its failure count on every healthy ending.

## Exceptions

A consumer that used the broadcast on purpose breaks when it is gated. List every consumer before changing the shared hook.

In tests, the stand-in must send events to every mounted hook. One that answers only the hook under test cannot show an ownership bug.

## Related Files

- `client/lib/speech-session.ts`
- `client/hooks/useSpokenWords.ts`

## See Also

- [A speech turn can end with no words and no error](../logic-errors/speech-recognizer-can-finish-with-no-words-and-no-error-2026-12-24.md)
