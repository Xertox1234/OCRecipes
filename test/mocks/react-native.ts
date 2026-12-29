/* eslint-disable react/display-name */
// Mock react-native for Vitest — the real module uses Flow syntax that Rollup can't parse.
import React from "react";
import { vi } from "vitest";

export const Platform = {
  OS: "ios" as "ios" | "android",
  select: (obj: Record<string, unknown>) => obj[Platform.OS],
};
// vi.fn() so tests can `vi.spyOn(RN, "useColorScheme").mockReturnValue("dark")`.
// Default impl preserves the historical "always light" behaviour for tests that
// don't care.
export const useColorScheme = vi.fn((): "light" | "dark" | null => "light");
export const StyleSheet = {
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
  // The real flatten merges arrays. An identity mock handed app code that
  // destructures the result (FocusField's shell) an array, whose rest-spread
  // became `{ 0: ..., 1: ... }`: a style object with numeric keys.
  flatten: (style: unknown) => flattenStyle(style),
};
export const Appearance = { getColorScheme: () => "light" };
export const Dimensions = { get: () => ({ width: 375, height: 812 }) };
export const useWindowDimensions = () => ({
  width: 375,
  height: 812,
  scale: 2,
  fontScale: 1,
});
// vi.fn() so tests can assert calls via `vi.spyOn(RN.Alert, "alert")` or
// import `Alert` and spy directly. Default impl is a no-op.
export const Alert = { alert: vi.fn() };
// AppState — used by hooks like usePendingReminders that subscribe to
// foreground/background events. Subscription returns a `remove` function.
export const AppState = {
  addEventListener: vi.fn(() => ({ remove: vi.fn() })),
};
// BackHandler — Android hardware back button. addEventListener returns a
// NativeEventSubscription-shaped object (`.remove()`), matching the real API
// so hooks that clean up via `subscription.remove()` work unmodified in
// tests. Default impl is a no-op subscription; tests spy on it to assert
// registration and to invoke the captured handler directly.
export const BackHandler = {
  addEventListener: vi.fn(() => ({ remove: vi.fn() })),
};
// Share API — used by useFavouriteRecipes useShareRecipe. Default impl is a
// no-op resolved promise; tests `vi.spyOn(RN.Share, "share").mockResolvedValue(...)`.
export const Share = {
  share: vi.fn(() => Promise.resolve({ action: "sharedAction" })),
};
// openSettings is vi.fn() so tests can assert the permission-denied-alert
// "Open Settings" action button (e.g. `vi.spyOn(RN.Linking, "openSettings")`).
export const Linking = { openURL: async () => {}, openSettings: vi.fn() };
export const NativeModules = {};
// vi.fn() so tests can assert calls via `vi.spyOn(RN.I18nManager, "allowRTL")`,
// matching every other stateful mock in this file (Alert, AppState, etc.).
export const I18nManager = {
  isRTL: false,
  doLeftAndRightSwapInRTL: true,
  allowRTL: vi.fn(),
  forceRTL: vi.fn(),
  swapLeftAndRightInRTL: vi.fn(),
  getConstants: () => ({ isRTL: false, doLeftAndRightSwapInRTL: true }),
};

// ---------------------------------------------------------------------------
// React-component mocks for jsdom component rendering tests
// ---------------------------------------------------------------------------

/**
 * RN's two platform-split "remove this subtree from the accessibility tree"
 * props, collapsed onto the one ARIA equivalent.
 *
 * Without this they fell through `...rest` onto the raw DOM node, so the only
 * assertion available was reading back a lowercased attribute — a lookalike
 * test that proves the prop was PASSED, not that the element left the tree.
 * Mapping them to `aria-hidden` makes `queryByRole` the discriminator instead:
 * ByRole excludes `aria-hidden` subtrees from the accessible tree by default,
 * which is the actual property under test. (`getByLabelText` does NOT — it
 * still matches hidden nodes, so never assert exclusion with it.)
 *
 * Either prop alone marks the node hidden (the two are OR'd). Consequence: a
 * passing `aria-hidden` assertion proves AT LEAST ONE hiding prop is set — it
 * cannot tell which platform is covered, so a component that sets only one
 * (a real single-platform bug when the other platform has no other hiding
 * path) is masked, not surfaced. When one platform's hiding hangs on one
 * specific prop, that platform needs on-device verification.
 */
