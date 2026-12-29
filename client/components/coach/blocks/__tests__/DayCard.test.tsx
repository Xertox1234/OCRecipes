// @vitest-environment jsdom
import React from "react";
import type { ViewInstance } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import DayCard from "../DayCard";
import { CardPressContext } from "../../card-press-context";
import { clearCardMemory } from "@/components/kit/card-memory";
import { ApiError } from "@/lib/api-error";
import type { DayLogBlock } from "@shared/schemas/coach-blocks";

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
  clearCardMemory();
  server = { calories: 830, eaten: false, down: false };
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
  dailyCalorieGoal: 2000,
  dailyProteinGoal: 130,
  dailyCarbsGoal: 230,
  dailyFatGoal: 70,
};

function draw(props: Partial<React.ComponentProps<typeof DayCard>> = {}) {
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryDefaults(goalsKey, { queryFn: async () => goalsData });
  const view = render(
    <DayCard date="2026-12-22" snapshot={snapshot} canAct {...props} />,
    { wrapper },
  );
  return { ...view, queryClient };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
/** The row, once the live day is there. */
const LIVE = /^Today so far\. 1,170 calories left, 830 of 2,000 calories$/;
const loaded = () => screen.findByRole("button", { name: LIVE });
const openPart = async (part: RegExp) => {
  const row = await loaded();
  if (row.getAttribute("aria-expanded") !== "true") fireEvent.click(row);
  press(part);
};
const headings = () =>
  screen
    .getAllByRole("button")
    .slice(1)
    .map((b) => b.getAttribute("aria-label"));

describe("DayCard", () => {
  it("is one row with what is left and a ring, which opens to three parts", async () => {
    const { container } = draw();
    fireEvent.click(await loaded());
    expect(screen.getByText("left")).toBeTruthy();
    expect(screen.getByText("830 of 2,000 cal")).toBeTruthy();
    expect(container.querySelector("circle, svg")).toBeTruthy();
    expect(headings()).toEqual([
      "Eaten, 0",
      "Planned, 1",
      "Protein, carbs and fat",
    ]);
  });

  it("says how far over, as plainly as under", async () => {
    server.calories = 2120;
    draw();
    expect(
      await screen.findByRole("button", {
        name: "Today so far. 120 calories over, 2,120 of 2,000 calories",
      }),
    ).toBeTruthy();
    expect(screen.getByText("over")).toBeTruthy();
  });

  it("has the amount alone without a goal", () => {
    draw({
      snapshot: { ...snapshot, goals: { ...snapshot.goals, calories: 0 } },
    });
    expect(button("Today so far. 900 calories")).toBeTruthy();
    expect(screen.getByText("cal")).toBeTruthy();
  });

  it("has each macro against its goal", async () => {
    draw();
    await openPart(/^Protein, carbs/);
    expect(screen.getByLabelText("Protein, 60 of 130 grams")).toBeTruthy();
  });

  it("keeps a logged meal where it was, with Undo, and undoes it", async () => {
    const onLog = vi.fn();
    draw({ onLog });
    await openPart(/^Planned, 1$/);
    press("Log Lemon salmon");
    const undo = await screen.findByRole("button", {
      name: "Undo logging Lemon salmon",
    });
    expect(write).toHaveBeenCalledWith(
      "POST",
      "/api/meal-plan/items/9/confirm",
    );
    expect(headings()).toContain("Eaten, 1");
    expect(headings()).toContain("Planned, All eaten");
    await waitFor(() =>
      expect(undo.getAttribute("aria-disabled")).not.toBe("true"),
    );
    fireEvent.click(undo);
    await screen.findByRole("button", { name: "Log Lemon salmon" });
    expect(headings()).toContain("Planned, 1");
    expect(onLog).toHaveBeenCalledTimes(1);
  });

  it("has a meal logged before in Eaten only", async () => {
    server.eaten = true;
    draw();
    await openPart(/^Eaten, 1$/);
    expect(button("Undo logging Lemon salmon")).toBeTruthy();
    expect(headings()).not.toContain("Planned, 1");
    expect(screen.queryByText("Planned")).toBeNull();
  });

  it("says so when logging fails, and offers it again", async () => {
    write.mockRejectedValue(new ApiError("500: no", undefined, 500));
    draw();
    await openPart(/^Planned, 1$/);
    press("Log Lemon salmon");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't log Lemon salmon. Try again.",
      ),
    );
    expect(button("Log Lemon salmon")).toBeTruthy();
  });

  it("only shows the meals on another day, and on an older reply", () => {
    const first = draw({ date: "2026-12-21" });
    fireEvent.click(button(/^Yesterday\. 900 of 2,000 calories$/));
    press(/^Planned, 1$/);
    expect(screen.getByLabelText(/^Dinner, planned/)).toBeTruthy();
    expect(screen.queryByText("Log it")).toBeNull();
    first.unmount();
    clearCardMemory();
    // Opened from its line, so its headings are there at once.
    draw({ canAct: false });
    press(/^Planned, 1$/);
    expect(screen.getByLabelText(/^Dinner, planned/)).toBeTruthy();
    expect(screen.queryByText("Log it")).toBeNull();
  });

  it("says whose numbers they are once the reply's day has passed", async () => {
    draw({ saidOn: "2026-12-21" });
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    await loaded();
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  it("keeps the reply's numbers, and can't log, until a failed read works", async () => {
    server.down = true;
    draw({ saidOn: "2026-12-22" });
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
    const again = await screen.findByText("Try again");
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    press(/^Today so far\. 1,100 calories left/);
    press(/^Planned, 1$/);
    expect(isOff("Log Lemon salmon")).toBe(true);
    server.down = false;
    fireEvent.click(again);
    await loaded();
    expect(isOff("Log Lemon salmon")).toBe(false);
  });

  it("says its numbers may be out of date when a later read fails, and can't log", async () => {
    const { queryClient } = draw();
    await openPart(/^Planned, 1$/);
    server.down = true;
    void queryClient.invalidateQueries();
    expect(await screen.findByText("This may be out of date.")).toBeTruthy();
    expect(isOff("Log Lemon salmon")).toBe(true);
  });

  it("without a reply's numbers, offers another try when the day fails", async () => {
    server.down = true;
    draw({ snapshot: undefined });
    expect(await screen.findByText("Your day didn't load.")).toBeTruthy();
    server.down = false;
    fireEvent.click(screen.getByText("Try again"));
    expect(await loaded()).toBeTruthy();
  });

  it("says when nothing is logged", async () => {
    draw();
    await openPart(/^Eaten, 0$/);
    expect(screen.getByText("Nothing logged yet.")).toBeTruthy();
  });

  it("is as it was left when the chat draws it again", async () => {
    const first = draw({ cardKey: "4-0" });
    await openPart(/^Planned, 1$/);
    first.unmount();
    draw({ cardKey: "4-0" });
    await loaded();
    expect(button("Log Lemon salmon")).toBeTruthy();
  });

  it("gives the chat its row", async () => {
    const rowRef = React.createRef<ViewInstance>();
    draw({ rowRef });
    const row = await loaded();
    expect(rowRef.current).toBe(row);
  });

  it("tells the chat when it changes size", async () => {
    const pressed = vi.fn();
    const { wrapper } = createQueryWrapper();
    render(
      <CardPressContext.Provider value={pressed}>
        <DayCard date="2026-12-22" snapshot={snapshot} canAct />
      </CardPressContext.Provider>,
      { wrapper },
    );
    press(/^Today so far/);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});
