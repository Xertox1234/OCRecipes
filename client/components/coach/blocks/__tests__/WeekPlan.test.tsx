// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import WeekPlan from "../WeekPlan";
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

const show = (snapshot?: { meals: WeekPlanMeal[] }) =>
  render(<WeekPlan snapshot={snapshot} />, {
    wrapper: createQueryWrapper().wrapper,
  });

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

  it("offers to try again with nothing to show", async () => {
    server.down = true;
    show();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
    server.down = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Lemon salmon")).toBeTruthy();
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
});
