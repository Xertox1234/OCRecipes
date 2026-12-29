// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccessibilityInfo, type ViewInstance } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import WeekPlan from "../WeekPlan";
import { OpenWeekContext } from "../../open-week-context";
import { ShopWeekContext } from "../../shop-week-context";
import { CardPressContext } from "../../card-press-context";
import { clearCardMemory } from "@/components/kit/card-memory";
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
  clearCardMemory();
  device.fontScale = 1;
  server = { meals: [meal({}), ...later], down: false };
  api.mockImplementation(async () => {
    if (server.down) throw new ApiError("500: down", undefined, 500);
    return { json: async () => ({ startDate: "2026-12-22", ...server }) };
  });
});
afterEach(() => onlineManager.setOnline(true));

const show = (
  snapshot?: { meals: WeekPlanMeal[] },
  props?: Partial<React.ComponentProps<typeof WeekPlan>>,
) => {
  const { wrapper, queryClient } = createQueryWrapper();
  return {
    ...render(<WeekPlan snapshot={snapshot} {...props} />, { wrapper }),
    queryClient,
  };
};
const top = (name: RegExp) => screen.findByRole("button", { name });
/** The card's row, once the live plan is there. */
const loaded = () => top(/^Coming up, \d+ meals? over/);
const openDay = async (day: RegExp) => {
  const row = await loaded();
  if (row.getAttribute("aria-expanded") !== "true") fireEvent.click(row);
  fireEvent.click(await top(day));
};

