// @vitest-environment jsdom
import React from "react";
import { BottomTabBarHeightContext } from "@react-navigation/bottom-tabs";
import { act, fireEvent, screen } from "@testing-library/react";
import {
  BaseNavigationContainer,
  StackRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from "@react-navigation/native";
import * as RN from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { withTiming } from "react-native-reanimated";
import { renderComponent } from "../../../test/utils/render-component";
import { setCookStepOpen } from "@/lib/chat-cook-session";
import {
  useSheetBackHandler,
  type UseSheetBackHandlerResult,
} from "@/hooks/useSheetBackHandler";
import { SHEET_OPEN_MS } from "../CoachSheetFrame";
import { createSheetTabNavigator } from "../SheetTabNavigator";

/**
 * Wiring for the Coach sheet's tab navigator, against the real TabRouter: the
 * pure decisions are pinned in coach-sheet-utils.test.ts, this pins that the
 * navigator draws what they decide. The bottom-tabs package is a global stub
 * in this harness; the bar here is a plain list of buttons.
 */

// A phone with a home indicator, so "room below the content" is not 0.
vi.mock("react-native-safe-area-context", async () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

vi.mock("@react-navigation/bottom-tabs", async () => {
  const ReactMod = await import("react");
  return {
    BottomTabBarHeightContext: ReactMod.createContext<number | undefined>(
      undefined,
    ),
    BottomTabBar: ({
      state,
      navigation,
    }: {
      state: { routes: { key: string; name: string }[] };
      navigation: { navigate: (name: string) => void };
    }) => (
      <div data-testid="tab-bar">
        {state.routes.map((route) => (
          <button
            key={route.key}
            onClick={() => navigation.navigate(route.name)}
          >
            {`go-${route.name}`}
          </button>
        ))}
      </div>
    ),
  };
});

// Every animated style the navigator made, to work out again once its effects
// have run: the stand-in reads them during render only.
const animatedStyles = vi.hoisted(() => ({
  made: [] as (() => { transform?: { translateY?: number }[] })[],
}));
vi.mock("react-native-reanimated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("react-native-reanimated")>();
  const { useState } = await import("react");
  return {
    ...actual,
    withTiming: vi.fn(actual.withTiming),
    useAnimatedStyle: (style: (typeof animatedStyles.made)[number]) => {
      animatedStyles.made.push(style);
      return style();
    },
    // One value for good, as in the app: a new one each render would run the
    // effects that depend on it again.
    useSharedValue: (init: number) =>
      useState(() => actual.useSharedValue(init))[0],
  };
});

const mockAccessibility = vi.hoisted(() => ({ reducedMotion: false }));
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => mockAccessibility,
}));

// The app's own layout, with one flag to try the tab bar it no longer draws.
const mockCoachV2 = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/navigation/main-tabs-layout", () => ({
  MAIN_TABS_LAYOUT: {
    get tabBarHidden() {
      return mockCoachV2.enabled;
    },
    get sheetLocked() {
      return mockCoachV2.enabled;
    },
  },
}));

vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({
    theme: { backgroundDefault: "#fff", textSecondary: "#666" },
    isDark: false,
  }),
}));

const page = (label: string) =>
  function Page() {
    // The room the screen leaves below its content (useBottomTabBarHeight).
    const room = React.useContext(BottomTabBarHeightContext);
    return (
      <div>
        <div>{`${label} page`}</div>
        <div data-testid={`room-${label}`}>{String(room)}</div>
      </div>
    );
  };

/** A sheet the chat's screen owns, or null. */
let chatSheet: React.ReactNode = null;
function ChatPage() {
  const Coach = page("Coach");
  return (
    <>
      {Coach()}
      {chatSheet}
    </>
  );
}

type Tabs = {
  HomeTab: undefined;
  MealPlanTab: undefined;
  CoachTab: { screen: "Pushed" } | undefined;
  ProfileTab: undefined;
};

// A bare stack on the real StackRouter, standing in for the Coach's own stack
// so a pushed screen can be told from the chat itself.
function BareStack(props: Parameters<typeof useNavigationBuilder>[1]) {
  const { state, descriptors, render } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return render(descriptors[state.routes[state.index].key].render());
}
const Stack = createNavigatorFactory(BareStack)();
function CoachStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen name="Chat" component={ChatPage} />
      <Stack.Screen name="Pushed" component={page("Grocery list")} />
    </Stack.Navigator>
  );
}
const Tab = createSheetTabNavigator<Tabs>();
const navRef = createNavigationContainerRef<Tabs>();

