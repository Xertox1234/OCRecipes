---
title: "The shared React Native and Reanimated mocks drop layout, styles and spring callbacks, so a green test says nothing about them"
track: knowledge
category: conventions
module: client
tags: [testing, react-native, hooks, vitest, mocks]
applies_to: ["client/**/__tests__/**/*.test.tsx", "client/components/kit/**/*.tsx", "client/navigation/PagePill.tsx"]
created: 2026-12-28
---

# The shared React Native and Reanimated mocks drop layout, styles and spring callbacks, so a green test says nothing about them
## Rule

Before you trust a test about motion, size or looks, check that the mock passes the thing on. These it does not (`test/mocks/react-native.ts`, `react-native-reanimated.ts`, and jsdom itself):

| In the code | In a test |
| --- | --- |
| `withSpring(value, config, callback)` | returns the value; the callback **never runs** (that of `withTiming` runs at once) |
| `useSharedValue` | a new object each render, so nothing is kept between renders |
| `measure()` | always `null` |
| `onLayout` | never fires, so every measured height stays 0 |
| `Pressable`'s `style` | dropped |
| `marginHorizontal`, `paddingHorizontal` | missing from the `style` attribute and the computed style; only `element.style.marginHorizontal` gives the raw value back |
| types | Vitest doesn't check them; only the push gate and CI do |

## Examples

Reach a dropped prop through React's own props:

```ts
import { reactProps } from "../../../test/utils/react-props";

let el: Element | null = screen.getByRole("button", { name: "Answering" });
while (el && !reactProps(el).onLayout) el = el.parentElement;
const onLayout = reactProps(el!).onLayout as (e: object) => void;
act(() => onLayout({ nativeEvent: { layout: { height: 56 } } }));
```

For a spring's end, mock `withSpring` (`SendLift.test.tsx`) or `kitAnimate` (`PagePill.test.tsx`) in that file, keep the callback and call it yourself. Then you can also call it late.

Set `marginLeft` and `marginRight` when a test reads the computed style.

## Why

`PagePill`'s tests passed with the pill's height at 0. Deleting `+ height` from the sum that places the keyboard would have failed nothing.

A test written together with its fix proves nothing until it was seen to fail. Put the bug back for one run: take the line out, watch the test go red, put it back. Reviews of these PRs found several tests that would have stayed green without the line they were named for.

## Exceptions

For words, roles and what a tap does, the mocks are good.

## Related Files

- `test/mocks/react-native.ts`, `test/mocks/react-native-reanimated.ts`, `test/utils/react-props.ts`

## See Also

- [jsdom tests can't assert what a screen reader reaches](jsdom-rn-render-tests-cannot-assert-a11y-tree-hiding-2026-07-03.md)
- [a negative assertion needs everything that would break it](a-negative-assertion-needs-everything-that-would-break-it-2026-12-26.md)
