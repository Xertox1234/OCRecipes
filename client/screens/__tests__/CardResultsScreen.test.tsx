// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { PictureStep } from "@shared/lib/card-pictures";
import { renderComponent } from "../../../test/utils/render-component";
import { reactProps } from "../../../test/utils/react-props";
import CardResultsScreen from "../CardResultsScreen";

vi.mock("@/hooks/useHeaderContentInset", () => ({
  useHeaderContentInset: () => 0,
}));

const WEEK: CoachBlock = {
  type: "week_progress",
  endDate: "2027-02-10",
  snapshot: {
    calories: [1480, 1765, 1620, 0, 1330, 1590, 985],
    calorieGoal: 2100,
  },
};
const step = (id: string, extra = {}): PictureStep => ({
  done: false,
  now: "2027-02-10T15:30:00",
  y: 0,
  picture: {
    id,
    message: `asked ${id}`,
    text: `said ${id}`,
    blocks: [],
    note: null,
    ...extra,
  },
});

const fetched = vi.fn<(url: string) => Promise<unknown>>();
const answer = (s: PictureStep) =>
  fetched.mockResolvedValueOnce({ json: async () => s });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const goBack = vi.hoisted(() => vi.fn());
vi.mock("@react-navigation/native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-navigation/native")>()),
  useNavigation: () => ({ goBack }),
}));
const queue = vi.hoisted(() => ({ waiting: [] as unknown[] }));
vi.mock("@/lib/offline-queue", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/offline-queue")>()),
  loadQueue: () => queue.waiting,
}));
vi.mock("@/hooks/useBottomBudget", () => ({ useBottomBudget: () => 0 }));

const realDate = globalThis.Date;

describe("CardResultsScreen", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fetched.mockReset();
    vi.stubGlobal("fetch", fetched);
    // The ScrollView stand-in is a plain element, which jsdom gives none.
    Element.prototype.scrollTo = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("draws the saved numbers on the eval's day and loads nothing", async () => {
    const logged = vi.spyOn(console, "error");
    answer(step("week", { blocks: [WEEK], note: "a note" }));
    const { unmount } = renderComponent(<CardResultsScreen />);
    await wait(0);
    expect(screen.getByText("asked week")).toBeTruthy();
    expect(screen.getByText("a note")).toBeTruthy();
    expect(document.body.textContent).toMatch(/1,557 cal a day/);
    expect(new Date().toDateString()).toBe("Wed Feb 10 2027");
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/queryFn/);
    unmount();
    expect(globalThis.Date).toBe(realDate);
  });

  it("does not move the clock while food logs wait to be sent", async () => {
    // They would look weeks old, and be dropped.
    queue.waiting = [{}];
    renderComponent(<CardResultsScreen />);
    await wait(0);
    queue.waiting = [];
    expect(screen.getByText(/waiting to be sent/)).toBeTruthy();
    expect(fetched).not.toHaveBeenCalled();
    expect(globalThis.Date).toBe(realDate);
    answer(step("one"));
    await act(async () => screen.getByText("Try again").click());
    expect(screen.getByText("asked one")).toBeTruthy();
  });

  it("does not move the clock for an answer that is not the script's", async () => {
    fetched.mockResolvedValueOnce({ json: async () => ({ ok: true }) });
    renderComponent(<CardResultsScreen />);
    await wait(0);
    expect(globalThis.Date).toBe(realDate);
    expect(screen.getByText(/No picture script/)).toBeTruthy();
  });

  it.each([
    ["a time but no picture", { ...step("one"), picture: undefined }],
    ["a picture but a time it can't read", { ...step("one"), now: "soon" }],
  ])("does not move the clock for %s", async (_, body) => {
    fetched.mockResolvedValueOnce({ json: async () => body });
    renderComponent(<CardResultsScreen />);
    await wait(0);
    expect(globalThis.Date).toBe(realDate);
  });

  it("lets no tap change a card, and marks what was read meanwhile as old", async () => {
    answer(step("week", { blocks: [WEEK] }));
    const client = new QueryClient();
    client.setQueryData(["/api/x"], 1);
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <CardResultsScreen />
      </QueryClientProvider>,
    );
    await wait(0);
    const turn = screen.getByTestId("card-results-turn");
    expect(reactProps(turn).pointerEvents).toBe("none");
    expect(client.getQueryState(["/api/x"])?.isInvalidated).toBe(false);
    unmount();
    expect(client.getQueryState(["/api/x"])?.isInvalidated).toBe(true);
  });

  it("asks for the next once it has settled, until there is none", async () => {
    answer(step("one"));
    answer(step("two"));
    answer({ done: true });
    renderComponent(<CardResultsScreen />);
    await wait(0);
    expect(screen.getByText("asked one")).toBeTruthy();
    await wait(1200);
    expect(fetched.mock.calls[1][0]).toMatch(
      /\/step\?height=\d+&view=\d+&look=light$/,
    );
    expect(screen.getByText("asked two")).toBeTruthy();
    expect(screen.queryByText("asked one")).toBeNull();
    await wait(1200);
    expect(screen.getByText("All pictures are taken.")).toBeTruthy();
    await wait(5000);
    expect(fetched).toHaveBeenCalledTimes(3);
    // It covers the tab bar and has no Back button.
    screen.getByText("Close").click();
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it("says how to start the script when it is not there", async () => {
    fetched.mockRejectedValueOnce(new Error("refused"));
    renderComponent(<CardResultsScreen />);
    await wait(0);
    expect(screen.getByText(/npm run eval:cards:pictures/)).toBeTruthy();
    answer(step("one"));
    await act(async () => screen.getByText("Try again").click());
    expect(screen.getByText("asked one")).toBeTruthy();
  });
});