function App({ linkedTo }: { linkedTo?: keyof Tabs }) {
  return (
    <BaseNavigationContainer
      ref={navRef}
      initialState={linkedTo ? { routes: [{ name: linkedTo }] } : undefined}
    >
      <Tab.Navigator
        initialRouteName={mockCoachV2.enabled ? "CoachTab" : "HomeTab"}
      >
        <Tab.Screen name="HomeTab" component={page("Home")} />
        <Tab.Screen name="MealPlanTab" component={page("Plan")} />
        <Tab.Screen name="CoachTab" component={CoachStack} />
        <Tab.Screen name="ProfileTab" component={page("Profile")} />
      </Tab.Navigator>
    </BaseNavigationContainer>
  );
}

// A root stack that keeps every screen mounted, as the native stack keeps
// the tabs mounted under a modal.
function KeepStack(props: Parameters<typeof useNavigationBuilder>[1]) {
  const { state, descriptors, render } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return render(
    <>
      {state.routes.map((route) => (
        <React.Fragment key={route.key}>
          {descriptors[route.key].render()}
        </React.Fragment>
      ))}
    </>,
  );
}
const RootStack = createNavigatorFactory(KeepStack)();

// The tabs under a root stack, so a modal can sit over them.
const rootRef = createNavigationContainerRef<{
  Main: undefined;
  Modal: undefined;
}>();
function Tabs() {
  return (
    <Tab.Navigator
      initialRouteName={mockCoachV2.enabled ? "CoachTab" : "HomeTab"}
    >
      <Tab.Screen name="HomeTab" component={page("Home")} />
      <Tab.Screen name="MealPlanTab" component={page("Plan")} />
      <Tab.Screen name="CoachTab" component={CoachStack} />
      <Tab.Screen name="ProfileTab" component={page("Profile")} />
    </Tab.Navigator>
  );
}
function AppWithModal() {
  return (
    <BaseNavigationContainer ref={rootRef}>
      <RootStack.Navigator>
        <RootStack.Screen name="Main" component={Tabs} />
        <RootStack.Screen name="Modal" component={page("Scan")} />
      </RootStack.Navigator>
    </BaseNavigationContainer>
  );
}

const scene = (name: keyof Tabs) => screen.getByTestId(`tab-scene-${name}`);
const isShown = (el: HTMLElement) => el.style.display !== "none";
const isHiddenFromReaders = (el: HTMLElement) =>
  el.getAttribute("aria-hidden") === "true";

/** Times the Coach sheet slid up. */
const slides = () =>
  vi
    .mocked(withTiming)
    .mock.calls.filter(([, config]) => config?.duration === SHEET_OPEN_MS);

/** The tab bar is slid down by its own height and a bit, out of sight. */
const isTabBarOffScreen = () => {
  const height = parseFloat(
    screen.getByTestId("sheet-tab-bar-slot").style.height,
  );
  return animatedStyles.made.some(
    (style) => style().transform?.[0]?.translateY === height + 24,
  );
};

/** The Coach sheet is slid down by the whole window, below the screen. */
const isSheetDown = () => {
  const { height } = RN.Dimensions.get("window");
  return animatedStyles.made.some(
    (style) => style().transform?.[0]?.translateY === height,
  );
};

// Android back: a live list of listeners, newest first, like the real one.
let backListeners: (() => boolean)[] = [];
const pressBack = () => {
  let handled = false;
  act(() => {
    handled = backListeners.some((listener) => listener());
  });
  return handled;
};

beforeEach(() => {
  mockAccessibility.reducedMotion = false;
  mockCoachV2.enabled = false;
  backListeners = [];
  chatSheet = null;
  animatedStyles.made = [];
  vi.spyOn(RN.BackHandler, "addEventListener").mockImplementation(
    (_event, listener) => {
      const handler = listener as () => boolean;
      backListeners.unshift(handler);
      return {
        remove: () => {
          backListeners = backListeners.filter((l) => l !== handler);
        },
      };
    },
  );
});

