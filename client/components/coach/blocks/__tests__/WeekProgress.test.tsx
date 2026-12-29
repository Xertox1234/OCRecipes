// @vitest-environment jsdom
import React from "react";
import type { ViewInstance } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import { onlineManager } from "@tanstack/react-query";
import WeekProgress from "../WeekProgress";
import { CardPressContext } from "../../card-press-context";
import { clearCardMemory } from "@/components/kit/card-memory";
import { ApiError } from "@/lib/api-error";
import type { WeekProgressBlock } from "@shared/schemas/coach-blocks";

const { api, clock } = vi.hoisted(() => ({
  api: vi.fn(),
  clock: { today: "2026-11-20" },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));
vi.mock("@/hooks/useLocalToday", () => ({ useLocalToday: () => clock.today }));

const block: WeekProgressBlock = {
  type: "week_progress",
  endDate: "2026-11-20",
  snapshot: {
    calories: [1800, 2100, 0, 1950, 2400, 1700, 1420],
    calorieGoal: 2000,
  },
};
const LIVE = [2000, 2000, 0, 2000, 2000, 1250, 300];
const FORTNIGHT = {
  endDate: "2026-11-20",
  calories: [...Array<number>(7).fill(1000), ...LIVE],
  // None on the day with nothing logged.
  protein: [...Array<number>(9).fill(90), 0, 90, 90, 90, 90],
};

/** What the server answers; `down` for one that can't. */
let server: { down: boolean; two: unknown };
beforeEach(() => {
  vi.clearAllMocks();
  clearCardMemory();
  clock.today = "2026-11-20";
  server = { down: false, two: FORTNIGHT };
  api.mockImplementation(async (_method: string, url: string) => {
    if (server.down) throw new ApiError("500: down", undefined, 500);
    const body = url.includes("days=14")
      ? server.two
      : { endDate: "2026-11-20", calories: LIVE };
    return { json: async () => body };
  });
});

const goals = {
  dailyCalorieGoal: 2200,
  dailyProteinGoal: 130,
  dailyCarbsGoal: 230,
  dailyFatGoal: 70,
};
function draw(
  props: Partial<React.ComponentProps<typeof WeekProgress>> = {},
  readGoals = async () => goals,
) {
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryDefaults(["/api/goals"], { queryFn: readGoals });
  return render(<WeekProgress block={block} newest {...props} />, { wrapper });
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
/** The row, once the live week is there: today and the empty day left out. */
const loaded = () =>
  screen.findByRole("button", {
    name: "1,850 calories a day. Average of 5 days",
  });
const REPLY = "As of the Coach's reply";
const twoWeeksAsked = () =>
  api.mock.calls.filter(([, url]) => String(url).includes("days=14")).length;

describe("WeekProgress", () => {
  it("is one row with the average and seven small bars, on the reply's numbers until the week loads", async () => {
    draw();
    expect(screen.getByText("1,990 cal a day")).toBeTruthy();
    expect(screen.getByText("Average of 5 days")).toBeTruthy();
    expect(screen.getAllByTestId("small-bar")).toHaveLength(7);
    // The reply is today's: it needs no words about its age.
    expect(screen.queryByText(REPLY)).toBeNull();
    expect(await loaded()).toBeTruthy();
  });

  it("opens to a bar a day, read as one", async () => {
    draw();
    fireEvent.click(await loaded());
    press("This week");
    expect(
      screen.getByLabelText(
        /^Calories\. Saturday, 2,000 calories\. Sunday, 2,000 calories\. Monday, nothing logged\..* Today, 300 calories\. Goal 2,200 calories$/,
      ),
    ).toBeTruthy();
    expect(screen.getByText("Averages leave out today.")).toBeTruthy();
    expect(twoWeeksAsked()).toBe(0);
  });

  it("reads two weeks only when they are opened, and says each average", async () => {
    draw();
    fireEvent.click(await loaded());
    press("Two weeks");
    expect(screen.getByLabelText("Loading Two weeks")).toBeTruthy();
    expect(
      await screen.findByText("Average of 12 days: 1,354 cal"),
    ).toBeTruthy();
    expect(screen.getByText("Average of 12 days: 90 g")).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^Protein\. November 7 to Today\..*Goal 130 grams$/,
      ),
    ).toBeTruthy();
    expect(twoWeeksAsked()).toBe(1);
  });

  it("offers another try when two weeks don't load", async () => {
    draw();
    fireEvent.click(await loaded());
    server.down = true;
    press("Two weeks");
    const again = await screen.findByRole("button", {
      name: "This didn't load. Try again",
    });
    server.down = false;
    fireEvent.click(again);
    expect(await screen.findByText("Average of 12 days: 90 g")).toBeTruthy();
  });

  it("counts a day with food and no protein as 0 grams", async () => {
    server.two = { ...FORTNIGHT, protein: [0, ...FORTNIGHT.protein.slice(1)] };
    draw();
    fireEvent.click(await loaded());
    press("Two weeks");
    // Twelve days with food before today, one of them with 0 g.
    expect(await screen.findByText("Average of 12 days: 83 g")).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^Protein\..* 13 of 14 days logged\. Lowest 0 grams/,
      ),
    ).toBeTruthy();
  });

  it("says two weeks didn't load when an older server answers with one", async () => {
    server.two = { endDate: "2026-11-20", calories: LIVE };
    draw();
    fireEvent.click(await loaded());
    press("Two weeks");
    expect(await screen.findByText(/This didn't load/)).toBeTruthy();
  });

  it("reads two weeks when it comes back open at them", async () => {
    const first = draw({ cardKey: "4-0" });
    fireEvent.click(await loaded());
    press("Two weeks");
    await screen.findByText("Average of 12 days: 90 g");
    first.unmount();
    draw({ cardKey: "4-0" });
    expect(await screen.findByText("Average of 12 days: 90 g")).toBeTruthy();
    expect(twoWeeksAsked()).toBe(2);
  });

  it("keeps the reply's week, and says so, when the read fails", async () => {
    server.down = true;
    draw({ saidOn: "2026-11-20" });
    expect(await screen.findByText(REPLY)).toBeTruthy();
    expect(screen.getByText("1,990 cal a day")).toBeTruthy();
  });

  it("keeps the reply's week, and says so, when the goals can't be read", async () => {
    draw({ saidOn: "2026-11-20" }, async () => {
      throw new ApiError("500: down", undefined, 500);
    });
    expect(await screen.findByText(REPLY)).toBeTruthy();
    expect(screen.getByText("1,990 cal a day")).toBeTruthy();
  });

  describe("offline", () => {
    beforeEach(() => onlineManager.setOnline(false));
    afterEach(() => onlineManager.setOnline(true));

    it("says the numbers are the reply's, also on its own day", async () => {
      draw({ saidOn: "2026-11-20" });
      expect(await screen.findByText(REPLY)).toBeTruthy();
      expect(screen.getByText("1,990 cal a day")).toBeTruthy();
    });

    it("says two weeks didn't load, not that they are loading", async () => {
      draw();
      press(/^1,990 calories a day/);
      press("Two weeks");
      expect(await screen.findByText(/This didn't load/)).toBeTruthy();
      expect(screen.queryByLabelText("Loading Two weeks")).toBeNull();
    });
  });

  it("says whose numbers they are once the reply's day has passed", async () => {
    clock.today = "2026-11-21";
    draw({ saidOn: "2026-11-20" });
    expect(screen.getByText(REPLY)).toBeTruthy();
    // The week is over, so its last day counts.
    expect(
      await screen.findByRole("button", {
        name: "1,592 calories a day. Average of 6 days to Fri, Nov 20",
      }),
    ).toBeTruthy();
    expect(screen.queryByText(REPLY)).toBeNull();
  });

  it("stops calling it this week when the day turns, and is open at its headings on an older reply", async () => {
    const view = draw({ newest: false });
    await loaded();
    press("This week");
    clock.today = "2026-11-21";
    act(() => view.rerender(<WeekProgress block={block} newest={false} />));
    expect(button("7 days to Fri, Nov 20")).toBeTruthy();
    expect(screen.queryByText("Averages leave out today.")).toBeNull();
  });

  it("gives the chat its row, and tells it when it changes size", async () => {
    const pressed = vi.fn();
    const rowRef = React.createRef<ViewInstance>();
    const { queryClient, wrapper } = createQueryWrapper();
    queryClient.setQueryDefaults(["/api/goals"], {
      queryFn: async () => goals,
    });
    render(
      <CardPressContext.Provider value={pressed}>
        <WeekProgress block={block} newest rowRef={rowRef} />
      </CardPressContext.Provider>,
      { wrapper },
    );
    const row = await loaded();
    expect(rowRef.current).toBe(row);
    fireEvent.click(row);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});
