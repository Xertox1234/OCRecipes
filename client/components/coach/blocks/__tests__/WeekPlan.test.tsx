// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import WeekPlan from "../WeekPlan";
import { OpenWeekContext } from "../../open-week-context";
import { ShopWeekContext } from "../../shop-week-context";
import { shoppingKey } from "../week-plan-utils";
import type { WeekShopping } from "@/hooks/useShopForWeek";
import { ApiError } from "@/lib/api-error";
import type { WeekPlanMeal } from "@shared/schemas/week-plan";

const device = vi.hoisted(() => ({ fontScale: 1 }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 390,
    height: 844,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null) => url,
}));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-22",
}));

const meal = (over: Partial<WeekPlanMeal>): WeekPlanMeal => ({
  id: 1,
  plannedDate: "2026-12-22",
  mealType: "dinner",
  name: "Lemon salmon",
  servings: 1,
  calories: 520,
  recipeId: 7,
  imageUrl: null,
  minutes: 25,
  audience: "self",
  familyProfileId: null,
  eaten: false,
  ...over,
});
const later = [
  meal({ id: 2, plannedDate: "2026-12-23", name: "Bean chili" }),
  meal({ id: 3, plannedDate: "2026-12-24", name: "Fish tacos" }),
];
const PHOTO = "https://img.test/salmon.jpg";

let server: { meals: WeekPlanMeal[]; down: boolean };
beforeEach(() => {
  vi.clearAllMocks();
  device.fontScale = 1;
  server = { meals: [meal({}), ...later], down: false };
  api.mockImplementation(async () => {
    if (server.down) throw new ApiError("500: down", undefined, 500);
    return { json: async () => ({ startDate: "2026-12-22", ...server }) };
  });
});
afterEach(() => onlineManager.setOnline(true));

const show = (snapshot?: { meals: WeekPlanMeal[] }) => {
  const { wrapper, queryClient } = createQueryWrapper();
  return {
    ...render(<WeekPlan snapshot={snapshot} />, { wrapper }),
    queryClient,
  };
};

