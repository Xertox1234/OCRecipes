// @vitest-environment jsdom
import React from "react";
import { act } from "@testing-library/react";
import { AccessibilityInfo, type ViewInstance } from "react-native";
import {
  BaseNavigationContainer,
  StackActions,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
  type ParamListBase,
} from "@react-navigation/native";
import { renderComponent } from "../../../test/utils/render-component";
import { peekPendingAudience, setPendingAudience } from "@/lib/plan-audience";
import { endChatCook, getChatCook } from "@/lib/chat-cook-session";
import { openCookingInChat, startCooking } from "@/navigation/openCooking";
import { useCoachHomeSheets } from "../useCoachHomeSheets";

const { root } = vi.hoisted(() => ({
  root: { navigate: (..._args: unknown[]) => {} },
}));
vi.mock("@/navigation/navigationRef", () => ({
  navigationRef: {
    isReady: () => true,
    navigate: (...args: unknown[]) => root.navigate(...args),
  },
}));

/**
 * From the week to the recipes and back, on the real routers with the app's
 * nesting: a root stack, the tabs, the Coach's own stack. Which screen or tab
 * hears "focus" and "blur" is what decides whether the week comes back.
 */
type BuilderProps = Parameters<typeof useNavigationBuilder>[1];
// Every screen stays mounted, as in the app.
function StackView(props: BuilderProps) {
  const { state, descriptors, render } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return render(
    <>
      {state.routes.map(({ key }) => (
        <React.Fragment key={key}>{descriptors[key].render()}</React.Fragment>
      ))}
    </>,
  );
}
function TabView(props: BuilderProps) {
  const { state, descriptors, render } = useNavigationBuilder(TabRouter, props);
  return render(
    <>
      {state.routes.map(({ key }) => (
        <React.Fragment key={key}>{descriptors[key].render()}</React.Fragment>
      ))}
    </>,
  );
}
const Root = createNavigatorFactory(StackView)();
const Tabs = createNavigatorFactory(TabView)();
const Chat = createNavigatorFactory(StackView)();

let sheets: ReturnType<typeof useCoachHomeSheets>;
function Home() {
  const now = useCoachHomeSheets();
  React.useLayoutEffect(() => {
    sheets = now;
  });
  return null;
}
const Blank = () => null;
const CoachStack = () => (
  <Chat.Navigator>
    <Chat.Screen name="CoachPro" component={Home} />
    <Chat.Screen name="RecipeBrowser" component={Blank} />
  </Chat.Navigator>
);
const Main = () => (
  <Tabs.Navigator initialRouteName="CoachTab">
    <Tabs.Screen name="MealPlanTab" component={Blank} />
    <Tabs.Screen name="CoachTab" component={CoachStack} />
  </Tabs.Navigator>
);

const DAY = "2026-12-25";
const DINNER = { plannedDate: DAY, mealType: "dinner" };

