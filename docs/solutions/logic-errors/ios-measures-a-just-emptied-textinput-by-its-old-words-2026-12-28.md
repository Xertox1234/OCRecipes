---
title: "iOS measures a growing TextInput that was just emptied by the words it had, so the line stays tall after sending"
track: bug
category: logic-errors
module: client
tags: [react-native, design-system, hooks, ios, textinput]
applies_to: ["client/components/coach/MessageLine.tsx", "client/components/**/*Input*.tsx"]
symptoms: ["The message box stays several lines tall on iOS after the message was sent"]
severity: low
created: 2026-12-28
---

# iOS measures a growing TextInput that was just emptied by the words it had, so the line stays tall after sending
## Problem

The message line grows with what is typed. After a long message was sent, the field was empty and still several lines tall on iOS.

## Symptoms

- The field keeps its old height after `value` becomes `""`, until something else about it changes.
- Android is fine, and so are the tests.

## Root Cause

When the value is cleared from JS, iOS sizes the field with the text it still has. It measures again only when something about the field changes.

## Solution

Hold it to one line for one frame, then let go. The change of `lines` is what makes it measure again:

```tsx
const empty = value === "";
const [wasEmpty, setWasEmpty] = useState(empty);
useEffect(() => {
  const frame = requestAnimationFrame(() => setWasEmpty(empty));
  return () => cancelAnimationFrame(frame);
}, [empty]);
const lines = empty && !wasEmpty ? 1 : MAX_LINES;
```

## Prevention

- Check every growing field on iOS with three lines typed, then sent.
- Don't clear by remounting with a new `key`: that closes the keyboard.

## Related Files

- `client/components/coach/MessageLine.tsx`