export function ariaHiddenProps(
  accessibilityElementsHidden: unknown,
  importantForAccessibility: unknown,
): { "aria-hidden"?: true } {
  return accessibilityElementsHidden === true ||
    importantForAccessibility === "no-hide-descendants"
    ? { "aria-hidden": true }
    : {};
}

/**
 * `accessibilityViewIsModal` maps to its ARIA equivalent, `aria-modal`, for
 * the same reason `ariaHiddenProps` above exists: unmapped, it falls through
 * `...rest` as a raw camelCase attribute, which React silently drops (with a
 * dev warning) rather than rendering — an empirically confirmed gap, not the
 * "lowercased passthrough" `accessible`/`accessibilityActions` have (see
 * docs/solutions/conventions/jsdom-rn-render-tests-cannot-assert-a11y-tree-hiding-2026-07-03.md).
 * Without this mapping the prop is invisible to jsdom entirely, in either
 * direction. `undefined` is omitted by React when not set, matching the
 * `aria-live` pattern above.
 */
export function ariaModalProps(accessibilityViewIsModal: unknown): {
  "aria-modal"?: true;
} {
  return accessibilityViewIsModal === true ? { "aria-modal": true } : {};
}

/**
 * Collapse an RN `style` (object, nested array, falsy entries) into the one
 * plain object a DOM element takes. Every mock that forwards `style` to a DOM
 * node goes through this: handed an array, react-dom runs
 * `element.style[0] = {...}`, which jsdom 31 rejects with a TypeError that
 * fails the render (jsdom 28 ignored it, so array styles were never applied).
 */
export function flattenStyle(
  style: unknown,
): Record<string, unknown> | undefined {
  if (!style) return undefined;
  if (!Array.isArray(style)) return style as Record<string, unknown>;
  const merged: Record<string, unknown> = {};
  for (const entry of style) Object.assign(merged, flattenStyle(entry));
  return merged;
}

/** Helper to create a forwarding mock component that renders an HTML element. */
function mockComponent(
  Element: string,
  displayName: string,
): React.ForwardRefExoticComponent<
  React.PropsWithoutRef<Record<string, unknown>> & React.RefAttributes<unknown>
> {
  const Comp = React.forwardRef<unknown, Record<string, unknown>>(
    (
      {
        children,
        testID,
        accessibilityRole,
        accessibilityLabel,
        accessibilityHint,
        accessibilityState,
        accessibilityLiveRegion,
        accessibilityElementsHidden,
        importantForAccessibility,
        accessibilityViewIsModal,
        style,
        ...rest
      },
      ref,
    ) => {
      const a11y = accessibilityState as Record<string, unknown> | undefined;
      return React.createElement(
        Element,
        {
          ref,
          style: flattenStyle(style),
          "data-testid": testID,
          role: accessibilityRole,
          "aria-label": accessibilityLabel,
          "aria-hint": accessibilityHint,
          // RN's Android-only live region maps to the ARIA equivalent so tests
          // can assert it; `undefined` is omitted by React when not set.
          "aria-live": accessibilityLiveRegion,
          ...(a11y?.disabled != null && {
            "aria-disabled": a11y.disabled,
          }),
          ...(a11y?.selected != null && {
            "aria-selected": a11y.selected,
          }),
          ...(a11y?.busy != null && {
            "aria-busy": a11y.busy,
          }),
          ...(a11y?.checked != null && {
            "aria-checked": a11y.checked,
          }),
          ...(a11y?.expanded != null && {
            "aria-expanded": a11y.expanded,
          }),
          ...ariaHiddenProps(
            accessibilityElementsHidden,
            importantForAccessibility,
          ),
          ...ariaModalProps(accessibilityViewIsModal),
          ...rest,
        } as Record<string, unknown>,
        children as React.ReactNode,
      );
    },
  );
  Comp.displayName = displayName;
  return Comp;
}