describe("SheetTabNavigator", () => {
  it("shows only the focused tab, the rest hidden and out of the screen reader's reach", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-MealPlanTab"));

    expect(isShown(scene("MealPlanTab"))).toBe(true);
    expect(isHiddenFromReaders(scene("MealPlanTab"))).toBe(false);
    // Home was left by a fade, which the timing mock finishes at once.
    expect(isShown(scene("HomeTab"))).toBe(false);
    expect(isHiddenFromReaders(scene("HomeTab"))).toBe(true);
  });

  it("keeps the tab you came from drawn under the Coach, unreachable, and hides the tab bar", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-MealPlanTab"));
    fireEvent.click(screen.getByText("go-CoachTab"));

    expect(isShown(scene("CoachTab"))).toBe(true);
    expect(isShown(scene("MealPlanTab"))).toBe(true);
    expect(isHiddenFromReaders(scene("MealPlanTab"))).toBe(true);
    expect(isShown(scene("HomeTab"))).toBe(false);
    expect(isHiddenFromReaders(screen.getByTestId("sheet-tab-bar-slot"))).toBe(
      true,
    );
  });

  it("closing the Coach goes back to the tab it was opened from, not the first tab", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-MealPlanTab"));
    fireEvent.click(screen.getByText("go-CoachTab"));

    fireEvent.click(screen.getByRole("button", { name: "Close Coach" }));

    expect(navRef.getCurrentRoute()?.name).toBe("MealPlanTab");
    expect(isShown(scene("CoachTab"))).toBe(false);
    expect(isHiddenFromReaders(screen.getByTestId("sheet-tab-bar-slot"))).toBe(
      false,
    );
  });

  it("keeps the Coach mounted while closed, so a streaming reply is not cut off", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-CoachTab"));
    fireEvent.click(screen.getByRole("button", { name: "Close Coach" }));

    expect(screen.getByText("Coach page")).toBeTruthy();
  });

  it("has no handle or drag on a screen pushed inside the Coach, only on the chat", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-CoachTab"));
    expect(screen.getByRole("button", { name: "Close Coach" })).toBeTruthy();

    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    expect(screen.getByText("Grocery list page")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close Coach" })).toBeNull();
  });

  it("leaves and returns as before with a screen pushed inside the Coach: tab bar back, then the slide", () => {
    renderComponent(<App />);
    // The chat first: linked to directly, the screen would be the stack's root.
    act(() => navRef.navigate("CoachTab"));
    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    expect(isTabBarOffScreen()).toBe(true);

    act(() => navRef.navigate("ProfileTab"));
    expect(isTabBarOffScreen()).toBe(false);

    vi.mocked(withTiming).mockClear();
    act(() => navRef.navigate("CoachTab"));
    expect(slides()).toHaveLength(1);
  });

  it("gives the tab bar's slot a real height, so iOS keeps its buttons in the accessibility tree", () => {
    renderComponent(<App />);
    const slot = screen.getByTestId("sheet-tab-bar-slot");
    expect(parseFloat(slot.style.height)).toBeGreaterThan(0);
  });

  it("Android back on the Coach chat closes it to the tab it came from", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-MealPlanTab"));
    fireEvent.click(screen.getByText("go-CoachTab"));

    expect(pressBack()).toBe(true);
    expect(navRef.getCurrentRoute()?.name).toBe("MealPlanTab");
  });

  it("leaves Android back alone once the Coach is closed, and on a screen pushed inside it", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-CoachTab"));
    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    expect(backListeners).toHaveLength(0);

    act(() => navRef.goBack());
    expect(backListeners).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Close Coach" }));
    expect(backListeners).toHaveLength(0);
  });

  it("leaves room for the home indicator under the Coach, where there is no tab bar", () => {
    renderComponent(<App />);
    fireEvent.click(screen.getByText("go-CoachTab"));
    expect(screen.getByTestId("room-Coach").textContent).toBe("34");

    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    expect(screen.getByTestId("room-Grocery list").textContent).toBe("34");
  });

  it("a link straight into the Coach still loads a tab to show under it", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("ProfileTab"));
    act(() => navRef.navigate("CoachTab"));
    expect(isShown(scene("ProfileTab"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Close Coach" }));
    expect(navRef.getCurrentRoute()?.name).toBe("ProfileTab");
  });
});

