---
title: "Growing text in a box with a height limit shrinks on iOS and loses its newest words, unless it can scroll"
track: bug
category: logic-errors
module: client
tags: [react-native, design-system, accessibility, ios]
applies_to: ["client/components/coach/TalkBloom.tsx", "client/components/coach/**/*.tsx"]
symptoms: ["The last lines of a long live transcript are missing on iOS"]
severity: low
created: 2026-12-28
---

# Growing text in a box with a height limit shrinks on iOS and loses its newest words, unless it can scroll
## Problem

While the person talks, their words appear above the message line, in a box that may not grow past the chat. In a plain `View` a long message was cut on iOS, and it was the end that went: the words just said.

## Symptoms

- Long text stops growing and its last lines are missing.

## Root Cause

At the limit, layout shrinks the text's own box. iOS then draws from the top as many lines as fit.

## Solution

Let it scroll, and stay at the end:

```tsx
<ScrollView
  ref={said}
  style={{ flexGrow: 0, flexShrink: 1 }}
  onContentSizeChange={() => said.current?.scrollToEnd({ animated: false })}
>
```

`flexGrow: 0` keeps the box as small as short words need.

## Prevention

- Try live text with four times what you expect, at the largest text size.

## Related Files

- `client/components/coach/TalkBloom.tsx` (`TalkWords`)
