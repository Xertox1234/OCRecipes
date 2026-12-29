// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import DayLog from "../DayLog";
import { ApiError } from "@/lib/api-error";
import { AccessibilityInfo } from "react-native";
import type { DayLogBlock } from "@shared/schemas/coach-blocks";

const device = vi.hoisted(() => ({ fontScale: 1, scheme: "light" }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 390,
    height: 844,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));
vi.mock("@/hooks/useTheme", async () => {
  const { Colors } = await import("@/constants/theme");
  return {
    useTheme: () => ({
      theme: device.scheme === "dark" ? Colors.dark : Colors.light,
      isDark: device.scheme === "dark",
    }),
  };
});
const { api, impact, toast } = vi.hoisted(() => ({
  api: vi.fn(),
  impact: vi.fn(),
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
    impact,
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
const isOff = (label: string) =>
  screen.getByLabelText(label).getAttribute("aria-disabled") === "true";
const write = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  device.fontScale = 1;
  device.scheme = "light";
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
  it("puts a meal's button and the macros under each other at large text", () => {
    const directions = () => [
      screen.getByLabelText(/^Dinner, planned/).parentElement?.style
        .flexDirection,
      screen.getByTestId("day-log-macros").style.flexDirection,
    ];
    const { unmount } = draw();
    expect(directions()).toEqual(["row", "row"]);
    unmount();
    // Side by side, the name was one letter wide (sim check 2026-12-22).
    device.fontScale = 1.4;
    draw();
    expect(directions()).toEqual(["column", "column"]);
  });

  it.each(["light", "dark"] as const)(
    "keeps the macro tiles apart from the card in %s mode",
    (scheme) => {
      device.scheme = scheme;
      draw();
      const tile = screen.getByLabelText(/^Protein, /).style;
      expect(tile.borderWidth).toBe("1px");
      // The card's own line, which shows on the page in both.
      expect(tile.borderColor).toBe(
        screen.getByTestId("day-log").style.borderColor,
      );
      expect(tile.borderColor).not.toBe("");
    },
  );

  it("shows the reply's numbers, marked, until the day has loaded", async () => {
    draw();
    expect(screen.getByText("900")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  it("shows the reply's numbers, and can't log, until a failed read works", async () => {
    server.down = true;
    draw();
    const again = await screen.findByText("Try again");
    expect(screen.getByText("900")).toBeTruthy();
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    expect(isOff("Log Lemon salmon")).toBe(true);
    server.down = false;
    fireEvent.click(again);
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    expect(isOff("Log Lemon salmon")).toBe(false);
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("keeps the numbers it had when the refresh after a log fails", async () => {
    write.mockImplementation(async () => {
      server.down = true;
      return { json: async () => ({}) };
    });
    draw();
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Log Lemon salmon"));
    await screen.findByText("This may be out of date.");
    // Not the reply's older 900, and no second go at a meal already logged.
    expect(screen.getByText("1,155")).toBeTruthy();
    expect(isOff("Log Lemon salmon")).toBe(true);
  });

  it("can't be tapped again until the day shows the change", async () => {
    draw();
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    let finish = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    const answer = api.getMockImplementation()!;
    api.mockImplementation(async (method: string, url: string) => {
      if (method === "GET") await held;
      return answer(method, url);
    });
    fireEvent.click(screen.getByLabelText("Log Lemon salmon"));
    await waitFor(() =>
      expect(
        api.mock.calls.filter(([, url]) => url.startsWith("/api/daily-log")),
      ).toHaveLength(2),
    );
    expect(isOff("Log Lemon salmon")).toBe(true);
    finish();
    await screen.findByLabelText("Undo logging Lemon salmon");
    await waitFor(() => expect(isOff("Undo logging Lemon salmon")).toBe(false));
  });

  it("logs a planned meal and can take it back", async () => {
    const onLog = vi.fn();
    draw({ onLog });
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
    expect(onLog).toHaveBeenCalledTimes(1);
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
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Log Lemon salmon"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't log Lemon salmon. Try again.",
      ),
    );
    expect(screen.getByLabelText("Log Lemon salmon")).toBeTruthy();
  });

  it("says so even when the card has scrolled away", async () => {
    let fail = () => {};
    write.mockReturnValue(
      new Promise((_, reject) => {
        fail = () => reject(new ApiError("500: no", undefined, 500));
      }),
    );
    const { unmount } = draw();
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Log Lemon salmon"));
    await waitFor(() => expect(write).toHaveBeenCalled());
    unmount();
    fail();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't log Lemon salmon. Try again.",
      ),
    );
  });

  it("buzzes once for a press on Log it", async () => {
    draw();
    await waitFor(() => expect(isOff("Log Lemon salmon")).toBe(false));
    fireEvent.click(screen.getByLabelText("Log Lemon salmon"));
    expect(impact).toHaveBeenCalledExactlyOnceWith("medium");
  });

  it("has no Log it on another day, or on a card that only shows", () => {
    draw({ date: "2026-12-21" });
    expect(screen.queryByLabelText("Log Lemon salmon")).toBeNull();
    draw({ canAct: false });
    expect(screen.queryByLabelText("Log Lemon salmon")).toBeNull();
  });

  it("without a reply's numbers, offers another try when the day fails", async () => {
    server.down = true;
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    draw({ snapshot: undefined });
    expect(await screen.findByText("Your day didn't load.")).toBeTruthy();
    expect(say).toHaveBeenCalledWith("Your day didn't load.");
    server.down = false;
    fireEvent.click(screen.getByText("Try again"));
    await waitFor(() => expect(screen.getByText("1,155")).toBeTruthy());
  });

  it("says when nothing is logged or planned", () => {
    draw({ snapshot: { ...snapshot, planned: [] } });
    expect(screen.getByText("Nothing logged yet.")).toBeTruthy();
  });
});
