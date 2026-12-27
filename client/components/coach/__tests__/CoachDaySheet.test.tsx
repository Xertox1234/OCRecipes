// @vitest-environment jsdom
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { AccessibilityInfo, Pressable, type ViewInstance } from "react-native";
import { Colors } from "@/constants/theme";
import { useCoachHomeSheets } from "@/hooks/useCoachHomeSheets";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import CaloriesLeft from "../CaloriesLeft";
import CoachDaySheet from "../CoachDaySheet";

/** With the open state its screen holds, which also hands the focus back. */
const openChanges = vi.fn();
function Top({ disabled }: { disabled: boolean }) {
  const sheets = useCoachHomeSheets();
  const menu = React.useRef<ViewInstance>(null);
  React.useEffect(() => openChanges(sheets.dayOpen), [sheets.dayOpen]);
  return (
    <>
      <Pressable
        ref={menu}
        onPress={() => sheets.openDay(menu)}
        accessibilityLabel="From the menu"
      />
      <Pressable
        onPress={() => sheets.openDay(menu, "2026-12-15")}
        accessibilityLabel="From the calendar"
      />
      <CaloriesLeft onOpen={sheets.openDay} disabled={disabled} />
      <CoachDaySheet
        open={sheets.dayOpen}
        date={sheets.logDay}
        onClosed={sheets.onDayClosed}
      />
    </>
  );
}

const { api, sheet } = vi.hoisted(() => ({
  api: vi.fn(),
  sheet: {
    present: vi.fn(),
    dismiss: vi.fn(),
    onDismiss: undefined as undefined | (() => void),
  },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
}));
vi.mock("@react-navigation/native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@react-navigation/native")>()),
  useNavigation: () => ({
    addListener: () => () => {},
    getParent: () => undefined,
  }),
}));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => "2026-12-22",
}));
vi.mock("@/hooks/useSheetBackHandler", () => ({
  useSheetBackHandler: () => ({
    onSheetChange: vi.fn(),
    onSheetAnimate: vi.fn(),
  }),
}));
vi.mock("@/components/coach/blocks/DayLog", () => ({
  default: (props: Record<string, unknown>) => (
    <div data-testid="full-day">{JSON.stringify(props)}</div>
  ),
}));
vi.mock("@gorhom/bottom-sheet", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<typeof import("@gorhom/bottom-sheet")>()),
    BottomSheetModal: ({
      ref,
      children,
      onDismiss,
    }: {
      ref?: React.Ref<unknown>;
      children?: React.ReactNode;
      onDismiss?: () => void;
    }) => {
      ReactActual.useImperativeHandle(ref, () => sheet);
      sheet.onDismiss = onDismiss;
      return <div>{children}</div>;
    },
  };
});

const goalsKey = ["/api/goals"];
let summary: () => Promise<unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  summary = async () => ({
    totalCalories: 1155,
    totalProtein: 60,
    totalCarbs: 145,
    totalFat: 38,
    itemCount: 3,
  });
  api.mockImplementation(async () => {
    const body = await summary();
    return { json: async () => body };
  });
});

function draw(goal = 2100, disabled = false) {
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryDefaults(goalsKey, {
    queryFn: async () => ({
      dailyCalorieGoal: goal,
      dailyProteinGoal: 130,
      dailyCarbsGoal: 230,
      dailyFatGoal: 70,
    }),
  });
  return { ...render(<Top disabled={disabled} />, { wrapper }), queryClient };
}
const LEFT = "945 calories left today";
const settle = () => act(async () => void (await Promise.resolve()));

