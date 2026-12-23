// @vitest-environment jsdom
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import CoachWeekSheet from "../CoachWeekSheet";

const { api, sheets } = vi.hoisted(() => ({
  api: vi.fn(),
  /** By `stackBehavior`: the week has none, the meal's sheet is pushed. */
  sheets: {} as Record<
    string,
    { present: () => void; dismiss: () => void; shown: boolean }
  >,
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null) => url,
}));
vi.mock("@/hooks/useLocalToday", () => ({ useLocalToday: () => "2026-12-22" }));
vi.mock("@/hooks/useFamily", () => ({
  useFamilyContext: () => ({ active: false, profiles: [], isLoading: false }),
}));
vi.mock("@/hooks/useSheetBackHandler", () => ({
  useSheetBackHandler: () => ({
    onSheetChange: vi.fn(),
    onSheetAnimate: vi.fn(),
  }),
}));
vi.mock("@gorhom/bottom-sheet", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<typeof import("@gorhom/bottom-sheet")>()),
    BottomSheetModal: ({
      ref,
      children,
      onDismiss,
      stackBehavior = "week",
    }: {
      ref?: React.Ref<unknown>;
      children?: React.ReactNode;
      onDismiss?: () => void;
      stackBehavior?: string;
    }) => {
      const [shown, setShown] = ReactActual.useState(false);
      const handle = {
        shown,
        present: () => setShown(true),
        dismiss: () => {
          setShown(false);
          onDismiss?.();
        },
      };
      sheets[stackBehavior] = handle;
      ReactActual.useImperativeHandle(ref, () => handle);
      return shown ? (
        <div data-testid={`sheet-${stackBehavior}`}>{children}</div>
      ) : null;
    },
  };
});

const meal = (over: object) => ({
  id: 1,
  plannedDate: "2026-12-22",
  mealType: "dinner",
  name: "Bean chili",
  servings: 1,
  calories: 560,
  recipeId: 7,
  imageUrl: null,
  minutes: 25,
  audience: "self",
  familyProfileId: null,
  eaten: false,
  ...over,
});
let meals: ReturnType<typeof meal>[];
let refuse: boolean;
const focus = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  (
    AccessibilityInfo as { sendAccessibilityEvent?: unknown }
  ).sendAccessibilityEvent = focus;
  refuse = false;
  meals = [
    meal({}),
    meal({ id: 2, mealType: "lunch", name: "Rice bowl", eaten: true }),
  ];
  api.mockImplementation(
    async (method: string, url: string, body?: { plannedDate: string }) => {
      if (method === "GET")
        return { json: async () => ({ startDate: "2026-12-22", meals }) };
      if (refuse) throw new Error("409: no");
      const id = Number(url.split("/")[4]);
      meals = meals.map((m) =>
        m.id === id ? { ...m, plannedDate: body?.plannedDate ?? "" } : m,
      );
      return { json: async () => ({}) };
    },
  );
});

const CHILI = "Dinner, Bean chili, 560 calories";
async function openMeal() {
  render(<CoachWeekSheet open onClosed={vi.fn()} />, {
    wrapper: createQueryWrapper().wrapper,
  });
  fireEvent.click(await screen.findByRole("button", { name: CHILI }));
}
const week = () => screen.getByTestId("sheet-week");
const covered = () =>
  week().firstElementChild?.getAttribute("aria-hidden") === "true";

describe("CoachWeekSheet: moving a meal", () => {
  it("offers only the meals that can move", async () => {
    await openMeal();
    expect(screen.queryByRole("button", { name: /Rice bowl/ })).toBeNull();
    expect(screen.getByLabelText(/Rice bowl.*eaten/)).toBeTruthy();
  });

  it("asks for a day, then moves the meal there and says so", async () => {
    await openMeal();
    expect(screen.getByText("Tuesday dinner · 560 cal")).toBeTruthy();
    // The day it is on is not a choice.
    expect(screen.getAllByRole("radio")).toHaveLength(6);
    expect(covered()).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    const line = await screen.findByLabelText("Moved to Friday, Bean chili");
    expect(sheets.push.shown).toBe(false);
    expect(covered()).toBe(false);
    expect(api).toHaveBeenCalledWith("PATCH", "/api/meal-plan/items/1/date", {
      plannedDate: "2026-12-25",
    });
    // The card is on another day now, so the screen reader goes to the line.
    await waitFor(() => expect(focus).toHaveBeenLastCalledWith(line, "focus"));
  });

  it("undoes the move", async () => {
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    fireEvent.click(await screen.findByText("Undo"));
    expect(
      await screen.findByLabelText("Moved back to Tuesday, Bean chili"),
    ).toBeTruthy();
    expect(api).toHaveBeenLastCalledWith(
      ...(["GET", "/api/meal-plan/week?start=2026-12-22"] as const),
    );
    expect(meals[0].plannedDate).toBe("2026-12-22");
    expect(screen.queryByText("Undo")).toBeNull();
  });

  it("says so when the meal didn't move", async () => {
    refuse = true;
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    expect(
      await screen.findByLabelText("Didn't move, Bean chili"),
    ).toBeTruthy();
    expect(screen.queryByText("Undo")).toBeNull();
  });

  it("closed without a move, gives the meal back to the screen reader", async () => {
    await openMeal();
    expect(
      screen
        .getByRole("button", { name: "Pick a day" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    act(() => sheets.push.dismiss());
    expect(focus).toHaveBeenLastCalledWith(
      screen.getByRole("button", { name: CHILI }),
      "focus",
    );
    expect(api.mock.calls.filter(([m]) => m === "PATCH")).toEqual([]);
  });
});