describe("WeekPlan", () => {
  it("is one row, which opens to a heading for each day with a meal", async () => {
    server.meals.push(
      meal({ id: 4, plannedDate: "2026-12-24", mealType: "snack" }),
    );
    show();
    fireEvent.click(await top(/^Coming up, 4 meals over 3 days$/));
    expect(screen.getByRole("button", { name: "Today, 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tomorrow, 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thursday, 2" })).toBeTruthy();
    expect(screen.queryByText("Lemon salmon")).toBeNull();
  });

  it("is as it was left when the chat draws it again", async () => {
    const first = show(undefined, { cardKey: "4-0" });
    await openDay(/^Today, 1$/);
    first.unmount();
    show(undefined, { cardKey: "4-0" });
    const day = await top(/^Today, 1$/);
    expect(day.getAttribute("aria-expanded")).toBe("true");
  });

  it("gives the chat its row, and says when it changes size", async () => {
    const rowRef = React.createRef<ViewInstance>();
    const pressed = vi.fn();
    render(
      <CardPressContext.Provider value={pressed}>
        <WeekPlan rowRef={rowRef} />
      </CardPressContext.Provider>,
      { wrapper: createQueryWrapper().wrapper },
    );
    const row = await loaded();
    expect(rowRef.current).toBe(row);
    fireEvent.click(row);
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("has a day's meals inside it, each read as one", async () => {
    server.meals.unshift(
      meal({ id: 5, mealType: "breakfast", name: "Oats", eaten: true }),
    );
    server.meals[1] = meal({ audience: "shared", imageUrl: PHOTO });
    const { container } = show();
    await openDay(/^Today, 1 of 2 left$/);
    expect(
      screen.getByLabelText(
        "Dinner, Lemon salmon, 520 calories, 25 minutes, for everyone",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("Dinner · 520 cal · 25 min · for everyone"),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Breakfast, Oats, .*, eaten$/)).toBeTruthy();
    // In the row, and beside its name.
    expect(container.querySelectorAll(`img[src="${PHOTO}"]`)).toHaveLength(2);
  });

  it("piles up to three pictures of what is next", async () => {
    server.meals = [1, 2, 3, 4].map((id) =>
      meal({
        id,
        plannedDate: `2026-12-2${id + 1}`,
        imageUrl: `https://img.test/${id}.jpg`,
      }),
    );
    const { container } = show();
    await loaded();
    expect(
      [...container.querySelectorAll("img")].map((i) => i.getAttribute("src")),
    ).toEqual([1, 2, 3].map((id) => `https://img.test/${id}.jpg`));
  });

  it("has no pile without a picture", async () => {
    show();
    await loaded();
    expect(screen.queryByTestId("picture-pile")).toBeNull();
  });

  it("is a row on the newest reply, and headings once an old one is opened", async () => {
    show(undefined, { live: false });
    expect((await loaded()).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Today, 1" })).toBeTruthy();
  });

  it("shows the plan as it is now, not as the reply saved it", async () => {
    show({ meals: [meal({ name: "Old soup" })] }, { saidOn: "2026-12-21" });
    expect(await top(/^Coming up, 1 meal over 1 day$/)).toBeTruthy();
    await openDay(/^Today, 1$/);
    expect(await top(/^Coming up, 3 meals over 3 days$/)).toBeTruthy();
    expect(screen.getByText("Lemon salmon")).toBeTruthy();
    expect(screen.queryByText("Old soup")).toBeNull();
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  // From the day of the reply, a card two weeks old would find no meals.
  it("reads the week from today, however old the reply", async () => {
    show({ meals: [meal({ plannedDate: "2026-12-08", name: "Old soup" })] });
    expect(await loaded()).toBeTruthy();
    expect(api.mock.calls).toEqual([
      ["GET", "/api/meal-plan/week?start=2026-12-22"],
    ]);
  });

  it("opens the full week, where there is one to open", async () => {
    show();
    await loaded();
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

  it("says so, with nothing to open, when no meal is left to eat", async () => {
    server.meals = [meal({ eaten: true })];
    show();
    expect(await screen.findByText("No meals coming up.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the reply's plan when the read fails, and says so", async () => {
    server.down = true;
    show({ meals: [meal({})] }, { saidOn: "2026-12-22" });
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.getByText("1 meal over 1 day")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
  });

  it("says whose plan it is while it loads, once the reply's day has passed", () => {
    api.mockImplementation(() => new Promise(() => {}));
    const today = show({ meals: [meal({})] }, { saidOn: "2026-12-22" });
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
    today.unmount();
    show({ meals: [meal({})] }, { saidOn: "2026-12-21" });
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
  });

  // Today's dinner is eaten: the snack after it is still to come.
  it("keeps the reply's plan while any meal of it is left", async () => {
    server.down = true;
    show({
      meals: [meal({ eaten: true }), meal({ id: 2, mealType: "snack" })],
    });
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.getByText("1 meal over 1 day")).toBeTruthy();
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
    await loaded();
    server.down = true;
    void queryClient.invalidateQueries();
    expect(await screen.findByText("This may be out of date.")).toBeTruthy();
    expect(await loaded()).toBeTruthy();
  });

  it("offers to try again with nothing to show", async () => {
    server.down = true;
    show();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
    server.down = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await loaded()).toBeTruthy();
  });

  it("tells a screen reader when the plan didn't load", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    server.down = true;
    show();
    await screen.findByText("Your plan didn't load.");
    expect(say.mock.calls).toEqual([["Your plan didn't load."]]);
  });

  it("doesn't wait forever offline", async () => {
    onlineManager.setOnline(false);
    show();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
  });

  it("puts a meal's picture above its words at large text sizes", async () => {
    device.fontScale = 2;
    show();
    await openDay(/^Today, 1$/);
    expect(
      screen.getByLabelText(/^Dinner, Lemon salmon/).style.flexDirection,
    ).toBe("column");
  });

  describe("Shop for it", () => {
    const shopping = (over: Partial<WeekShopping> = {}): WeekShopping => ({
      list: null,
      making: false,
      undoing: false,
      shop: vi.fn(() => true),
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
      await loaded();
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
      expect(await loaded()).toBeTruthy();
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

    it("asks the chat to show the line, on the card that made the list", async () => {
      const asked = { here: vi.fn(), there: vi.fn() };
      const both = (value: WeekShopping) => (
        <ShopWeekContext.Provider value={value}>
          <CardPressContext.Provider value={asked.there}>
            <WeekPlan />
          </CardPressContext.Provider>
          <CardPressContext.Provider value={asked.here}>
            <WeekPlan />
          </CardPressContext.Provider>
        </ShopWeekContext.Provider>
      );
      const { rerender } = render(both(shopping()), {
        wrapper: createQueryWrapper().wrapper,
      });
      await waitFor(() =>
        expect(screen.getAllByText("Shop for it")).toHaveLength(2),
      );
      fireEvent.click(screen.getAllByText("Shop for it")[1]);
      rerender(both(shopping({ making: true })));
      expect(asked.here).not.toHaveBeenCalled();
      rerender(both(shopping({ list })));
      expect(asked.here).toHaveBeenCalledTimes(1);
      const [line] = asked.here.mock.calls[0];
      expect(
        line.contains(screen.getAllByText("Grocery list made · 12 items")[1]),
      ).toBe(true);
      expect(asked.there).not.toHaveBeenCalled();
    });

    it.each([
      ["above", -40],
      ["below", 844],
    ])("leaves the chat alone once it was scrolled %s", async (_, top) => {
      const asked = vi.fn();
      const at = (value: WeekShopping) => (
        <ShopWeekContext.Provider value={value}>
          <CardPressContext.Provider value={asked}>
            <WeekPlan />
          </CardPressContext.Provider>
        </ShopWeekContext.Provider>
      );
      const { rerender } = render(at(shopping()), {
        wrapper: createQueryWrapper().wrapper,
      });
      fireEvent.click(await screen.findByText("Shop for it"));
      const place = vi
        .spyOn(Element.prototype, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(0, top, 300, 20));
      rerender(at(shopping({ list })));
      place.mockRestore();
      expect(screen.getByText("Grocery list made · 12 items")).toBeTruthy();
      expect(asked).not.toHaveBeenCalled();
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