export const View = mockComponent("div", "View");

const TextBase = mockComponent("span", "Text");
// A pressable Text (inline link) clicks like a Pressable: onPress → onClick.
export const Text = React.forwardRef<unknown, Record<string, unknown>>(
  ({ onPress, ...rest }, ref) =>
    React.createElement(TextBase, { ref, onClick: onPress, ...rest }),
);
Text.displayName = "Text";

export const Pressable = React.forwardRef<unknown, Record<string, unknown>>(
  (
    {
      children,
      onPress,
      onPressIn,
      onPressOut,
      disabled,
      testID,
      accessibilityRole,
      accessibilityLabel,
      accessibilityHint,
      accessibilityState,
      accessibilityElementsHidden,
      importantForAccessibility,
      style: _style,
      ...rest
    },
    ref,
  ) => {
    // Support function-as-child for Pressable's render pattern
    const resolvedChildren =
      typeof children === "function"
        ? (children as (state: { pressed: boolean }) => React.ReactNode)({
            pressed: false,
          })
        : children;
    return React.createElement(
      "button",
      {
        ref,
        onClick: disabled ? undefined : onPress,
        onMouseDown: disabled ? undefined : onPressIn,
        onMouseUp: disabled ? undefined : onPressOut,
        disabled: disabled || undefined,
        "data-testid": testID,
        "data-important-for-accessibility": importantForAccessibility,
        role: accessibilityRole ?? "button",
        "aria-label": accessibilityLabel,
        "aria-hint": accessibilityHint,
        ...(() => {
          const a11y = accessibilityState as
            | Record<string, unknown>
            | undefined;
          return {
            ...(a11y?.disabled != null && { "aria-disabled": a11y.disabled }),
            ...(a11y?.selected != null && { "aria-selected": a11y.selected }),
            ...(a11y?.busy != null && { "aria-busy": a11y.busy }),
            ...(a11y?.checked != null && { "aria-checked": a11y.checked }),
            ...(a11y?.expanded != null && { "aria-expanded": a11y.expanded }),
          };
        })(),
        ...ariaHiddenProps(
          accessibilityElementsHidden,
          importantForAccessibility,
        ),
        ...rest,
      } as Record<string, unknown>,
      resolvedChildren as React.ReactNode,
    );
  },
);
Pressable.displayName = "Pressable";

// `accessibilityLabel` is mapped the same way `mockComponent` maps it, rather
// than falling into `...rest`. Hand-written separately from that helper, this
// was the ONE mocked component that let the prop through untranslated: it
// landed on the <img> as an unrecognised DOM attribute, so `getByLabelText`
// could never find an image by its label and every image-a11y assertion in
// the repo was silently unwritable. `alt` carries the same string so the
// element is labelled in jsdom's own terms too — both derive from the one
// prop, so they cannot desync.
export const Image = React.forwardRef<unknown, Record<string, unknown>>(
  ({ source, testID, accessibilityLabel, ...rest }, ref) =>
    React.createElement("img", {
      ref,
      src:
        typeof source === "object" && source !== null
          ? ((source as Record<string, unknown>).uri ?? "")
          : "",
      "data-testid": testID,
      "aria-label": accessibilityLabel,
      alt: accessibilityLabel,
      ...rest,
      style: flattenStyle(rest.style),
    }),
);
(Image as unknown as { displayName: string }).displayName = "Image";

export const TextInput = React.forwardRef<unknown, Record<string, unknown>>(
  (
    {
      testID,
      accessibilityHint,
      accessibilityLabel,
      placeholderTextColor: _ptc,
      onChangeText,
      ...rest
    },
    ref,
  ) =>
    React.createElement("input", {
      ref,
      "data-testid": testID,
      "aria-hint": accessibilityHint,
      "aria-label": accessibilityLabel,
      onChange: onChangeText
        ? (e: { target: { value: string } }) =>
            (onChangeText as (v: string) => void)(e.target.value)
        : undefined,
      ...rest,
      style: flattenStyle(rest.style),
    }),
);
(TextInput as unknown as { displayName: string }).displayName = "TextInput";

export const ScrollView = mockComponent("div", "ScrollView");