describe("calories left", () => {
  const patch = (button: HTMLElement) =>
    button.firstElementChild as HTMLElement;

  it("shows what is left, on the soft patch, and is read once", async () => {
    draw();
    const button = await screen.findByRole("button", { name: LEFT });
    expect(button.textContent).toContain("left");
    expect(patch(button).getAttribute("aria-hidden")).toBe("true");
    const wash = document.createElement("i");
    wash.style.backgroundColor = Colors.light.accentWash;
    expect(patch(button).style.backgroundColor).toBe(
      wash.style.backgroundColor,
    );
  });

  it("looks the same over the goal", async () => {
    draw();
    const under = await screen.findByRole("button", { name: LEFT });
    const look = patch(under).getAttribute("style");
    cleanup();
    draw(1000);
    const over = await screen.findByRole("button", {
      name: "155 calories over today",
    });
    expect(over.textContent).toContain("over");
    expect(patch(over).getAttribute("style")).toBe(look);
  });

  it("follows a meal logged anywhere", async () => {
    const { queryClient } = draw();
    await screen.findByRole("button", { name: LEFT });
    summary = async () => ({
      totalCalories: 1655,
      totalProtein: 60,
      totalCarbs: 145,
      totalFat: 38,
      itemCount: 4,
    });
    await act(() =>
      queryClient.invalidateQueries({ queryKey: ["/api/daily-summary"] }),
    );
    expect(
      await screen.findByRole("button", { name: "445 calories left today" }),
    ).toBeTruthy();
  });

  it("reads only the totals and the goals, never the Coach", async () => {
    draw();
    await screen.findByRole("button", { name: LEFT });
    expect(api.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["GET", "/api/daily-summary?date=2026-12-22"],
    ]);
  });

  it("shows nothing until the numbers load", async () => {
    summary = () => new Promise(() => {});
    draw();
    await settle();
    expect(api).toHaveBeenCalled();
    expect(screen.queryByTestId("coach-calories-left")).toBeNull();
  });

  it("does nothing while it is told to", async () => {
    draw(2100, true);
    const button = await screen.findByRole("button", { name: LEFT });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(sheet.present).not.toHaveBeenCalled();
  });

  it("says so when the numbers can't load, and still opens the day", async () => {
    summary = () => Promise.reject(new Error("500"));
    draw();
    const button = await screen.findByRole("button", { name: "Today" });
    expect(button.textContent).toBe("Today");
    fireEvent.click(button);
    expect(sheet.present).toHaveBeenCalledTimes(1);
  });
});

describe("the day it opens", () => {
  it("opens the whole day, where today's meals can be logged", async () => {
    draw();
    fireEvent.click(await screen.findByRole("button", { name: LEFT }));
    expect(sheet.present).toHaveBeenCalledTimes(1);
    expect(JSON.parse(screen.getByTestId("full-day").textContent!)).toEqual({
      date: "2026-12-22",
      canAct: true,
    });
  });

  // TalkBack: the screen hides the chat behind the sheet with this.
  it("tells the screen when the day is open, and when it has gone", async () => {
    draw();
    fireEvent.click(await screen.findByRole("button", { name: LEFT }));
    expect(openChanges.mock.calls).toEqual([[false], [true]]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(openChanges).toHaveBeenCalledTimes(2);
    act(() => sheet.onDismiss?.());
    expect(openChanges.mock.calls).toEqual([[false], [true], [false]]);
  });

  it("opens a day of the past as a day log, then today's again", async () => {
    draw();
    await screen.findByRole("button", { name: LEFT });
    fireEvent.click(screen.getByLabelText("From the calendar"));
    expect(screen.getByText("Day log")).toBeTruthy();
    expect(screen.getByTestId("full-day").textContent).toContain("2026-12-15");
    act(() => sheet.onDismiss?.());
    fireEvent.click(screen.getByLabelText("From the menu"));
    expect(screen.getByTestId("full-day").textContent).toContain("2026-12-22");
  });

  it.each([
    ["the calories", LEFT],
    ["the menu", "From the menu"],
  ])("closes on Done and gives a screen reader %s back", async (_, name) => {
    const event = vi.fn();
    (
      AccessibilityInfo as { sendAccessibilityEvent?: unknown }
    ).sendAccessibilityEvent = event;
    draw();
    await screen.findByRole("button", { name: LEFT });
    fireEvent.click(screen.getByLabelText(name));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(sheet.dismiss).toHaveBeenCalledTimes(1);
    expect(event).not.toHaveBeenCalled();
    // Only once the sheet has gone: until then it holds the focus.
    act(() => sheet.onDismiss?.());
    expect(event).toHaveBeenCalledExactlyOnceWith(
      screen.getByLabelText(name),
      "focus",
    );
  });
});
