// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import DayLog from "../DayLog";
import { ApiError } from "@/lib/api-error";
import type { DayLogBlock } from "@shared/schemas/coach-blocks";

const { api, toast } = vi.hoisted(() => ({
  api: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-22",
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const planned = {
  id: 9,
  name: "Lemon salmon",
  mealType: "dinner",
  servings: 1,
  calories: 520,
  forFamily: false,
};
const logged = {
  id: 4,
  mealPlanItemId: 9,
  name: "Lemon salmon",
  mealType: "dinner",
  servings: 1,
  calories: 520,
  protein: 40,
  carbs: 10,
  fat: 30,
  loggedAt: "2026-12-22T18:00:00.000Z",
};
const snapshot: DayLogBlock["snapshot"] = {
  totals: { calories: 900, protein: 40, carbs: 100, fat: 30 },
  goals: { calories: 2000, protein: 150, carbs: 250, fat: 67 },
  items: [],
  planned: [planned],
};

/** The three reads, answered from `server`; anything else goes to `write`. */
let server: { calories: number; eaten: boolean; down: boolean };
const write = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  server = { calories: 1155, eaten: false, down: false };
  write.mockImplementation(async (method: string) => {
    server.eaten = method === "POST";
    return { json: async () => ({}) };
  });
  api.mockImplementation(async (method: string, url: string) => {
    if (method !== "GET") return write(method, url);
    if (server.down) throw new ApiError("500: down", undefined, 500);
    const body = url.startsWith("/api/daily-summary")
      ? {
          totalCalories: server.calories,
          totalProtein: 60,
          totalCarbs: 145,
          totalFat: 38,
          itemCount: 3,
        }
      : {
          date: "2026-12-22",
          items: server.eaten ? [logged] : [],
          planned: server.eaten ? [] : [planned],
        };
    return { json: async () => body };
  });
});

const goalsKey = ["/api/goals"];
const goalsData = {
  dailyCalorieGoal: 2100,
  dailyProteinGoal: 130,
  dailyCarbsGoal: 230,
  dailyFatGoal: 70,
};

function draw(props: Partial<React.ComponentProps<typeof DayLog>> = {}) {
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryDefaults(goalsKey, { queryFn: async () => goalsData });
  return render(
    <DayLog date="2026-12-22" snapshot={snapshot} canAct {...props} />,
    { wrapper },
  );
}

describe("DayLog", () => {
  it("shows the reply's numbers, marked, until the day has loaded", async () => {
    draw();
    expect(screen.getByText("900")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  it("keeps all of the reply's numbers when a read fails", async () => {
    server.down = true;
    draw();
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(screen.getByText("900")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
  });

  it("logs a planned meal and can take it back", async () => {
    draw();
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Log Lemon salmon"));
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith(
        "POST",
        "/api/meal-plan/items/9/confirm",
      ),
    );
    const undo = await screen.findByLabelText("Undo logging Lemon salmon");
    fireEvent.click(undo);
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith(
        "DELETE",
        "/api/meal-plan/items/9/confirm",
      ),
    );
    await screen.findByLabelText("Log Lemon salmon");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so when logging fails, and offers it again", async () => {
    write.mockRejectedValue(new ApiError("500: no", undefined, 500));
    draw();
    fireEvent.click(await screen.findByLabelText("Log Lemon salmon"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't log Lemon salmon. Try again.",
      ),
    );
    expect(screen.getByLabelText("Log Lemon salmon")).toBeTruthy();
  });

  it("has no Log it on another day, or on a card that only shows", () => {
    draw({ date: "2026-12-21" });
    expect(screen.queryByLabelText("Log Lemon salmon")).toBeNull();
    draw({ canAct: false });
    expect(screen.queryByLabelText("Log Lemon salmon")).toBeNull();
  });

  it("without a reply's numbers, offers another try when the day fails", async () => {
    server.down = true;
    draw({ snapshot: undefined });
    expect(await screen.findByText("Your day didn't load.")).toBeTruthy();
    server.down = false;
    fireEvent.click(screen.getByText("Try again"));
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
  });

  it("says when nothing is logged or planned", () => {
    draw({ snapshot: { ...snapshot, planned: [] } });
    expect(screen.getByText("Nothing logged yet.")).toBeTruthy();
  });
});