/** Shared flat-list rendering logic — used by FlatList and BottomSheetFlatList mocks. */
export function createFlatListMock(displayName: string) {
  const Comp = React.forwardRef<unknown, Record<string, unknown>>(
    (
      {
        data,
        renderItem,
        keyExtractor,
        ListEmptyComponent,
        ListHeaderComponent,
        ListFooterComponent,
        testID,
        // The hiding pair is the only thing read beyond the fixed list. Never
        // spread `...rest` here: it would put refreshControl,
        // contentContainerStyle and every on* handler on the DOM node.
        accessibilityElementsHidden,
        importantForAccessibility,
      },
      ref,
    ) => {
      const items = Array.isArray(data) ? data : [];
      const empty = items.length === 0 && ListEmptyComponent;
      return React.createElement(
        "div",
        {
          ref,
          "data-testid": testID,
          ...ariaHiddenProps(
            accessibilityElementsHidden,
            importantForAccessibility,
          ),
        },
        ListHeaderComponent
          ? typeof ListHeaderComponent === "function"
            ? React.createElement(
                ListHeaderComponent as React.FunctionComponent,
              )
            : (ListHeaderComponent as React.ReactNode)
          : null,
        empty
          ? typeof ListEmptyComponent === "function"
            ? React.createElement(ListEmptyComponent as React.FunctionComponent)
            : (ListEmptyComponent as React.ReactNode)
          : items.map((item: unknown, index: number) =>
              React.createElement(
                React.Fragment,
                {
                  key: keyExtractor
                    ? (
                        keyExtractor as (item: unknown, index: number) => string
                      )(item, index)
                    : String(index),
                },
                (
                  renderItem as (info: {
                    item: unknown;
                    index: number;
                  }) => React.ReactNode
                )({ item, index }),
              ),
            ),
        ListFooterComponent
          ? typeof ListFooterComponent === "function"
            ? React.createElement(
                ListFooterComponent as React.FunctionComponent,
              )
            : (ListFooterComponent as React.ReactNode)
          : null,
      );
    },
  );
  (Comp as unknown as { displayName: string }).displayName = displayName;
  return Comp;
}

export const FlatList = createFlatListMock("FlatList");

export const Modal = React.forwardRef<unknown, Record<string, unknown>>(
  ({ children, visible, testID, ...rest }, ref) =>
    visible !== false
      ? React.createElement(
          "div",
          {
            ref,
            "data-testid": testID,
            role: "dialog",
            ...rest,
            style: flattenStyle(rest.style),
          },
          children as React.ReactNode,
        )
      : null,
);
(Modal as unknown as { displayName: string }).displayName = "Modal";

export const ActivityIndicator = React.forwardRef<
  unknown,
  Record<string, unknown>
>(({ testID, ...rest }, ref) =>
  React.createElement("span", {
    ref,
    "data-testid": testID,
    role: "progressbar",
    ...rest,
    style: flattenStyle(rest.style),
  }),
);
(ActivityIndicator as unknown as { displayName: string }).displayName =
  "ActivityIndicator";

export const KeyboardAvoidingView = mockComponent(
  "div",
  "KeyboardAvoidingView",
);

export const AccessibilityInfo = {
  announceForAccessibility: () => {},
  announceForAccessibilityWithOptions: () => {},
  setAccessibilityFocus: () => {},
  isScreenReaderEnabled: () => Promise.resolve(false),
  addEventListener: () => ({ remove: () => {} }),
};

export const Keyboard = {
  isVisible: () => false,
  dismiss: () => {},
  addListener: () => ({ remove: () => {} }),
};

/** Any mounted ref has a node handle; the number itself is never inspected. */
export const findNodeHandle = (ref: unknown): number | null => (ref ? 1 : null);

export const TouchableOpacity = React.forwardRef<
  unknown,
  Record<string, unknown>
