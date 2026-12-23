// @vitest-environment jsdom
import React from "react";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { fireEvent, render, screen } from "@testing-library/react";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import FullWeek from "../FullWeek";
import { ApiError } from "@/lib/api-error";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null) => url,
}));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-22",
}));
vi.mock("@/hooks/useFamily", () => ({
  useFamilyContext: () => ({
    active: true,
    profiles: [{ id: 9, name: "Ivy" }],
    isLoading: false,
  }),
}));

const meal = (over: object) => ({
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
let down: boolean;
beforeEach(() => {
  vi.clearAllMocks();
  down = false;
  api.mockImplementation(async () => {
    if (down) throw new ApiError("500: down", undefined, 500);
    return {
      json: async () => ({
        startDate: "2026-12-22",
        meals: [
          meal({}),
          meal({
            id: 2,
            plannedDate: "2026-12-24",
            name: "Fish tacos",
            audience: "profile",
            familyProfileId: 9,
          }),
        ],
      }),
    };
  });
});
function Week() {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  return (
    <FullWeek
      onPick={vi.fn()}
      onDrop={vi.fn()}
      canDrag={false}
      scrollRef={scrollRef}
    />
  );
}
const show = () =>
  render(<Week />, {
    wrapper: createQueryWrapper().wrapper,
  });

describe("FullWeek", () => {
  it("shows seven days from today with their meals", async () => {
    show();
    expect(
      await screen.findByLabelText("Dinner, Lemon salmon, 520 calories"),
    ).toBeTruthy();
    expect(screen.getByText("Dec 22 to 28")).toBeTruthy();
    expect(screen.getByLabelText("Today, Tuesday, December 22")).toBeTruthy();
    expect(
      screen.getByLabelText("Dinner, Fish tacos, 520 calories, for Ivy"),
    ).toBeTruthy();
    expect(screen.getAllByText("Nothing planned")).toHaveLength(5);
    expect(api.mock.calls).toEqual([
      ["GET", "/api/meal-plan/week?start=2026-12-22"],
    ]);
  });

  it("offers another try when the plan doesn't load", async () => {
    down = true;
    show();
    expect(await screen.findByText("Your plan didn't load.")).toBeTruthy();
    expect(screen.queryByText("Nothing planned")).toBeNull();
    down = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Lemon salmon")).toBeTruthy();
  });
});
