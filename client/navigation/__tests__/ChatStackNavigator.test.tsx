// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import { reactProps } from "../../../test/utils/react-props";
import { renderComponent } from "../../../test/utils/render-component";
import ChatStackNavigator from "../ChatStackNavigator";

/**
 * One Coach chat for every plan (owner decision 2026-11-30): CoachPro is the
 * stack's only first screen, so there is no `initialRouteName` to pick and no
 * Chat / ChatList route left. The `isPremiumResolved` mount guard stays:
 * CoachProScreen reads the plan through `usePremiumFeature`, which reads the
 * free defaults until the subscription resolves, so mounting early would show
 * a Coach Pro user the free layout (and keep it, with no retry, on a hard
 * subscription error).
 *
 * `@react-navigation/native-stack` is mocked to a thin `Navigator`/`Screen`
 * double so this asserts the actual props the component passes. See
 * docs/solutions/conventions/rn-component-render-test-jsdom-pattern-2026-05-16.md
 * for the render-test pattern this follows (first navigator instance).
 */

const {
  mockUsePremiumFeature,
  premiumContextState,
  registeredScreenNames,
  registeredGetIds,
  registeredComponents,
  coachV2State,
  captured,
} = vi.hoisted(() => ({
  // name -> the `component` prop that screen was registered with.
  registeredComponents: new Map<string, unknown>(),
  coachV2State: { enabled: false },
  // Raw Pressable props by accessibilityLabel: the shared mock drops style.
  captured: {} as Record<string, Record<string, unknown>>,
  mockUsePremiumFeature: vi.fn(),
  premiumContextState: {
    isPremiumResolved: true,
    isError: false,
    isPremiumStatusError: false,
    refreshSubscription: vi.fn(),
  },
  registeredScreenNames: [] as string[],
  // name -> the `getId` prop that screen was registered with (if any).
  registeredGetIds: new Map<string, unknown>(),
}));

vi.mock("@react-navigation/native-stack", () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({
      initialRouteName,
      children,
    }: {
      initialRouteName?: string;
      children?: React.ReactNode;
    }) => (
      <div>
        <div>{`initial:${initialRouteName}`}</div>
        {children}
      </div>
    ),
    // Records each registered screen's `name`, in order: with no
    // initialRouteName the first one is where the Coach tab lands.
    Screen: ({
      name,
      getId,
      component,
    }: {
      name: string;
      getId?: unknown;
      component?: unknown;
    }) => {
      registeredScreenNames.push(name);
      registeredComponents.set(name, component);
      if (getId !== undefined) registeredGetIds.set(name, getId);
      return null;
    },
  }),
}));

// Thin doubles — this navigator's wiring is under test, not the screens it
// hosts (each already has its own coverage). Mocking them avoids pulling in
// their full hook/context trees just to satisfy a module import.
vi.mock("@/screens/CoachProScreen", () => ({ default: () => null }));
vi.mock("@/screens/CoachHomeScreen", () => ({ default: () => null }));
// Library screens the Coach's links open inside this stack.
vi.mock("@/screens/FavouriteRecipesScreen", () => ({ default: () => null }));
vi.mock("@/screens/meal-plan/GroceryListsScreen", () => ({
  default: () => null,
}));
vi.mock("@/screens/meal-plan/GroceryListScreen", () => ({
  default: () => null,
}));
vi.mock("@/screens/meal-plan/PantryScreen", () => ({ default: () => null }));
vi.mock("@/screens/meal-plan/CookbookListScreen", () => ({
  default: () => null,
}));
vi.mock("@/screens/meal-plan/CookbookDetailScreen", () => ({
  default: () => null,
}));
vi.mock("@/screens/meal-plan/CookbookCreateScreen", () => ({
  default: () => null,
}));
vi.mock("@/screens/meal-plan/RecipeBrowserScreen", () => ({
  default: () => null,
}));
vi.mock("@/components/HeaderTitle", () => ({ HeaderTitle: () => null }));

vi.mock("@/hooks/useCoachV2", () => ({
  useCoachV2: () => ({ enabled: coachV2State.enabled, setEnabled: vi.fn() }),
}));

vi.mock("@/hooks/useScreenOptions", () => ({
  useScreenOptions: () => ({}),
}));

vi.mock("@/hooks/usePremiumFeatures", () => ({
  usePremiumFeature: mockUsePremiumFeature,
}));

vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => premiumContextState,
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: {
      backgroundDefault: "#fff",
      textSecondary: "#666",
      link: "#007AFF",
    },
  }),
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const ReactMod = await import("react");
  const Capturing = ReactMod.forwardRef<unknown, Record<string, unknown>>(
    (props, ref) => {
      const label = props.accessibilityLabel as string | undefined;
      if (label) captured[label] = props;
      return ReactMod.createElement(
        actual.Pressable as React.ComponentType<Record<string, unknown>>,
        { ...props, ref },
      );
    },
  );
  Capturing.displayName = "Pressable";
  return { ...actual, Pressable: Capturing };
});

beforeEach(() => {
  vi.clearAllMocks();
  registeredScreenNames.length = 0;
  registeredGetIds.clear();
  registeredComponents.clear();
  coachV2State.enabled = false;
  premiumContextState.isPremiumResolved = true;
  premiumContextState.isError = false;
  premiumContextState.isPremiumStatusError = false;
  premiumContextState.refreshSubscription = vi.fn();
});

