// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { onlineManager } from "@tanstack/react-query";
import type { WeekPlanMeal } from "@shared/schemas/week-plan";
import { useWeekPlan } from "../useWeekPlan";
import { movedMeals, useMoveMeal } from "../useMoveMeal";
import { createQueryWrapper } from "../../../test/utils/query-wrapper";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));

const meal = (id: number, plannedDate: string, mealType = "dinner") =>
  ({ id, plannedDate, mealType, name: `Meal ${id}` }) as WeekPlanMeal;
const WEEK = [
  meal(1, "2026-12-22", "lunch"),
  meal(2, "2026-12-22"),
  meal(3, "2026-12-23"),
  meal(4, "2026-12-24", "breakfast"),
  meal(5, "2026-12-24"),
  meal(6, "2026-12-24", "snack"),
];
const order = (meals: WeekPlanMeal[]) =>
  meals.map((m) => `${m.id}@${m.plannedDate.slice(-2)}`).join(" ");

describe("movedMeals", () => {
  // The same place the server gives it, so nothing jumps on the next read.
  it("puts the meal last among that day's meals of its kind", () => {
    expect(order(movedMeals(WEEK, 2, "2026-12-24"))).toBe(
      "1@22 3@23 4@24 5@24 2@24 6@24",
    );
    expect(order(movedMeals(WEEK, 6, "2026-12-22"))).toBe(
      "1@22 2@22 6@22 3@23 4@24 5@24",
    );
    expect(order(movedMeals(WEEK, 1, "2026-12-28"))).toBe(
      "2@22 3@23 4@24 5@24 6@24 1@28",
    );
  });

  it("leaves a week without that meal alone", () => {
    expect(movedMeals(WEEK, 99, "2026-12-24")).toEqual(WEEK);
  });
});

const MOVE = {
  id: 2,
  name: "Meal 2",
  from: "2026-12-22",
  to: "2026-12-24",
  back: false,
};
describe("useMoveMeal", () => {
  let answer: () => Promise<unknown>;
  const onMoved = vi.fn();
  const onFailed = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    api.mockImplementation(async (method: string) =>
      method === "GET"
        ? { json: async () => ({ startDate: "2026-12-22", meals: WEEK }) }
        : answer(),
    );
  });
  afterEach(() => onlineManager.setOnline(true));
  async function setup() {
    const { result } = renderHook(
      () => ({
        week: useWeekPlan("2026-12-22"),
        move: useMoveMeal({ onMoved, onFailed }),
      }),
      { wrapper: createQueryWrapper().wrapper },
    );
    await waitFor(() => expect(result.current.week.isSuccess).toBe(true));
    return {
      result,
      shown: () => order(result.current.week.data?.meals ?? []),
      reads: () => api.mock.calls.filter(([m]) => m === "GET").length,
    };
  }

  it("shows the meal on its new day at once, then reads the plan again", async () => {
    let finish = () => {};
    answer = () => new Promise<void>((resolve) => (finish = resolve));
    const { result, shown, reads } = await setup();
    act(() => result.current.move.mutate(MOVE));
    await waitFor(() => expect(shown()).toContain("2@24"));
    expect(onMoved).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("PATCH", "/api/meal-plan/items/2/date", {
        plannedDate: "2026-12-24",
      }),
    );
    await act(async () => finish());
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith(MOVE));
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("puts the meal back when the move fails", async () => {
    answer = async () => {
      throw new Error("409: already confirmed");
    };
    const { result, shown } = await setup();
    act(() => result.current.move.mutate(MOVE));
    await waitFor(() => expect(onFailed).toHaveBeenCalledWith(MOVE));
    expect(shown()).toBe(order(WEEK));
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("fails at once offline, without sending anything", async () => {
    const { result, shown } = await setup();
    onlineManager.setOnline(false);
    act(() => result.current.move.mutate(MOVE));
    await waitFor(() => expect(onFailed).toHaveBeenCalledWith(MOVE));
    expect(shown()).toBe(order(WEEK));
    expect(api.mock.calls.filter(([m]) => m === "PATCH")).toEqual([]);
  });
});
