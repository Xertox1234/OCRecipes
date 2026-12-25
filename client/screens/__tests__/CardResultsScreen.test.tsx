// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { PictureStep } from "@shared/lib/card-pictures";
import { renderComponent } from "../../../test/utils/render-component";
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
  now: "2027-02-10T22:30:00Z",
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
vi.mock("@/hooks/useBottomBudget", () => ({ useBottomBudget: () => 0 }));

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
    expect(document.body.textContent).toMatch(/985/);
    expect(new Date().getFullYear()).toBe(2027);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/queryFn/);
    unmount();
    expect(new Date().getFullYear()).not.toBe(2027);
  });

  it("asks for the next once it has settled, until there is none", async () => {
    answer(step("one"));
    answer(step("two"));
    answer({ done: true });
    renderComponent(<CardResultsScreen />);
    await wait(0);
    expect(screen.getByText("asked one")).toBeTruthy();
    await wait(1200);
    expect(fetched.mock.calls[1][0]).toMatch(/\/step\?height=\d+&view=\d+$/);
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
