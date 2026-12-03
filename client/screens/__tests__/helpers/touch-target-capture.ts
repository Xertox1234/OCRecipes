/**
 * Shared by the screen tests that pin a control to a real 44pt box. The shared
 * react-native mock drops Pressable's `style`, so a test wraps Pressable with
 * `withCapturedPressable` (inside `vi.mock("react-native", ...)`) to keep each
 * Pressable's raw props, keyed by accessibilityLabel.
 */
import React from "react";

export const captured: Record<string, Record<string, unknown>> = {};

export function withCapturedPressable<T extends { Pressable: unknown }>(
  actual: T,
): T {
  const Capturing = React.forwardRef<unknown, Record<string, unknown>>(
    (props, ref) => {
      const label = props.accessibilityLabel as string | undefined;
      if (label) captured[label] = props;
      return React.createElement(
        actual.Pressable as React.ComponentType<Record<string, unknown>>,
        { ...props, ref },
      );
    },
  );
  Capturing.displayName = "Pressable";
  return { ...actual, Pressable: Capturing };
}

function flatten(style: unknown): Record<string, unknown> {
  if (typeof style === "function") {
    return flatten(
      (style as (s: { pressed: boolean }) => unknown)({ pressed: false }),
    );
  }
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (acc, s) => ({ ...acc, ...flatten(s) }),
      {},
    );
  }
  return (style as Record<string, unknown> | null | undefined) ?? {};
}

/** The control is a Pressable with no hitSlop and a minHeight/height of 44+. */
export function expectRealBox(label: string, width = false) {
  const props = captured[label];
  expect(props, `no Pressable captured for "${label}"`).toBeDefined();
  expect(props.hitSlop).toBeUndefined();
  const style = flatten(props.style);
  expect((style.height ?? style.minHeight) as number).toBeGreaterThanOrEqual(
    44,
  );
  if (width) {
    expect((style.width ?? style.minWidth) as number).toBeGreaterThanOrEqual(
      44,
    );
  }
}
