// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import {
  AccessibilityInfo,
  BackHandler,
  type ViewInstance,
} from "react-native";
import type { CoachDay } from "@shared/schemas/coach-days";
import type { CoachMonth } from "@/hooks/useCoachDays";
import type { PastOutcome } from "@/hooks/useCoachPast";
import { renderComponent } from "../../../../test/utils/render-component";
import { Colors } from "@/constants/theme";
import CoachCalendar from "../CoachCalendar";

const { month } = vi.hoisted(() => ({
  month: { value: {} as object, asked: "" },
}));
vi.mock("@/hooks/useCoachDays", () => ({
  useCoachMonth: (asked: string) => {
    month.asked = asked;
    return month.value;
  },
}));

const day = (date: string, over: Partial<CoachDay>): [string, CoachDay] => [
  date,
  { date, chat: false, meals: 0, recipes: 0, planned: 0, lists: 0, ...over },
];
const retry = vi.fn();
const ready: CoachMonth = {
  status: "ready",
  retry,
  days: new Map([
    day("2026-12-15", { chat: true, meals: 2, recipes: 1 }),
    day("2026-12-05", { meals: 3 }),
    day("2026-12-06", { chat: true }),
  ]),
};

const handlers = {
  onGo: vi.fn<(day: string) => Promise<PastOutcome>>(),
  onCancel: vi.fn(),
  onOpenLog: vi.fn(),
  onClose: vi.fn(),
};
const titleRef = React.createRef<ViewInstance>();
const calendar = (startDay: string | null, active = true) => (
  <CoachCalendar
    titleRef={titleRef}
    top={48}
    startDay={startDay}
    today="2026-12-24"
    tz="America/Edmonton"
    active={active}
    {...handlers}
  />
);
const open = (startDay: string | null = null) =>
  renderComponent(calendar(startDay));
const pick = (label: string) => fireEvent.click(screen.getByLabelText(label));
/** The test's ScrollView is a plain element, without this. */
const scrollToEnd = vi.fn();
Object.assign(HTMLElement.prototype, { scrollToEnd });
const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");

beforeEach(() => {
  vi.clearAllMocks();
  month.value = ready;
  handlers.onGo.mockResolvedValue("opened");
});