describe("adding a meal from the week", () => {
  const focus = vi.fn();
  const button = { current: {} as ViewInstance };
  let nav: ReturnType<typeof createNavigationContainerRef<ParamListBase>>;
  beforeEach(() => {
    vi.clearAllMocks();
    (
      AccessibilityInfo as { sendAccessibilityEvent?: unknown }
    ).sendAccessibilityEvent = focus;
  });

  const go = (name: string) =>
    act(() => {
      nav.dispatch({ type: "NAVIGATE", payload: { name } });
    });
  const back = () =>
    act(() => {
      nav.goBack();
    });
  const weekGone = () =>
    act(() => {
      sheets.onWeekClosed();
    });
  /** Opens the week and taps "Add a meal"; the week is still closing. */
  const leave = () => {
    nav = createNavigationContainerRef<ParamListBase>();
    renderComponent(
      <BaseNavigationContainer ref={nav}>
        <Root.Navigator>
          <Root.Screen name="Main" component={Main} />
          <Root.Screen name="FeaturedRecipeDetail" component={Blank} />
        </Root.Navigator>
      </BaseNavigationContainer>,
    );
    act(() => sheets.openWeek(button));
    act(() => {
      sheets.addMeal(DAY);
      sheets.addMeal("2026-12-26");
    });
  };

  it("closes the week and opens the recipes for that day's dinner, once", () => {
    leave();
    expect(sheets.weekOpen).toBe(false);
    expect(nav.getCurrentRoute()).toMatchObject({
      name: "RecipeBrowser",
      params: DINNER,
    });
    weekGone();
    // On its way to another screen, not back to the chat.
    expect(focus).not.toHaveBeenCalled();
  });

  it("comes back to the week, at that day, one time", () => {
    leave();
    weekGone();
    back();
    expect(sheets).toMatchObject({ weekOpen: true, weekDay: DAY });
    expect(focus).not.toHaveBeenCalled();

    weekGone();
    expect(sheets.weekDay).toBeNull();
    expect(focus).toHaveBeenCalledExactlyOnceWith(button.current, "focus");
    go("RecipeBrowser");
    back();
    expect(sheets.weekOpen).toBe(false);
  });

  it("comes back to the week after a recipe opened over the tabs", () => {
    leave();
    weekGone();
    go("FeaturedRecipeDetail");
    expect(nav.getCurrentRoute()?.name).toBe("FeaturedRecipeDetail");
    back();
    expect(sheets.weekOpen).toBe(false);
    back();
    expect(sheets).toMatchObject({ weekOpen: true, weekDay: DAY });
  });

  const CHILI = {
    recipeId: 7,
    recipeType: "community" as const,
    title: "Bean chili",
    servings: null,
  };

  it("cooking a recipe found there lands in the chat, not on the week", async () => {
    leave();
    root.navigate = (...args) =>
      (nav.navigate as (...a: unknown[]) => void)(...args);
    weekGone();
    go("FeaturedRecipeDetail");
    await act(async () => openCookingInChat("41", CHILI));
    expect(getChatCook()).toMatchObject(CHILI);
    expect(nav.getCurrentRoute()?.name).toBe("CoachPro");
    // The recipe page and the recipes are gone, not left under the chat.
    const routes = nav.getRootState()?.routes ?? [];
    expect(routes.map((r) => r.name)).toEqual(["Main"]);
    const chat = routes[0].state?.routes.find((r) => r.name === "CoachTab");
    expect(chat?.state?.routes.map((r) => r.name)).toEqual(["CoachPro"]);
    expect(sheets.weekOpen).toBe(false);
    // The step takes the focus itself.
    expect(focus).not.toHaveBeenCalled();
    act(() => endChatCook());
  });

  // Its step is about to open in front, for the recipe cooked all along.
  it("a timer's ring on the way lands in the chat, not on the week", () => {
    leave();
    weekGone();
    act(() => sheets.closeAny());
    back();
    expect(nav.getCurrentRoute()?.name).toBe("CoachPro");
    expect(sheets.weekOpen).toBe(false);
    expect(focus).not.toHaveBeenCalled();
  });

  it("comes back to the week when something was cooking already", () => {
    startCooking(CHILI);
    leave();
    weekGone();
    back();
    expect(sheets.weekOpen).toBe(true);
    act(() => endChatCook());
  });

  it("waits for the week to finish closing before it opens it again", () => {
    // gorhom ignores a sheet asked to open while it is being dismissed.
    leave();
    back();
    expect(sheets.weekOpen).toBe(false);
    weekGone();
    expect(sheets).toMatchObject({ weekOpen: true, weekDay: DAY });
    expect(focus).not.toHaveBeenCalled();

    weekGone();
    expect(sheets).toMatchObject({ weekOpen: false, weekDay: null });
  });

  it("leaves the week closed after a visit to another tab, and gives its card the focus", () => {
    leave();
    weekGone();
    go("MealPlanTab");
    go("CoachTab");
    expect(focus).not.toHaveBeenCalled();
    act(() => {
      nav.dispatch(StackActions.popToTop());
    });
    expect(nav.getCurrentRoute()?.name).toBe("CoachPro");
    expect(sheets.weekOpen).toBe(false);
    expect(focus).toHaveBeenCalledExactlyOnceWith(button.current, "focus");
  });

  it("leaves the focus to an open cooking step, which takes it itself", () => {
    act(() => startCooking(CHILI));
    leave();
    weekGone();
    go("MealPlanTab");
    go("CoachTab");
    act(() => {
      nav.dispatch(StackActions.popToTop());
    });
    expect(nav.getCurrentRoute()?.name).toBe("CoachPro");
    expect(focus).not.toHaveBeenCalled();
    act(() => endChatCook());
  });

  it("forgets who the Plan tab's menu was about to add a meal for", () => {
    setPendingAudience(DINNER, { audience: "profile", familyProfileId: 7 });
    expect(peekPendingAudience(DINNER)).not.toBeNull();
    leave();
    expect(peekPendingAudience(DINNER)).toBeNull();
  });

  it("does nothing once the week is on its way out", () => {
    leave();
    weekGone();
    back();
    weekGone();
    act(() => sheets.addMeal(DAY));
    expect(nav.getCurrentRoute()?.name).toBe("CoachPro");
  });
});