>(
  (
    {
      children,
      onPress,
      disabled,
      testID,
      accessibilityRole,
      accessibilityLabel,
      accessibilityHint,
      accessibilityState,
      accessibilityLiveRegion,
      ...rest
    },
    ref,
  ) => {
    const a11y = accessibilityState as Record<string, unknown> | undefined;
    return React.createElement(
      "button",
      {
        ref,
        onClick: disabled ? undefined : onPress,
        disabled: disabled || undefined,
        "data-testid": testID,
        role: accessibilityRole,
        "aria-label": accessibilityLabel,
        "aria-hint": accessibilityHint,
        "aria-live": accessibilityLiveRegion,
        ...(a11y?.disabled != null && { "aria-disabled": a11y.disabled }),
        ...(a11y?.selected != null && { "aria-selected": a11y.selected }),
        ...(a11y?.busy != null && { "aria-busy": a11y.busy }),
        ...(a11y?.checked != null && { "aria-checked": a11y.checked }),
        ...rest,
        style: flattenStyle(rest.style),
      } as Record<string, unknown>,
      children as React.ReactNode,
    );
  },
);
TouchableOpacity.displayName = "TouchableOpacity";

export const Switch = React.forwardRef<unknown, Record<string, unknown>>(
  (
    {
      value,
      onValueChange,
      testID,
      disabled,
      accessibilityLabel,
      accessibilityHint,
      ...rest
    },
    ref,
  ) =>
    React.createElement("input", {
      ref,
      type: "checkbox",
      // A native RN Switch exposes the switch role on iOS and Android.
      role: "switch",
      "aria-hint": accessibilityHint,
      checked: !!value,
      onChange: onValueChange
        ? () => (onValueChange as (v: boolean) => void)(!value)
        : undefined,
      disabled: disabled || undefined,
      "data-testid": testID,
      "aria-label": accessibilityLabel,
      ...rest,
      style: flattenStyle(rest.style),
    }),
);
(Switch as unknown as { displayName: string }).displayName = "Switch";

export const SafeAreaView = mockComponent("div", "SafeAreaView");

export const SectionList = React.forwardRef<unknown, Record<string, unknown>>(
  (
    {
      sections,
      renderItem,
      renderSectionHeader,
      keyExtractor,
      ListEmptyComponent,
      ListHeaderComponent,
      ListFooterComponent,
      testID,
      // Same two-prop carve-out as createFlatListMock — no `...rest`.
      accessibilityElementsHidden,
      importantForAccessibility,
    },
    ref,
  ) => {
    const sectionArr = Array.isArray(sections) ? sections : [];
    // RN counts each section header as a row, so the empty component shows
    // only when there are no sections at all.
    const empty = sectionArr.length === 0 && ListEmptyComponent;
    const slot = (component: unknown) =>
      component
        ? typeof component === "function"
          ? React.createElement(component as React.FunctionComponent)
          : (component as React.ReactNode)
        : null;
    return React.createElement(
      "div",
      {
        ref,
        "data-testid": testID,
        ...ariaHiddenProps(
          accessibilityElementsHidden,
          importantForAccessibility,
        ),
      },
      slot(ListHeaderComponent),
      empty ? slot(ListEmptyComponent) : null,
      sectionArr.map(
        (section: { title?: string; data: unknown[] }, sIdx: number) =>
          React.createElement(
            React.Fragment,
            { key: section.title ?? String(sIdx) },
            renderSectionHeader
              ? (
                  renderSectionHeader as (info: {
                    section: unknown;
                  }) => React.ReactNode
                )({ section })
              : null,
            section.data.map((item: unknown, iIdx: number) =>
              React.createElement(
                React.Fragment,
                {
                  key: keyExtractor
                    ? (
                        keyExtractor as (item: unknown, index: number) => string
                      )(item, iIdx)
                    : `${sIdx}-${iIdx}`,
                },
                (
                  renderItem as (info: {
                    item: unknown;
                    index: number;
                    section: unknown;
                  }) => React.ReactNode
                )({ item, index: iIdx, section }),
              ),
            ),
          ),
      ),
      slot(ListFooterComponent),
    );
  },
);
(SectionList as unknown as { displayName: string }).displayName = "SectionList";

export default {
  Platform,
  useColorScheme,
  StyleSheet,
  Appearance,
  Dimensions,
  Alert,
  Linking,
  NativeModules,
};
