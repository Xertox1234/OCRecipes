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
 * in this harness; only its height context is used.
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

const mockUnread = vi.hoisted(() => ({ reply: false }));
vi.mock("@/hooks/useCoachUnreadReplies", () => ({
  useHasUnreadCoachReply: () => mockUnread.reply,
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
      <Tab.Navigator initialRouteName="CoachTab">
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
    <Tab.Navigator initialRouteName="CoachTab">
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
  mockUnread.reply = false;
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
  it("shows only the focused area, the rest hidden and out of the screen reader's reach", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("HomeTab"));
    act(() => navRef.navigate("MealPlanTab"));

    expect(isShown(scene("MealPlanTab"))).toBe(true);
    expect(isHiddenFromReaders(scene("MealPlanTab"))).toBe(false);
    // Home was left by a fade, which the timing mock finishes at once.
    expect(isShown(scene("HomeTab"))).toBe(false);
    expect(isHiddenFromReaders(scene("HomeTab"))).toBe(true);
  });

  it("keeps the area you came from drawn while the Coach slides up over it, unreachable", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("MealPlanTab"));
    act(() => navRef.navigate("CoachTab"));

    expect(isShown(scene("CoachTab"))).toBe(true);
    expect(isShown(scene("MealPlanTab"))).toBe(true);
    expect(isHiddenFromReaders(scene("MealPlanTab"))).toBe(true);
    expect(isShown(scene("HomeTab"))).toBe(false);
  });

  it("keeps the Coach mounted on another area, so a streaming reply is not cut off", () => {
    renderComponent(<App />);
    act(() => navRef.navigate("MealPlanTab"));
    expect(screen.getByText("Coach page")).toBeTruthy();
  });

  it("leaves room for the home indicator under the Coach, where nothing floats", () => {
    renderComponent(<App />);
    expect(screen.getByTestId("room-Coach").textContent).toBe("34");

    act(() => navRef.navigate("CoachTab", { screen: "Pushed" }));
    expect(screen.getByTestId("room-Grocery list").textContent).toBe("34");
  });

  it("opens on the Coach", () => {
    renderComponent(<App />);
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
  });

  it("a link that starts the app on another area is not pulled back to the Coach", () => {
    renderComponent(<App linkedTo="MealPlanTab" />);
    expect(navRef.getCurrentRoute()?.name).toBe("MealPlanTab");
  });

  it("keeps the Coach open: Android back on the chat leaves the app", () => {
    // The test double of react-native has no exitApp; give it one.
    const exitApp = vi.fn();
    Object.assign(RN.BackHandler, { exitApp });
    renderComponent(<App />);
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

  // The bar's Coach dot, now on the one way back to the chat.
  it("marks the Coach button, and says so, while a reply is unread", () => {
    const { rerender } = renderComponent(<App />);
    act(() => navRef.navigate("MealPlanTab"));
    expect(screen.queryByTestId("coach-button-dot")).toBeNull();

    mockUnread.reply = true;
    rerender(<App />);
    act(() => navRef.navigate("ProfileTab"));
    expect(screen.getByTestId("coach-button-dot")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Back to your Coach, new reply" }),
    );
    expect(navRef.getCurrentRoute()?.name).toBe("Chat");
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