describe("SheetTabNavigator with the Coach v2 switch on", () => {
  beforeEach(() => {
    mockCoachV2.enabled = true;
  });

  it("opens on the Coach and draws no tab bar", () => {
    renderComponent(<App />);
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
    expect(screen.queryByTestId("sheet-tab-bar-slot")).toBeNull();
  });

  it("a link that starts the app on another area is not pulled back to the Coach", () => {
    renderComponent(<App linkedTo="MealPlanTab" />);
    expect(navRef.getCurrentRoute()?.name).toBe("MealPlanTab");
  });

  it("locks the Coach open: no handle, and Android back on the chat leaves the app", () => {
    // The test double of react-native has no exitApp; give it one.
    const exitApp = vi.fn();
    Object.assign(RN.BackHandler, { exitApp });
    renderComponent(<App />);
    expect(screen.queryByRole("button", { name: "Close Coach" })).toBeNull();

    expect(pressBack()).toBe(true);
    expect(exitApp).toHaveBeenCalledTimes(1);
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
  });

  it("leaves Android back to an open cooking step, whichever listened first", () => {
    const exitApp = vi.fn();
    Object.assign(RN.BackHandler, { exitApp });
    renderComponent(<App />);
    setCookStepOpen(true);
    expect(pressBack()).toBe(false);
    expect(exitApp).not.toHaveBeenCalled();
    setCookStepOpen(false);
    expect(pressBack()).toBe(true);
    expect(exitApp).toHaveBeenCalledTimes(1);
  });

  it("closes an open sheet on Android back, whichever listened first", () => {
    const exitApp = vi.fn();
    Object.assign(RN.BackHandler, { exitApp });
    const originalOS = RN.Platform.OS;
    RN.Platform.OS = "android";
    onTestFinished(() => {
      RN.Platform.OS = originalOS;
    });
    const dismiss = vi.fn();
    const sheetRef = React.createRef<BottomSheetModal | null>();
    // @ts-expect-error -- test double; only `.dismiss` is exercised
    sheetRef.current = { dismiss };
    let sheet: UseSheetBackHandlerResult | undefined;
    function Sheet() {
      const result = useSheetBackHandler(sheetRef);
      React.useEffect(() => {
        sheet = result;
      });
      return null;
    }
    chatSheet = <Sheet />;
    // The sheet listens first (a child's effects run first), so the tabs are
    // asked before it.
    renderComponent(<App />);
    act(() => sheet?.onSheetAnimate(-1, 0));

    expect(pressBack()).toBe(true);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();

    act(() => sheet?.onSheetChange(-1));
    expect(pressBack()).toBe(true);
    expect(exitApp).toHaveBeenCalledTimes(1);
  });

  it("leaves Android back to the Coach's own stack on a screen pushed inside it", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    expect(backListeners).toHaveLength(0);
  });

  it("offers a Coach button on the other areas that returns to the chat", () => {
    renderComponent(<App />);
    expect(
      screen.queryByRole("button", { name: "Back to your Coach" }),
    ).toBeNull();

    act(() => navRef.navigate("MealPlanTab"));
    fireEvent.click(screen.getByRole("button", { name: "Back to your Coach" }));
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
  });

  it("Android back on another area returns to the Coach", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("ProfileTab"));

    expect(pressBack()).toBe(true);
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
  });

  it("leaves room for the Coach button under the other areas", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("HomeTab"));
    expect(Number(screen.getByTestId("room-Home").textContent)).toBeGreaterThan(
      Number(screen.getByTestId("room-Coach").textContent),
    );
  });

  // Its header asks iOS how far down the clock reaches. While it slides up
  // from below the screen the answer is "not at all", and it stays there.
  it("slides the chat up, but never a screen that is open on top of it", () => {
    renderComponent(<App />);
    const awayAndBack = () => {
      act(() => navRef.navigate("MealPlanTab"));
      vi.mocked(withTiming).mockClear();
      fireEvent.click(
        screen.getByRole("button", { name: "Back to your Coach" }),
      );
    };
    act(() => navRef.navigate("MealPlanTab"));
    expect(isSheetDown()).toBe(true);
    awayAndBack();
    expect(slides()).toHaveLength(1);

    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    act(() => navRef.navigate("MealPlanTab"));
    expect(isSheetDown()).toBe(false);
    awayAndBack();
    expect(navRef.getCurrentRoute()?.name).toBe("Pushed");
    expect(slides()).toHaveLength(0);

    // Back on the chat: it is already up.
    act(() => navRef.goBack());
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
    expect(slides()).toHaveLength(0);
  });

  it("shows the tab bar when the switch goes off with a screen still open on the chat", () => {
    const { rerender } = renderComponent(<App />);
    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    act(() => navRef.navigate("ProfileTab"));

    mockCoachV2.enabled = false;
    rerender(<App />);
    expect(isTabBarOffScreen()).toBe(false);
  });

  it("leaves Android back to a modal opened over the Coach", () => {
    const exitApp = vi.fn();
    Object.assign(RN.BackHandler, { exitApp });
    renderComponent(<AppWithModal />);
    act(() => rootRef.navigate("Modal"));

    expect(pressBack()).toBe(false);
    expect(exitApp).not.toHaveBeenCalled();
  });
});
