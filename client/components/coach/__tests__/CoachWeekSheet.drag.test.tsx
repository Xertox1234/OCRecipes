// @vitest-environment jsdom
/** Dragging a meal to another day: what a lift, a drag and a drop do. */
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as ReactNative from "react-native";
import * as Reanimated from "react-native-reanimated";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import CoachWeekSheet from "../CoachWeekSheet";

interface Pan {
  enabled: boolean;
  onActivate: (e: object) => void;
  onUpdate: (e: object) => void;
  onDeactivate: (e: object) => void;
}
const { api, pans, frames, scrolled, reader, settle } = vi.hoisted(() => ({
  api: vi.fn(),
  settle: {} as Record<string, () => void>,
  /** Every meal's latest gesture, in the order they are drawn. */
  pans: new Map<string, unknown>(),
  frames: new Map<string, (info: object) => void>(),
  scrolled: vi.fn(),
  reader: { on: false },
}));
vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => api(...args),
  resolveImageUrl: (url: string | null) => url,
}));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({}) }));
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
vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => ({
    reducedMotion: Reanimated.useReducedMotion(),
    screenReaderEnabled: reader.on,
  }),
}));
vi.mock("@gorhom/bottom-sheet", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<typeof import("@gorhom/bottom-sheet")>()),
    BottomSheetModal: ({
      ref,
      children,
      onChange,
      stackBehavior,
    }: {
      ref?: React.Ref<unknown>;
      children?: React.ReactNode;
      onChange?: (index: number) => void;
      stackBehavior?: string;
    }) => {
      const [shown, setShown] = ReactActual.useState(false);
      ReactActual.useImperativeHandle(ref, () => ({
        present: () => setShown(true),
        dismiss: () => setShown(false),
      }));
      // Only once it has stopped: until then gorhom holds its list at the top.
      settle[stackBehavior ?? "week"] = () => onChange?.(0);
      return shown ? (
        <div data-testid={stackBehavior ?? "week"}>{children}</div>
      ) : null;
    },
  };
});
vi.mock("react-native-gesture-handler", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<object>()),
    usePanGesture: (config: unknown) => {
      const id = ReactActual.useId();
      pans.set(id, config);
      ReactActual.useEffect(() => () => void pans.delete(id), [id]);
      return {};
    },
  };
});
vi.mock("react-native-reanimated", async (importOriginal) => {
  const ReactActual = await import("react");
  return {
    ...(await importOriginal<object>()),
    useSharedValue: (init: unknown) => {
      const ref = ReactActual.useRef(init);
      return ReactActual.useState(() => ({
        get: () => ref.current,
        set: (next: unknown) => (ref.current = next),
        modify: (change: (now: unknown) => unknown) =>
          (ref.current = change(ref.current)),
      }))[0];
    },
    useAnimatedRef: () => ReactActual.useRef(null),
    // The week starts at the top of a 400 pt tall list, 100 pt down.
    measure: () => ({ pageY: 100, height: 400 }),
    scrollTo: scrolled,
    useFrameCallback: (fn: (info: object) => void) => {
      const id = ReactActual.useId();
      frames.set(id, fn);
      ReactActual.useEffect(() => () => void frames.delete(id), [id]);
      return { setActive: () => {} };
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
let offline: boolean;
beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  pans.clear();
  frames.clear();
  reader.on = false;
  vi.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
  meals = [meal({})];
  offline = false;
  api.mockImplementation(
    async (method: string, url: string, body?: { plannedDate: string }) => {
      if (method === "GET" && offline) throw new Error("offline");
      if (method === "GET")
        return { json: async () => ({ startDate: "2026-12-22", meals }) };
      const id = Number(url.split("/")[4]);
      meals = meals.map((m) =>
        m.id === id ? { ...m, plannedDate: body?.plannedDate ?? "" } : m,
      );
      return { json: async () => ({}) };
    },
  );
});

const CHILI = "Dinner, Bean chili, 560 calories";
const moves = () => api.mock.calls.filter(([method]) => method === "PATCH");
const pan = (nth = 0) => [...pans.values()][nth] as Pan;
const frame = () =>
  act(() => frames.forEach((fn) => fn({ timeSincePreviousFrame: 16 })));

/** The seven days, 100 pt each: Tuesday 0 to 100, Friday 300 to 400. */
function layOut() {
  screen.getAllByLabelText(/day, December \d+$/).forEach((date, i) => {
    let row: HTMLElement | null = date;
    let onLayout: ((e: object) => void) | undefined;
    while (row && !onLayout) {
      const key = Object.keys(row).find((k) => k.startsWith("__reactProps$"));
      if (key)
        onLayout = (
          row as unknown as Record<string, { onLayout?: typeof onLayout }>
        )[key].onLayout;
      row = row.parentElement;
    }
    act(() =>
      onLayout?.({ nativeEvent: { layout: { y: i * 100, height: 100 } } }),
    );
  });
}
let reread: () => Promise<void>;
async function openWeek(startAt: string | null = null) {
  const { queryClient, wrapper } = createQueryWrapper();
  render(
    <CoachWeekSheet
      onAdd={vi.fn()}
      startAt={startAt}
      open
      onClosed={vi.fn()}
    />,
    { wrapper },
  );
  reread = () => act(() => queryClient.invalidateQueries());
  await screen.findByLabelText(CHILI);
  layOut();
}
/** On the screen: the list starts at 100. */
const at = (y: number) => ({ absoluteY: 100 + y, translationX: 0, x: 5, y: 5 });
function drag(to: number) {
  act(() => pan().onActivate(at(50)));
  act(() => pan().onUpdate(at(to)));
  frame();
}
const drop = (to: number, canceled = false) =>
  act(async () => pan().onDeactivate({ ...at(to), canceled }));

describe("CoachWeekSheet: back from adding a meal", () => {
  it("scrolls to the day it was for, once", async () => {
    await openWeek("2026-12-25");
    expect(scrolled).not.toHaveBeenCalled();
    act(() => settle.week());
    // A later layout: the person may have scrolled by then.
    layOut();
    expect(scrolled.mock.calls).toEqual([[expect.anything(), 0, 300, true]]);
  });

  it("does not glide there with Reduce Motion", async () => {
    vi.mocked(Reanimated.useReducedMotion).mockReturnValue(true);
    await openWeek("2026-12-25");
    act(() => settle.week());
    expect(scrolled.mock.calls).toEqual([[expect.anything(), 0, 300, false]]);
  });

  it("opened from the card, stays at the top", async () => {
    await openWeek();
    act(() => settle.week());
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("CoachWeekSheet: dragging a meal", () => {
  it("moves a meal to the day it is dropped on, once", async () => {
    await openWeek();
    drag(320);
    expect(screen.getByText("Drop on Friday")).toBeTruthy();
    const { onDeactivate } = pan();
    // The gesture library ends a drag twice on iOS: finished, then canceled.
    await act(async () => {
      onDeactivate({ ...at(320), canceled: false });
      onDeactivate({ ...at(320), canceled: true });
    });
    await screen.findByLabelText("Moved to Friday, Bean chili");
    expect(moves()).toEqual([
      ["PATCH", "/api/meal-plan/items/1/date", { plannedDate: "2026-12-25" }],
    ]);
    expect(screen.queryByText("Drop on Friday")).toBeNull();
    expect(screen.getByText("Undo")).toBeTruthy();
  });

  it.each([
    ["the day it came from", 60, false],
    ["outside the list", 450, false],
    ["Friday, but the phone took the touch away", 320, true],
  ])("puts it back when let go on %s", async (_where, y, canceled) => {
    await openWeek();
    drag(y);
    await drop(y, canceled);
    expect(moves()).toEqual([]);
    expect(screen.queryByText(/^Drop on/)).toBeNull();
  });

  it("goes by where it was let go, not by the last frame drawn", async () => {
    await openWeek();
    drag(250); // Thursday
    await drop(320);
    expect(moves()).toEqual([
      ["PATCH", "/api/meal-plan/items/1/date", { plannedDate: "2026-12-25" }],
    ]);
  });

  it("let go before any frame was drawn, it still moves", async () => {
    await openWeek();
    act(() => pan().onActivate(at(50)));
    await drop(320);
    expect(moves()).toHaveLength(1);
  });

  it("scrolls the week near its lower edge, and the day under the finger follows", async () => {
    await openWeek();
    drag(390);
    for (let i = 0; i < 200; i++) frame();
    expect(scrolled).toHaveBeenCalled();
    const ys = scrolled.mock.calls.map((call) => call[2] as number);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(screen.queryByText("Drop on Friday")).toBeNull();
  });

  it("lifted near the edge, the week waits for the finger to move", async () => {
    await openWeek();
    act(() => pan().onActivate(at(390)));
    act(() => pan().onUpdate(at(392)));
    frame();
    expect(scrolled).not.toHaveBeenCalled();
    act(() => pan().onUpdate(at(375)));
    frame();
    expect(scrolled).toHaveBeenCalled();
  });

  it("lifts one meal at a time, and a tap meanwhile does nothing", async () => {
    meals = [meal({}), meal({ id: 2, name: "Rice bowl", mealType: "lunch" })];
    await openWeek();
    act(() => pan(0).onActivate(at(50)));
    act(() => pan(1).onActivate(at(50)));
    act(() => pan(1).onUpdate(at(320)));
    frame();
    await act(async () => pan(1).onDeactivate({ ...at(320), canceled: false }));
    expect(moves()).toEqual([]);
    fireEvent.click(screen.getByLabelText(CHILI));
    fireEvent.click(screen.getByLabelText(/Rice bowl/));
    expect(screen.queryByTestId("push")).toBeNull();
  });

  it("a hold let go in place is not a tap", async () => {
    await openWeek();
    fireEvent.mouseDown(screen.getByLabelText(CHILI));
    act(() => pan().onActivate(at(50)));
    await drop(50);
    fireEvent.click(screen.getByLabelText(CHILI));
    expect(screen.queryByTestId("push")).toBeNull();
    // The next tap is one.
    fireEvent.mouseDown(screen.getByLabelText(CHILI));
    fireEvent.click(screen.getByLabelText(CHILI));
    expect(screen.getByTestId("push")).toBeTruthy();
  });

  it("after a hold, Voice Control's press works, which has no touch before it", async () => {
    await openWeek();
    act(() => pan().onActivate(at(50)));
    await drop(50);
    const later = Date.now() + 1000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    fireEvent.click(screen.getByLabelText(CHILI));
    expect(screen.getByTestId("push")).toBeTruthy();
  });

  it.each([
    [
      "the plan cannot be read again",
      () => void (offline = true),
      () => void (offline = false),
    ],
    [
      "it was eaten meanwhile",
      () => void (meals[0] = meal({ eaten: true })),
      () => {},
    ],
    ["it was removed meanwhile", () => void (meals = meals.slice(1)), () => {}],
  ])("lets a held meal go when %s", async (_why, change, recover) => {
    meals = [meal({}), meal({ id: 2, name: "Rice bowl", mealType: "lunch" })];
    await openWeek();
    act(() => pan().onActivate(at(50)));
    act(() => pan().onUpdate(at(320)));
    frame();
    expect(screen.getByText("Drop on Friday")).toBeTruthy();
    // No end comes from the phone: the gesture went with the card.
    change();
    await reread();
    await waitFor(() =>
      expect(screen.queryByText("Drop on Friday")).toBeNull(),
    );
    recover();
    await reread();
    await screen.findByText(/^Hold a meal/);
    fireEvent.mouseDown(screen.getByLabelText(/Rice bowl/));
    fireEvent.click(screen.getByLabelText(/Rice bowl/));
    expect(screen.getByTestId("push")).toBeTruthy();
    expect(moves()).toEqual([]);
  });

  it.each([
    [
      "Reduce Motion",
      () => vi.mocked(Reanimated.useReducedMotion).mockReturnValue(true),
    ],
    ["a screen reader", () => (reader.on = true)],
    [
      "text so large that one meal fills the list",
      () =>
        vi
          .spyOn(ReactNative, "useWindowDimensions")
          .mockReturnValue({ fontScale: 3, width: 400, height: 800, scale: 3 }),
    ],
  ])("with %s it is tap only, and says so", async (_who, on) => {
    on();
    await openWeek();
    expect(pan().enabled).toBe(false);
    expect(screen.getByText("Tap a meal to move it")).toBeTruthy();
    fireEvent.click(screen.getByLabelText(CHILI));
    expect(screen.getByTestId("push")).toBeTruthy();
  });

  it("otherwise says both ways", async () => {
    await openWeek();
    expect(pan().enabled).toBe(true);
    expect(
      screen.getByText("Hold a meal to drag it, or tap to pick a day"),
    ).toBeTruthy();
  });
});