describe("WeekPlan", () => {
  it("shows the next meal and the days after it, each read as one", async () => {
    show();
    expect(
      await screen.findByLabelText(
        "Tonight, Lemon salmon, 520 calories, 25 minutes",
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Tomorrow, Bean chili/)).toBeTruthy();
    expect(screen.getByLabelText(/^Thursday, Fish tacos/)).toBeTruthy();
  });

  it("shows the plan as it is now, not as the reply saved it", async () => {
    show({ meals: [meal({ name: "Old soup" })] });
    expect(screen.getByText("Old soup")).toBeTruthy();
    expect(await screen.findByText("Lemon salmon")).toBeTruthy();
    expect(screen.queryByText("Old soup")).toBeNull();
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  // From the day of the reply, a card two weeks old would find no meals.
  it("reads the week from today, however old the reply", async () => {
    show({ meals: [meal({ plannedDate: "2026-12-08", name: "Old soup" })] });
    expect(await screen.findByText("Lemon salmon")).toBeTruthy();
    expect(api.mock.calls).toEqual([
      ["GET", "/api/meal-plan/week?start=2026-12-22"],
    ]);
  });

  it("opens the full week, where there is one to open", async () => {
    show();
    await screen.findByText("Lemon salmon");
    expect(screen.queryByText("Open the week")).toBeNull();
    const openWeek = vi.fn();
    render(
      <OpenWeekContext.Provider value={openWeek}>
        <WeekPlan />
      </OpenWeekContext.Provider>,
      { wrapper: createQueryWrapper().wrapper },
    );
    fireEvent.click(await screen.findByText("Open the week"));
    // The button comes along, to give the screen reader back to it.
    expect(openWeek).toHaveBeenCalledWith(
      expect.objectContaining({ current: expect.anything() }),
    );
  });

  it("says so when no meal is left to eat", async () => {
    server.meals = [];
    show();
    expect(await screen.findByText("No meals coming up.")).toBeTruthy();
  });

  it("keeps the reply's plan when the read fails, and says so", async () => {
    server.down = true;
    show({ meals: [meal({})] });
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.getByText("Lemon salmon")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
  });

  // The plan may be full by now: an old reply can't say it is empty.
  it("doesn't call the week empty when the reply's meals are all past", async () => {
    server.down = true;
    show({ meals: [meal({ plannedDate: "2026-12-08", name: "Old soup" })] });
    expect(screen.queryByText("No meals coming up.")).toBeNull();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
    expect(screen.queryByText("No meals coming up.")).toBeNull();
  });

  it("keeps the last plan when a later read fails, and says so", async () => {
    const { queryClient } = show();
    await screen.findByText("Lemon salmon");
    server.down = true;
    void queryClient.invalidateQueries();
    expect(await screen.findByText("This may be out of date.")).toBeTruthy();
    expect(screen.getByText("Lemon salmon")).toBeTruthy();
  });

  it("offers to try again with nothing to show", async () => {
    server.down = true;
    show();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
    server.down = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Lemon salmon")).toBeTruthy();
  });

  it("tells a screen reader when the plan didn't load", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    server.down = true;
    show();
    await screen.findByText("Your plan didn't load.");
    expect(say.mock.calls).toEqual([["Your plan didn't load."]]);
  });

  it("shows which of the small meals are for everyone", async () => {
    server.meals = [
      meal({}),
      meal({ id: 2, plannedDate: "2026-12-23", audience: "shared" }),
      meal({ id: 3, plannedDate: "2026-12-24" }),
    ];
    show();
    expect(await screen.findAllByText("for everyone")).toHaveLength(1);
  });

  it("doesn't wait forever offline", async () => {
    onlineManager.setOnline(false);
    show();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
  });

  // Light words need the dark shade that comes with a picture.
  it("writes over the picture only when there is one", async () => {
    server.meals = [meal({ imageUrl: PHOTO })];
    show();
    await screen.findByText("Lemon salmon");
    expect(screen.getByTestId("week-plan-over-photo")).toBeTruthy();
  });

  it("drops a picture that fails, and shows the meal's next one", async () => {
    server.meals = [meal({ imageUrl: PHOTO })];
    const { container, queryClient } = show();
    await screen.findByText("Lemon salmon");
    const picture = () => container.querySelector("img");
    fireEvent.error(picture()!);
    expect(picture()).toBeNull();
    expect(screen.queryByTestId("week-plan-over-photo")).toBeNull();
    server.meals = [meal({ imageUrl: "https://img.test/new.jpg" })];
    void queryClient.invalidateQueries();
    await waitFor(() =>
      expect(picture()?.getAttribute("src")).toBe("https://img.test/new.jpg"),
    );
    expect(screen.getByTestId("week-plan-over-photo")).toBeTruthy();
  });

  it("writes on the card when there is no picture", async () => {
    show();
    await screen.findByText("Lemon salmon");
    expect(screen.queryByTestId("week-plan-over-photo")).toBeNull();
  });

  it("writes on the card at large text sizes, one meal under another", async () => {
    device.fontScale = 2;
    server.meals = [meal({ imageUrl: PHOTO }), ...later];
    show();
    await screen.findByText("Lemon salmon");
    expect(screen.queryByTestId("week-plan-over-photo")).toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId("week-plan-next").style.flexDirection).toBe(
        "column",
      ),
    );
  });

  describe("Shop for it", () => {
    const shopping = (over: Partial<WeekShopping> = {}): WeekShopping => ({
      list: null,
      making: false,
      undoing: false,
      shop: vi.fn(),
      open: vi.fn(),
      undo: vi.fn(() => true),
      ...over,
    });
    const card = (
      value: WeekShopping,
      snapshot?: { meals: WeekPlanMeal[] },
    ) => (
      <ShopWeekContext.Provider value={value}>
        <WeekPlan snapshot={snapshot} />
      </ShopWeekContext.Provider>
    );
    const madeFor = shoppingKey([meal({}), ...later]);
    const list = {
      id: 9,
      count: 12,
      meals: madeFor,
      undone: false,
      opened: false,
    };
    const showWith = (
      value: WeekShopping,
      snapshot?: { meals: WeekPlanMeal[] },
    ) =>
      render(card(value, snapshot), {
        wrapper: createQueryWrapper().wrapper,
      });

    it("shops for the week shown, where there is a list to make", async () => {
      show();
      await screen.findByText("Lemon salmon");
      expect(screen.queryByText("Shop for it")).toBeNull();
      const value = shopping();
      showWith(value);
      fireEvent.click(await screen.findByText("Shop for it"));
      expect(value.shop).toHaveBeenCalledWith("2026-12-22", madeFor);
    });

    // A new list would leave the eaten meal out; the one made still fits.
    it("counts a meal eaten since as the same shopping", () => {
      expect(shoppingKey([meal({ eaten: true }), ...later])).toBe(madeFor);
    });

    it("isn't offered on a plan that didn't load", async () => {
      server.down = true;
      showWith(shopping(), { meals: [meal({})] });
      await screen.findByText("Try again");
      expect(screen.getByText("Lemon salmon")).toBeTruthy();
      expect(screen.queryByText("Shop for it")).toBeNull();
    });

    // The card shows no meal for one family member, but it needs shopping.
    it("is offered when only a family member's meal is left", async () => {
      server.meals = [meal({ audience: "profile", familyProfileId: 4 })];
      showWith(shopping());
      expect(await screen.findByText("Shop for it")).toBeTruthy();
      expect(screen.getByText("No meals coming up.")).toBeTruthy();
    });

    it("isn't offered with nothing left to cook", async () => {
      server.meals = [meal({ eaten: true })];
      showWith(shopping());
      await screen.findByText("No meals coming up.");
      expect(screen.queryByText("Shop for it")).toBeNull();
    });

    it("then says what it made, with Open and Undo", async () => {
      const value = shopping({ list });
      showWith(value);
      expect(
        await screen.findByText("Grocery list made · 12 items"),
      ).toBeTruthy();
      expect(screen.queryByText("Shop for it")).toBeNull();
      fireEvent.click(screen.getByText("Open the list"));
      expect(value.open).toHaveBeenCalled();
      fireEvent.click(screen.getByText("Undo"));
      expect(value.undo).toHaveBeenCalled();
    });

    it("offers it again once a meal was added", async () => {
      showWith(shopping({ list: { ...list, meals: shoppingKey(later) } }));
      expect(await screen.findByText("Shop for it")).toBeTruthy();
      expect(screen.getByText("Undo")).toBeTruthy();
    });

    it.each([
      ["another recipe", { recipeId: 8 }],
      ["more servings", { servings: 2 }],
      ["everyone", { audience: "shared" as const }],
    ])("offers it again once a meal is for %s", async (_, change) => {
      server.meals = [meal(change), ...later];
      showWith(shopping({ list }));
      expect(await screen.findByText("Shop for it")).toBeTruthy();
    });

    it("has no Undo once the list was opened, or while making another", async () => {
      const { rerender } = showWith(
        shopping({ list: { ...list, opened: true } }),
      );
      await screen.findByText("Grocery list made · 12 items");
      expect(screen.queryByText("Undo")).toBeNull();
      rerender(card(shopping({ list, making: true })));
      expect(screen.queryByText("Undo")).toBeNull();
    });

    it("keeps Undo, and stops the other button, while undoing", async () => {
      const value = shopping({ list, undoing: true });
      showWith(value);
      expect(await screen.findByText("Undo")).toBeTruthy();
      fireEvent.click(screen.getByText("Open the list"));
      expect(value.open).not.toHaveBeenCalled();
    });

    it("doesn't, for a meal only moved to another day", async () => {
      server.meals = [...later].reverse().concat(meal({}));
      showWith(shopping({ list }));
      expect(await screen.findByText("Open the list")).toBeTruthy();
      expect(screen.queryByText("Shop for it")).toBeNull();
    });

    it("offers it again after Undo, and moves the screen reader to the line", async () => {
      const event = vi.fn();
      (
        AccessibilityInfo as { sendAccessibilityEvent?: unknown }
      ).sendAccessibilityEvent = event;
      const { rerender } = showWith(shopping({ list }));
      fireEvent.click(await screen.findByText("Undo"));
      expect(event).not.toHaveBeenCalled();
      rerender(card(shopping({ list: { ...list, undone: true } })));
      expect(screen.queryByText("Undo")).toBeNull();
      expect(screen.getByText("Shop for it")).toBeTruthy();
      const line = screen.getByLabelText("Undone: Grocery list made, 12 items");
      expect(event).toHaveBeenCalledWith(line, "focus");
    });

    it("still moves it when Undo was pressed twice", async () => {
      const event = vi.fn();
      (
        AccessibilityInfo as { sendAccessibilityEvent?: unknown }
      ).sendAccessibilityEvent = event;
      // The second press is refused: the first is still running.
      const undo = vi.fn(() => false).mockReturnValueOnce(true);
      const { rerender } = showWith(shopping({ list, undo }));
      fireEvent.click(await screen.findByText("Undo"));
      rerender(card(shopping({ list, undo, undoing: true })));
      fireEvent.click(screen.getByText("Undo"));
      expect(undo).toHaveBeenCalledTimes(2);
      rerender(card(shopping({ list: { ...list, undone: true }, undo })));
      expect(event).toHaveBeenCalledWith(
        screen.getByLabelText("Undone: Grocery list made, 12 items"),
        "focus",
      );
    });

    it("moves it to the line too when a changed list is kept", async () => {
      const event = vi.fn();
      (
        AccessibilityInfo as { sendAccessibilityEvent?: unknown }
      ).sendAccessibilityEvent = event;
      const undo = () => true;
      const { rerender } = showWith(shopping({ list, undo }));
      fireEvent.click(await screen.findByText("Undo"));
      const kept = { ...list, opened: true };
      rerender(card(shopping({ list: kept, undo, undoing: true })));
      rerender(card(shopping({ list: kept, undo })));
      expect(screen.queryByText("Undo")).toBeNull();
      expect(event).toHaveBeenCalledExactlyOnceWith(
        screen.getByLabelText("Grocery list made, 12 items"),
        "focus",
      );
    });

    it.each([
      ["never began", false],
      ["failed", true],
    ])("forgets an undo that %s here", async (_, began) => {
      const event = vi.fn();
      (
        AccessibilityInfo as { sendAccessibilityEvent?: unknown }
      ).sendAccessibilityEvent = event;
      const undo = () => began;
      const { rerender } = showWith(shopping({ list, undo }));
      fireEvent.click(await screen.findByText("Undo"));
      rerender(card(shopping({ list, undo, undoing: began })));
      rerender(card(shopping({ list, undo })));
      rerender(card(shopping({ list: { ...list, undone: true } })));
      expect(event).not.toHaveBeenCalled();
    });

    // Two week cards can be open, both with the line.
    it("leaves the screen reader alone when another card undid it", async () => {
      const event = vi.fn();
      (
        AccessibilityInfo as { sendAccessibilityEvent?: unknown }
      ).sendAccessibilityEvent = event;
      const { rerender } = showWith(shopping({ list }));
      await screen.findByText("Undo");
      rerender(card(shopping({ list: { ...list, undone: true } })));
      expect(screen.queryByText("Undo")).toBeNull();
      expect(event).not.toHaveBeenCalled();
    });
  });
});
