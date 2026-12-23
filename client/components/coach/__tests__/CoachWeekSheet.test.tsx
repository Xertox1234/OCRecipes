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

const { api, sheets, toast } = vi.hoisted(() => ({
  api: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
  /** By `stackBehavior`: the week has none, the meal's sheet is pushed. */
  sheets: {} as Record<
    string,
    {
      present: () => void;
      dismiss: () => void;
      shown: boolean;
      /** Where the sheet is: 0 is open, -1 closed, between them on its way. */
      slide: (index: number) => void;
    }
  >,
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null) => url,
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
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
vi.mock("react-native-reanimated", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<object>()),
    useSharedValue: (init: unknown) => {
      const ref = ReactActual.useRef(init);
      return ReactActual.useState(() => ({
        get: () => ref.current,
        set: (next: unknown) => (ref.current = next),
        modify: () => {},
      }))[0];
    },
  };
});
vi.mock("@gorhom/bottom-sheet", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<typeof import("@gorhom/bottom-sheet")>()),
    BottomSheetModal: ({
      ref,
      children,
      onDismiss,
      animatedIndex,
      stackBehavior = "week",
      containerComponent: Container = ReactActual.Fragment,
    }: {
      ref?: React.Ref<unknown>;
      children?: React.ReactNode;
      onDismiss?: () => void;
      animatedIndex?: { set: (index: number) => void };
      stackBehavior?: string;
      containerComponent?: React.ComponentType<React.PropsWithChildren>;
    }) => {
      const [shown, setShown] = ReactActual.useState(false);
      // Through a portal in gorhom: new content is on screen only after the
      // effects of the screen that gave it have run.
      const [content, setContent] = ReactActual.useState<React.ReactNode>();
      ReactActual.useEffect(() => setContent(children), [children]);
      const handle = {
        shown,
        slide: (index: number) => animatedIndex?.set(index),
        present: () => {
          setShown(true);
          animatedIndex?.set(0);
        },
        dismiss: () => {
          setShown(false);
          onDismiss?.();
        },
      };
      sheets[stackBehavior] = handle;
      ReactActual.useImperativeHandle(ref, () => handle);
      return shown ? (
        <Container>
          <div data-testid={`sheet-${stackBehavior}`}>{content}</div>
        </Container>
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
let answer: Promise<void>;
/** What the screen reader was sent to, and whether it could go there. */
const focused: { label: string | null; hidden: boolean }[] = [];
const focus = (node: HTMLElement) =>
  focused.push({
    label: node.getAttribute("aria-label"),
    hidden: node.closest('[aria-hidden="true"]') !== null,
  });
beforeEach(() => {
  vi.clearAllMocks();
  (
    AccessibilityInfo as { sendAccessibilityEvent?: unknown }
  ).sendAccessibilityEvent = focus;
  focused.length = 0;
  refuse = false;
  answer = Promise.resolve();
  meals = [
    meal({}),
    meal({ id: 2, mealType: "lunch", name: "Rice bowl", eaten: true }),
  ];
  api.mockImplementation(
    async (method: string, url: string, body?: { plannedDate: string }) => {
      if (method === "GET")
        return { json: async () => ({ startDate: "2026-12-22", meals }) };
      await answer;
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
  render(
    <CoachWeekSheet onAdd={vi.fn()} startAt={null} open onClosed={vi.fn()} />,
    {
      wrapper: createQueryWrapper().wrapper,
    },
  );
  fireEvent.click(await screen.findByRole("button", { name: CHILI }));
}
const week = () => screen.getByTestId("sheet-week");
/** All of it: gorhom's handle and backdrop too. */
const covered = () => week().closest('[aria-hidden="true"]') !== null;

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
    await screen.findByLabelText("Moved to Friday, Bean chili");
    expect(sheets.push.shown).toBe(false);
    expect(covered()).toBe(false);
    expect(api).toHaveBeenCalledWith("PATCH", "/api/meal-plan/items/1/date", {
      plannedDate: "2026-12-25",
    });
    // The card is on another day now, so the screen reader goes to the line.
    await waitFor(() =>
      expect(focused).toEqual([
        { label: "Moved to Friday, Bean chili", hidden: false },
      ]),
    );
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
    expect(focused.at(-1)).toEqual({
      label: "Moved back to Tuesday, Bean chili",
      hidden: false,
    });
  });

  it("offers a failed undo again", async () => {
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    const undo = await screen.findByText("Undo");
    refuse = true;
    fireEvent.click(undo);
    await screen.findByLabelText("Didn't move back, Bean chili");
    refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByLabelText("Moved back to Tuesday, Bean chili");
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
    await waitFor(() =>
      expect(focused).toEqual([{ label: CHILI, hidden: false }]),
    );
    expect(api.mock.calls.filter(([m]) => m === "PATCH")).toEqual([]);
  });

  it("answers after the small sheet has gone: the line still gets the focus", async () => {
    let finish = () => {};
    answer = new Promise((resolve) => (finish = resolve));
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    expect(sheets.push.shown).toBe(false);
    await act(async () => finish());
    await waitFor(() =>
      expect(focused.at(-1)).toEqual({
        label: "Moved to Friday, Bean chili",
        hidden: false,
      }),
    );
  });

  it("closes the small sheet with the week", async () => {
    await openMeal();
    act(() => sheets.week.dismiss());
    await waitFor(() => expect(sheets.push.shown).toBe(false));
  });

  it("says a failure in a toast once the week has closed", async () => {
    refuse = true;
    let finish = () => {};
    answer = new Promise((resolve) => (finish = resolve));
    const onClosed = vi.fn();
    const { rerender } = render(
      <CoachWeekSheet
        onAdd={vi.fn()}
        startAt={null}
        open
        onClosed={onClosed}
      />,
      {
        wrapper: createQueryWrapper().wrapper,
      },
    );
    fireEvent.click(await screen.findByRole("button", { name: CHILI }));
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    act(() => sheets.week.dismiss());
    rerender(
      <CoachWeekSheet
        onAdd={vi.fn()}
        startAt={null}
        open={false}
        onClosed={onClosed}
      />,
    );
    await act(async () => finish());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't move Bean chili. Try again.",
      ),
    );
    // And the next opening does not start with old news.
    rerender(
      <CoachWeekSheet
        onAdd={vi.fn()}
        startAt={null}
        open
        onClosed={onClosed}
      />,
    );
    await screen.findByText(/^Hold a meal to drag it/);
  });

  it("says a failure in a toast while the week is closing", async () => {
    refuse = true;
    let finish = () => {};
    answer = new Promise((resolve) => (finish = resolve));
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    act(() => sheets.week.slide(-0.4));
    await act(async () => finish());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Didn't move, Bean chili")).toBeNull();
  });

  it("caught before it closed, the week says it itself", async () => {
    refuse = true;
    let finish = () => {};
    answer = new Promise((resolve) => (finish = resolve));
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    // gorhom tells nobody about this turn: its onAnimate stays silent.
    act(() => sheets.week.slide(-0.4));
    act(() => sheets.week.slide(0));
    await act(async () => finish());
    await screen.findByLabelText("Didn't move, Bean chili");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("moved while it was closing and then caught, the week still has the line", async () => {
    let finish = () => {};
    answer = new Promise((resolve) => (finish = resolve));
    await openMeal();
    fireEvent.click(screen.getByRole("radio", { name: "Friday, December 25" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Friday" }));
    act(() => sheets.week.slide(-0.4));
    await act(async () => finish());
    act(() => sheets.week.slide(0));
    await screen.findByLabelText("Moved to Friday, Bean chili");
    expect(screen.getByText("Undo")).toBeTruthy();
  });

  it("keeps the last day clear of the screen's edge with nothing to say", async () => {
    meals = [];
    render(
      <CoachWeekSheet onAdd={vi.fn()} startAt={null} open onClosed={vi.fn()} />,
      {
        wrapper: createQueryWrapper().wrapper,
      },
    );
    await screen.findAllByText("Add a meal");
    expect(week().innerHTML).toContain("34px");
  });
});
