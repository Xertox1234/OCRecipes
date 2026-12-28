---
title: "Setting state while rendering must compare by value: an object made anew each render loops, and a memo does not save it"
track: bug
category: logic-errors
module: client
tags: [react-native, hooks, typescript, react-compiler]
applies_to: ["client/navigation/**/*.tsx", "client/hooks/**/*.ts", "client/components/**/*.tsx"]
symptoms: ["Too many re-renders when a page opens while data is already there"]
severity: high
created: 2026-12-28
---

# Setting state while rendering must compare by value: an object made anew each render loops, and a memo does not save it
## Problem

`usePill` followed a derived object with state: `if (live !== now) setNow(live)`. A page opened while a job was running crashed with "Too many re-renders". Pages already open when the job started were fine.

## Symptoms

- "Too many re-renders", but only when the component mounts with the data already there.

## Root Cause

`pillFor(jobs)` returns a new object each time, so the comparison is never equal. It looked safe because the React Compiler keeps the object while its inputs are the same. But when the **first** render sets state, React starts that render over and the compiler's cache is lost, so each try makes a new object. Vitest doesn't run the compiler, so the app and the tests don't fail alike: the first test written for this passed without the fix.

## Solution

Compare the parts that matter:

```ts
/** Outside the hook: the React Compiler gives up on two `?.` in one test. */
function samePill(a: Pill | null, b: Pill | null): boolean {
  return a?.job === b?.job && a?.more === b?.more;
}
if (!frozen && !samePill(live, now)) { setNow(live); }
```

The function stands outside the hook on purpose. With the two optional chains joined inside the hook, the compiler skipped the whole hook without a word. Only `node scripts/check-react-compiler-bailouts.js` showed it.

## Prevention

- State set while rendering is compared by primitives or stored identities, never by a derived object.
- Test the mount with the data already present, not only its arrival later.
- Run the bailout check after any such change.

## Related Files

- `client/navigation/PagePill.tsx`

## See Also

- [React Compiler skips a component reading a ref off a hook's object](../code-quality/react-compiler-skips-component-reading-ref-off-hook-object-2026-10-26.md)