describe("ChatStackNavigator — CoachPro is the Coach tab for every plan", () => {
  it.each([
    ["Coach Pro", true],
    ["free", false],
  ])("mounts a %s user on CoachPro, the first screen", (_plan, isCoachPro) => {
    mockUsePremiumFeature.mockReturnValue(isCoachPro);

    renderComponent(<ChatStackNavigator />);

    // No initialRouteName: the first registered screen is the landing one.
    expect(screen.getByText("initial:undefined")).toBeTruthy();
    expect(registeredScreenNames[0]).toBe("CoachPro");
  });

  it("registers no Chat or ChatList route (one Coach chat for every plan)", () => {
    mockUsePremiumFeature.mockReturnValue(false);

    renderComponent(<ChatStackNavigator />);

    expect(registeredScreenNames).not.toContain("Chat");
    expect(registeredScreenNames).not.toContain("ChatList");
    expect(registeredGetIds.size).toBe(0);
  });
});

describe("ChatStackNavigator — isPremiumResolved mount guard", () => {
  it("renders the loading state, not the navigator, while premium status is unresolved", () => {
    premiumContextState.isPremiumResolved = false;
    premiumContextState.isError = false;
    mockUsePremiumFeature.mockReturnValue(false);

    renderComponent(<ChatStackNavigator />);

    expect(screen.getByRole("progressbar")).toBeTruthy();
    expect(screen.queryByText(/^initial:/)).toBeNull();
  });

  it("renders the retry error state, not the navigator, on a hard subscription error with no resolved data", () => {
    premiumContextState.isPremiumResolved = false;
    premiumContextState.isError = true;
    premiumContextState.isPremiumStatusError = true;
    mockUsePremiumFeature.mockReturnValue(false);

    renderComponent(<ChatStackNavigator />);

    const retryButton = screen.getByRole("button", {
      name: /retry loading coach/i,
    });
    expect(retryButton).toBeTruthy();
    expect(screen.queryByText(/^initial:/)).toBeNull();

    fireEvent.click(retryButton);
    expect(premiumContextState.refreshSubscription).toHaveBeenCalledTimes(1);
  });

  it("keeps the loading state when only the scan-count query failed while the subscription is still loading", () => {
    // PremiumContext's isError also covers the scan-count query; only
    // isPremiumStatusError means the subscription status itself failed.
    premiumContextState.isPremiumResolved = false;
    premiumContextState.isError = true;
    premiumContextState.isPremiumStatusError = false;
    mockUsePremiumFeature.mockReturnValue(false);

    renderComponent(<ChatStackNavigator />);

    expect(screen.getByRole("progressbar")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /retry loading coach/i }),
    ).toBeNull();
  });

  it("mounts the navigator normally on a resolved-but-currently-erroring query — the retry state is only for data that has never resolved", () => {
    // isSubscriptionError/isScanCountError can flip true on a background
    // refetch after subscriptionData already resolved once (PremiumContext.tsx's
    // isError = isSubscriptionError || isScanCountError, independent of
    // isPremiumResolved). The guard's `isError && !isPremiumResolved` conjunct
    // exists precisely so this case still mounts the navigator instead of
    // showing the "never loaded" retry UI.
    premiumContextState.isPremiumResolved = true;
    premiumContextState.isError = true;
    mockUsePremiumFeature.mockReturnValue(false);

    renderComponent(<ChatStackNavigator />);

    expect(registeredScreenNames[0]).toBe("CoachPro");
    expect(
      screen.queryByRole("button", { name: /retry loading coach/i }),
    ).toBeNull();
  });
});

// Coach chat audit 2026-11-24 L12: the error replaced the screen silently,
// its retry was about 36pt, and the spinner had no name.
describe("ChatStackNavigator — loading and error states for screen readers", () => {
  it("announces the subscription error", async () => {
    const RN = await import("react-native");
    const announce = vi.spyOn(RN.AccessibilityInfo, "announceForAccessibility");
    premiumContextState.isPremiumResolved = false;
    premiumContextState.isPremiumStatusError = true;
    mockUsePremiumFeature.mockReturnValue(false);
    renderComponent(<ChatStackNavigator />);
    expect(announce).toHaveBeenCalledWith(
      "Could not load your subscription status.",
    );
    announce.mockRestore();
  });

  it("the retry is a real 44pt target", () => {
    premiumContextState.isPremiumResolved = false;
    premiumContextState.isPremiumStatusError = true;
    mockUsePremiumFeature.mockReturnValue(false);
    renderComponent(<ChatStackNavigator />);
    const props = captured["Retry loading Coach"];
    expect(props).toBeDefined();
    expect(props.hitSlop).toBeUndefined();
    const style = Object.assign(
      {},
      ...[props.style].flat(3).filter(Boolean),
    ) as Record<string, unknown>;
    expect(style.minHeight as number).toBeGreaterThanOrEqual(44);
  });

  it("names the loading spinner", () => {
    premiumContextState.isPremiumResolved = false;
    mockUsePremiumFeature.mockReturnValue(false);
    renderComponent(<ChatStackNavigator />);
    expect(reactProps(screen.getByRole("progressbar")).accessibilityLabel).toBe(
      "Loading Coach",
    );
  });
});

describe("ChatStackNavigator — the coachV2 switch picks the Coach screen", () => {
  it.each([
    ["off", false, "@/screens/CoachProScreen"],
    ["on", true, "@/screens/CoachHomeScreen"],
  ] as const)(
    "with the switch %s, the CoachPro route hosts the right screen",
    async (_state, enabled, screenModule) => {
      coachV2State.enabled = enabled;
      mockUsePremiumFeature.mockReturnValue(false);
      const expected = (await import(screenModule)).default;

      renderComponent(<ChatStackNavigator />);

      expect(registeredScreenNames[0]).toBe("CoachPro");
      expect(registeredComponents.get("CoachPro")).toBe(expected);
    },
  );
});
