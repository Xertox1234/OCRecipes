// @vitest-environment jsdom
import React from "react";
import { AccessibilityInfo } from "react-native";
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
const onAdd = vi.fn();
function Week({ day }: { day?: string }) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  return (
    <FullWeek
      onPick={vi.fn()}
      onDrop={vi.fn()}
      onAdd={onAdd}
      startAt={day ?? null}
      canDrag={false}
      scrollRef={scrollRef}
    />
  );
}
const show = (day?: string) =>
  render(<Week day={day} />, {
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
    expect(screen.getAllByText("Add a meal")).toHaveLength(5);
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

  it("adds a meal to the empty day that was tapped", async () => {
    show();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Add a meal, Friday, nothing planned",
      }),
    );
    expect(onAdd).toHaveBeenCalledExactlyOnceWith("2026-12-25");
  });

  it("only says an empty day is empty while the plan may be out of date", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    const { unmount } = render(<Week />, { wrapper });
    await screen.findByText("Lemon salmon");
    unmount();
    down = true;
    await queryClient.invalidateQueries();
    render(<Week />, { wrapper });
    expect(await screen.findByText("This may be out of date.")).toBeTruthy();
    expect(screen.queryByText("Add a meal")).toBeNull();
    expect(screen.getAllByText("Nothing planned")).toHaveLength(5);
  });

  it("starts the screen reader at the day it comes back to", async () => {
    const focus = vi.fn();
    (
      AccessibilityInfo as { sendAccessibilityEvent?: unknown }
    ).sendAccessibilityEvent = focus;
    show("2026-12-25");
    await screen.findByText("Lemon salmon");
    expect(focus).toHaveBeenCalledOnce();
    expect(focus.mock.calls[0][0].getAttribute("aria-label")).toBe(
      "Friday, December 25",
    );
  });
});
