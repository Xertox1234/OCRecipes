---
title: "A ref that reports only changes goes stale when the one it reports to also sets the value itself"
track: bug
category: logic-errors
module: client
tags: [react-native, hooks, performance, client-state]
applies_to: ["client/components/coach/TimelineList.tsx", "client/hooks/**/*.ts", "client/components/**/*List*.tsx"]
symptoms: ["A jump-to-latest button stays hidden although the list is scrolled back"]
severity: low
created: 2026-12-28
---

# A ref that reports only changes goes stale when the one it reports to also sets the value itself
## Problem

The chat list tells its screen when the person scrolls away from the newest message, and to save renders only when that changes. The screen also sets the same state itself: when it sends the list to today, it already counts as "at the newest". A touch stopped that scroll on the way. The list was still away and had said so before, so it said nothing, and "Latest" and the day stayed hidden while scrolled back.

## Symptoms

- A button that depends on the scroll position stays hidden or shown, until the position crosses the limit once more.

## Root Cause

"Report only changes" is right only while the reporter is the sole writer. Once the reader writes the value too, the ref remembers what was last **said**, not what the reader **holds**.

## Solution

Keep the short cut while scrolling, and say it again, changed or not, each time a scroll stops:

```ts
const onScrollStop = useCallback((e) => {
  onAwayFromEndChange(awayRef.current);
}, [onAwayFromEndChange]);
```

Setting the same state again costs React next to nothing.

## Prevention

- When a parent sets a value that a child reports, give the child a moment to repeat itself.
- Test: the parent sets it, the scroll is stopped half way, the child must speak.

## Related Files

- `client/components/coach/TimelineList.tsx`
