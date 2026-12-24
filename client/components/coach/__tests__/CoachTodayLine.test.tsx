// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AccessibilityInfo, Pressable, type ViewInstance } from "react-native";
import { useCoachHomeSheets } from "@/hooks/useCoachHomeSheets";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import CoachTodayLine from "../CoachTodayLine";

/** With the open state its screen holds, which also hands the focus back. */
const openChanges = vi.fn();
function Line({ hidden = false }: { hidden?: boolean }) {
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
      <CoachTodayLine
        hidden={hidden}
        open={sheets.dayOpen}
        date={sheets.logDay}
        onOpen={sheets.openDay}
        onClosed={sheets.onDayClosed}
      />
    </>
  );
}

const { api, keyboard, sheet } = vi.hoisted(() => ({
  api: vi.fn(),
  keyboard: { visible: false },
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
vi.mock("@/hooks/useKeyboardVisible", () => ({
  useKeyboardVisible: () => keyboard.visible,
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
  keyboard.visible = false;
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

function draw(hidden = false) {
  const { queryClient, wrapper } = createQueryWrapper();
  queryClient.setQueryDefaults(goalsKey, {
    queryFn: async () => ({
      dailyCalorieGoal: 2100,
      dailyProteinGoal: 130,
      dailyCarbsGoal: 230,
      dailyFatGoal: 70,
    }),
  });
  return render(<Line hidden={hidden} />, { wrapper });
}
const LINE = "Today, 1,155 of 2,100 calories";
const settle = () => act(async () => void (await Promise.resolve()));

describe("CoachTodayLine", () => {
  it("shows today's calories against the goal", async () => {
    draw();
    const line = await screen.findByRole("button", { name: LINE });
    expect(line.textContent).toContain("Today");
    expect(line.textContent).toContain("1,155 / 2,100 cal");
  });

  it("reads only the totals and the goals, never the Coach", async () => {
    draw();
    await screen.findByRole("button", { name: LINE });
    expect(api.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["GET", "/api/daily-summary?date=2026-12-22"],
    ]);
  });

  it("opens the day from the menu also while the line is hidden", async () => {
    draw(true);
    await settle();
    expect(screen.queryByRole("button", { name: LINE })).toBeNull();
    expect(sheet.present).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("From the menu"));
    expect(sheet.present).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("full-day")).toBeTruthy();
  });

  it("shows nothing until the numbers load", async () => {
    summary = () => new Promise(() => {});
    draw();
    await settle();
    expect(api).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Today/ })).toBeNull();
  });

  it("says so when the numbers can't load, and still opens the day", async () => {
    summary = () => Promise.reject(new Error("500"));
    draw();
    const line = await screen.findByRole("button", {
      name: "Today, couldn't load",
    });
    expect(line.textContent).toContain("Couldn't load");
    fireEvent.click(line);
    expect(sheet.present).toHaveBeenCalledTimes(1);
  });

  it("is away while the day log is on screen or the keyboard is up", async () => {
    const { rerender } = draw();
    await screen.findByRole("button", { name: LINE });
    rerender(<Line hidden />);
    expect(screen.queryByRole("button", { name: LINE })).toBeNull();
    rerender(<Line hidden={false} />);
    expect(screen.getByRole("button", { name: LINE })).toBeTruthy();
    keyboard.visible = true;
    rerender(<Line hidden={false} />);
    expect(screen.queryByRole("button", { name: LINE })).toBeNull();
  });

  it("opens the whole day, where today's meals can be logged", async () => {
    draw();
    fireEvent.click(await screen.findByRole("button", { name: LINE }));
    expect(sheet.present).toHaveBeenCalledTimes(1);
    expect(JSON.parse(screen.getByTestId("full-day").textContent!)).toEqual({
      date: "2026-12-22",
      canAct: true,
    });
  });

  // TalkBack: the screen hides the chat behind the sheet with this.
  it("tells the screen when the day is open, and when it has gone", async () => {
    draw();
    fireEvent.click(await screen.findByRole("button", { name: LINE }));
    expect(openChanges.mock.calls).toEqual([[false], [true]]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(openChanges).toHaveBeenCalledTimes(2);
    act(() => sheet.onDismiss?.());
    expect(openChanges.mock.calls).toEqual([[false], [true], [false]]);
  });

  it("opens a day of the past under its own name, then today's again", async () => {
    draw();
    await screen.findByRole("button", { name: LINE });
    fireEvent.click(screen.getByLabelText("From the calendar"));
    expect(screen.getByText("Tuesday, December 15")).toBeTruthy();
    expect(screen.getByTestId("full-day").textContent).toContain("2026-12-15");
    act(() => sheet.onDismiss?.());
    fireEvent.click(screen.getByLabelText("From the menu"));
    expect(screen.getByTestId("full-day").textContent).toContain("2026-12-22");
  });

  it.each([
    ["the line", LINE],
    ["the menu", "From the menu"],
  ])("closes on Done and gives a screen reader %s back", async (_, name) => {
    const event = vi.fn();
    (
      AccessibilityInfo as { sendAccessibilityEvent?: unknown }
    ).sendAccessibilityEvent = event;
    draw();
    await screen.findByRole("button", { name: LINE });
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