describe("CoachCalendar", () => {
  it("draws a bigger dot for more food, in the accent, in line", () => {
    open();
    const dot = (label: string) =>
      screen.getByLabelText(label).lastElementChild as HTMLElement;
    const drawn = (label: string) =>
      (dot(label).firstElementChild as HTMLElement | null)?.style;
    expect(drawn("Saturday, December 5, food")?.width).toBe("7px");
    expect(drawn("Sunday, December 6, chat")?.width).toBe("5px");
    expect(drawn("Monday, December 7")).toBeUndefined();
    const ink = document.createElement("i");
    ink.style.backgroundColor = Colors.light.control;
    expect(drawn("Sunday, December 6, chat")?.backgroundColor).toBe(
      ink.style.backgroundColor,
    );
    expect(dot("Monday, December 7").getAttribute("style")).toBe(
      dot("Saturday, December 5, food").getAttribute("style"),
    );
  });

  it("opens on this month, with nothing picked", () => {
    open();
    expect(screen.getByText("December 2026")).toBeTruthy();
    expect(month.asked).toBe("2026-12");
    expect(screen.getByText("Pick a day to see what you did.")).toBeTruthy();
    expect(screen.queryByText("Go")).toBeNull();
    expect(screen.getByLabelText("Today, Thursday, December 24")).toBeTruthy();
  });

  it("opens on the day the chat is at", () => {
    open("2025-11-20");
    expect(month.asked).toBe("2025-11");
    expect(screen.getByText("Thursday, November 20, 2025")).toBeTruthy();
  });

  it("says what was done on a day, and goes there", async () => {
    open();
    pick("Tuesday, December 15, food and chat");
    expect(screen.getByText("2 meals logged · 1 recipe saved")).toBeTruthy();
    expect(say).toHaveBeenLastCalledWith("2 meals logged · 1 recipe saved");
    await act(async () => pick("Go to Tuesday, December 15"));
    expect(handlers.onGo).toHaveBeenCalledWith("2026-12-15");
  });

  it("opens the day log for food without chat", () => {
    open();
    pick("Saturday, December 5, food");
    expect(screen.queryByText("Go")).toBeNull();
    fireEvent.click(screen.getByText("Open day log"));
    expect(handlers.onOpenLog).toHaveBeenCalledWith("2026-12-05");
  });

  it("offers nothing for a day with nothing, or one still to come", () => {
    open();
    pick("Thursday, December 3");
    expect(screen.getByText("Nothing here")).toBeTruthy();
    expect(screen.queryByText("Go")).toBeNull();
    expect(screen.queryByText("Open day log")).toBeNull();
    pick("Friday, December 25");
    expect(screen.queryByText("Friday, December 25")).toBeNull();
  });

  it("names a day with only chat", () => {
    open();
    pick("Sunday, December 6, chat");
    expect(screen.getByText("Chat with your Coach")).toBeTruthy();
  });

  it("goes month by month, never past this one", () => {
    open("2026-12-15");
    pick("No later month");
    expect(month.asked).toBe("2026-12");
    pick("November 2026");
    expect(month.asked).toBe("2026-11");
    expect(say).toHaveBeenLastCalledWith("November 2026");
    // A day of the month before is no longer the one asked about.
    expect(screen.queryByText("Go")).toBeNull();
  });

  it("stays open and says why when the day doesn't open", async () => {
    open("2026-12-15");
    handlers.onGo.mockResolvedValue("failed");
    await act(async () => pick("Go to Tuesday, December 15"));
    const failed = "That day didn't open. Check your connection and try again.";
    expect(screen.getByText(failed)).toBeTruthy();
    expect(say).toHaveBeenLastCalledWith(failed);
    handlers.onGo.mockResolvedValue("nothing");
    await act(async () => pick("Go to Tuesday, December 15"));
    expect(screen.getByText("There's no chat there any more.")).toBeTruthy();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("asks once while a day opens, and picking another takes it back", async () => {
    let opened: (o: PastOutcome) => void = () => {};
    handlers.onGo.mockReturnValue(new Promise((done) => (opened = done)));
    open("2026-12-15");
    pick("Go to Tuesday, December 15");
    expect(say).toHaveBeenLastCalledWith("Opening…");
    pick("Go to Tuesday, December 15");
    expect(handlers.onGo).toHaveBeenCalledTimes(1);
    pick("Sunday, December 6, chat");
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    // The one left says nothing about the one picked since.
    await act(async () => opened("failed"));
    expect(screen.queryByText(/didn't open/)).toBeNull();
    expect(screen.getByLabelText("Go to Sunday, December 6")).toBeTruthy();
  });

  it("takes back a day still opening when it goes away", () => {
    const view = open("2026-12-15");
    expect(handlers.onCancel).not.toHaveBeenCalled();
    view.unmount();
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
  });

  it("says what a day holds once its month is here", () => {
    month.value = { status: "loading", days: null, retry };
    const view = open();
    pick("Tuesday, December 15");
    expect(say).not.toHaveBeenCalled();
    month.value = ready;
    view.rerender(calendar(null));
    expect(say).toHaveBeenCalledExactlyOnceWith(
      "2 meals logged · 1 recipe saved",
    );
    // Read again: not said twice.
    month.value = { ...ready, days: new Map(ready.days) };
    view.rerender(calendar(null));
    expect(say).toHaveBeenCalledTimes(1);
  });

  it("says when the month is loading or failed", () => {
    vi.useFakeTimers();
    month.value = { status: "loading", days: null, retry };
    const view = open("2026-12-15");
    expect(screen.getByText("Loading…")).toBeTruthy();
    view.unmount();
    month.value = { status: "failed", days: null, retry };
    open();
    expect(screen.getByText("Your days didn't load.")).toBeTruthy();
    // Not at once: the move to the title would cut it off.
    expect(say).not.toHaveBeenCalledWith("Your days didn't load.");
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(say).toHaveBeenLastCalledWith("Your days didn't load.");
    vi.useRealTimers();
    fireEvent.click(screen.getByText("Try again"));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("scrolls to what the day holds, below the month in large text", async () => {
    open();
    pick("Sunday, December 6, chat");
    await waitFor(() => expect(scrollToEnd).toHaveBeenCalled());
  });

  it("leaves Android's Back to what is over it", () => {
    const listen = vi.spyOn(BackHandler, "addEventListener");
    listen.mockClear();
    renderComponent(calendar(null, false));
    expect(listen).not.toHaveBeenCalled();
  });

  it("closes with Android's Back and a tap beside it", () => {
    const listen = vi.spyOn(BackHandler, "addEventListener");
    open();
    const back = listen.mock.calls.at(-1)?.[1] as (() => boolean) | undefined;
    expect(back?.()).toBe(true);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("coach-calendar-outside"));
    expect(handlers.onClose).toHaveBeenCalledTimes(2);
  });
});
