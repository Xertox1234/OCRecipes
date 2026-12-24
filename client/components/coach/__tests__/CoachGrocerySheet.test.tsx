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
import { onlineManager } from "@tanstack/react-query";
import { createQueryWrapper } from "../../../../test/utils/query-wrapper";
import CoachGrocerySheet from "../CoachGrocerySheet";
import { CoachGroceryContext } from "../coach-grocery-context";
import { useGroceryRemovals } from "@/hooks/useGroceryRemoval";
import { ApiError } from "@/lib/api-error";

const { api, toast, device, sheet } = vi.hoisted(() => ({
  api: vi.fn(),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
  device: { fontScale: 1 },
  /** Where the sheet is: 0 is open, -1 closed, between them on its way. */
  sheet: { slide: (_index: number) => {} },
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
vi.mock("@/lib/query-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/query-client")>()),
  apiRequest: (...args: unknown[]) => api(...args),
}));
vi.mock("@/context/ToastContext", () => ({
  ModalToastHost: () => null,
  useToast: () => toast,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));
// As on a phone, a button inside a row takes the touch: the row gets none.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const Pressable = (props: React.ComponentProps<typeof actual.Pressable>) => (
    <div onClick={(event) => event.stopPropagation()}>
      <actual.Pressable {...props} />
    </div>
  );
  const useWindowDimensions = () => ({
    ...actual.useWindowDimensions(),
    fontScale: device.fontScale,
  });
  return { ...actual, Pressable, useWindowDimensions };
});
vi.mock("@/components/SwipeableRow", () => ({
  SwipeableRow: ({
    children,
    rightAction,
  }: {
    children: React.ReactNode;
    rightAction?: { label: string; onAction: () => void };
  }) => (
    <div>
      {children}
      <button onClick={rightAction?.onAction}>{rightAction?.label}</button>
    </div>
  ),
}));
// The sheet itself: useCoachHomeSheets and CoachWeekSheet test that part. As in
// gorhom's portal, what is drawn in it is out of reach of the home's contexts.
vi.mock("../CoachHomeSheet", async () => {
  const { CoachGroceryContext: Context } = await import(
    "../coach-grocery-context"
  );
  return {
    CoachHomeSheet: ({
      title,
      open,
      onClosed,
      position,
      footer,
      children,
    }: {
      title: string;
      open: boolean;
      onClosed: () => void;
      position?: { set: (index: number) => void };
      footer: React.ReactNode;
      children: React.ReactNode;
    }) => {
      React.useEffect(() => {
        sheet.slide = (index) => position?.set(index);
        sheet.slide(open ? 0 : -1);
      }, [open, position]);
      return open ? (
        <Context.Provider value={null}>
          <h1>{title}</h1>
          <button onClick={onClosed}>Done</button>
          {children}
          <div data-testid="footer">{footer}</div>
        </Context.Provider>
      ) : null;
    },
  };
});

const item = (id: number, name: string, over: object = {}) => ({
  id,
  name,
  quantity: "2.00",
  unit: "can",
  count: 1,
  category: "pantry",
  isChecked: false,
  addedToPantry: false,
  ...over,
});
let items: ReturnType<typeof item>[];
let answer: { added: number; left: number } | Error;
let gone: boolean;
/** Ticks wait for this. */
let ticksSaved: Promise<void>;
const focused: (string | null)[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  focused.length = 0;
  (
    AccessibilityInfo as { sendAccessibilityEvent?: unknown }
  ).sendAccessibilityEvent = (node: HTMLElement) =>
    focused.push(node.getAttribute("aria-label"));
  device.fontScale = 1;
  gone = false;
  ticksSaved = Promise.resolve();
  answer = { added: 2, left: 0 };
  items = [
    item(1, "Salmon", { category: "meat" }),
    item(2, "Beans", { isChecked: true }),
    item(3, "Rice", { isChecked: true }),
    item(4, "Cumin", { isChecked: true, addedToPantry: true }),
    item(5, "Napkins", { category: null }),
  ];
  api.mockImplementation(async (method: string, url: string, body: object) => {
    if (gone) throw new ApiError("404: gone", "NOT_FOUND", 404);
    if (method === "PUT") {
      await ticksSaved;
      const id = Number(url.split("/").pop());
      items = items.map((i) => (i.id === id ? { ...i, ...body } : i));
      return { json: async () => ({}) };
    }
    if (method === "DELETE") {
      const id = Number(url.split("/").pop());
      const removed = items.filter((i) => i.id === id);
      items = items.filter((i) => i.id !== id);
      return { json: async () => ({ items: removed, receipt: "signed" }) };
    }
    if (url.endsWith("/restore"))
      return { json: async () => ({ items: [items[0]], skipped: 0 }) };
    if (url.endsWith("/add-ticked-to-pantry")) {
      if (answer instanceof Error) throw answer;
      items = items.map((i) => ({ ...i, addedToPantry: !!i.isChecked }));
      const sent = answer;
      return { json: async () => sent };
    }
    return { json: async () => ({ id: 9, title: "This week", items }) };
  });
});
afterEach(() => onlineManager.setOnline(true));

const allLists = vi.fn();
function Home({
  open = true,
  listId = 9,
}: {
  open?: boolean;
  listId?: number;
}) {
  const removal = useGroceryRemovals();
  return (
    <CoachGroceryContext.Provider value={{ open: vi.fn(), removal }}>
      <CoachGrocerySheet
        listId={listId}
        open={open}
        onClosed={vi.fn()}
        onAllLists={allLists}
      />
    </CoachGroceryContext.Provider>
  );
}
const show = async () => {
  const view = render(<Home />, { wrapper: createQueryWrapper().wrapper });
  await screen.findByText("This week");
  return view;
};
const puts = () =>
  api.mock.calls.filter(([, url]) => String(url).endsWith("to-pantry")).length;

describe("CoachGrocerySheet", () => {
  it("leads to the other lists, also when this one is gone", async () => {
    gone = true;
    render(<Home />, { wrapper: createQueryWrapper().wrapper });
    await screen.findByText("This list was deleted.");
    fireEvent.click(screen.getByRole("button", { name: "All lists" }));
    expect(allLists).toHaveBeenCalledTimes(1);
  });

  it("shows every item by aisle, ticked or not", async () => {
    await show();
    expect(screen.getByText("3 of 5 in the cart")).toBeTruthy();
    expect(screen.getAllByRole("header").map((h) => h.textContent)).toEqual([
      "Meat",
      "Pantry",
      "Other",
    ]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
  });

  it("removes with Undo in view under the list", async () => {
    await show();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await waitFor(() =>
      expect(screen.getByTestId("footer").textContent).toContain(
        "Removed Salmon",
      ),
    );
    expect(screen.queryByText("Salmon")).toBeNull();
  });

  it("says when the list was deleted, with nothing to press", async () => {
    gone = true;
    const said = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    render(<Home />, { wrapper: createQueryWrapper().wrapper });
    expect(await screen.findByText("This list was deleted.")).toBeTruthy();
    expect(screen.getByTestId("footer").textContent).toBe("");
    // Not that it did not load: there is nothing to try again.
    expect(said.mock.calls).toEqual([["This list was deleted."]]);
  });

  it("says how far along it is as a progress bar", async () => {
    await show();
    expect(
      screen.getByRole("progressbar", { name: "3 of 5 in the cart" }),
    ).toBeTruthy();
  });

  it("keeps Undo in place while it puts an item back", async () => {
    await show();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    const undo = await screen.findByText("Undo");
    // Hold the answer, so the list is drawn while it is on its way.
    let putBack = () => {};
    const held = new Promise<void>((resolve) => (putBack = resolve));
    const answers = api.getMockImplementation()!;
    api.mockImplementation(async (...args: unknown[]) => {
      if (String(args[1]).endsWith("/restore")) await held;
      return answers(...args) as unknown;
    });
    fireEvent.click(undo);
    fireEvent.click(undo);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByText("Undo")).toBeTruthy();
    putBack();
    await waitFor(() => expect(screen.queryByText("Undo")).toBeNull());
    const restores = api.mock.calls.filter(([, url]) =>
      String(url).endsWith("/restore"),
    );
    expect(restores).toHaveLength(1);
  });
});

describe("CoachGrocerySheet: the pantry", () => {
  it("puts the ticked items not there yet in, and says how many went", async () => {
    // The server's number, not the button's.
    answer = { added: 1, left: 0 };
    await show();
    fireEvent.click(screen.getByText("Put 2 items in the pantry"));
    expect(await screen.findByText("1 item put in the pantry")).toBeTruthy();
    expect(puts()).toBe(1);
    await waitFor(() => expect(screen.queryByText(/^Put \d/)).toBeNull());
    // Its button is gone: the screen reader goes to the line.
    await waitFor(() => expect(focused).toEqual(["1 item put in the pantry"]));
  });

  it("says how many did not fit", async () => {
    answer = { added: 1, left: 1 };
    await show();
    fireEvent.click(screen.getByText("Put 2 items in the pantry"));
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "Pantry full: 1 item wasn't added",
      ),
    );
  });

  it("waits for a tick on its way, which it counts", async () => {
    let save = () => {};
    ticksSaved = new Promise((resolve) => (save = resolve));
    await show();
    fireEvent.click(screen.getByRole("checkbox", { name: "Salmon, 2 cans" }));
    fireEvent.click(await screen.findByText("Put 3 items in the pantry"));
    await act(async () => {});
    expect(puts()).toBe(0);
    save();
    await waitFor(() => expect(puts()).toBe(1));
  });

  it("does not wait for the connection to come back", async () => {
    await show();
    onlineManager.setOnline(false);
    fireEvent.click(screen.getByText("Put 2 items in the pantry"));
    expect(toast.error).toHaveBeenCalledWith(
      "You're offline. Connect to put items in the pantry.",
    );
    expect(puts()).toBe(0);
  });

  it("says when it failed, and can be pressed again", async () => {
    answer = new ApiError("500: down", undefined, 500);
    await show();
    fireEvent.click(screen.getByText("Put 2 items in the pantry"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't put the items in the pantry. Try again.",
      ),
    );
    expect(await screen.findByText("Put 2 items in the pantry")).toBeTruthy();
  });

  it("says so when they were there already", async () => {
    answer = { added: 0, left: 0 };
    await show();
    fireEvent.click(screen.getByText("Put 2 items in the pantry"));
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "These are in the pantry already.",
      ),
    );
    expect(screen.queryByText(/put in the pantry/)).toBeNull();
  });

  it("still says it worked once the list is closed", async () => {
    let save = () => {};
    ticksSaved = new Promise((resolve) => (save = resolve));
    const { rerender } = await show();
    fireEvent.click(screen.getByRole("checkbox", { name: "Salmon, 2 cans" }));
    fireEvent.click(await screen.findByText("Put 3 items in the pantry"));
    rerender(<Home open={false} />);
    save();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("2 items put in the pantry"),
    );
  });

  it("says it in a message when the list is on its way out", async () => {
    let save = () => {};
    ticksSaved = new Promise((resolve) => (save = resolve));
    await show();
    fireEvent.click(screen.getByRole("checkbox", { name: "Salmon, 2 cans" }));
    fireEvent.click(await screen.findByText("Put 3 items in the pantry"));
    sheet.slide(-0.4);
    await act(async () => save());
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("2 items put in the pantry"),
    );
    expect(screen.queryByText("2 items put in the pantry")).toBeNull();
  });

  it("does not show one list's answer on another", async () => {
    let save = () => {};
    ticksSaved = new Promise((resolve) => (save = resolve));
    const { rerender } = await show();
    fireEvent.click(screen.getByRole("checkbox", { name: "Salmon, 2 cans" }));
    fireEvent.click(await screen.findByText("Put 3 items in the pantry"));
    await screen.findByText("Putting them away");
    rerender(<Home open={false} />);
    rerender(<Home listId={12} />);
    await screen.findByText("Put 2 items in the pantry");
    expect(screen.queryByText("Putting them away")).toBeNull();
    await act(async () => save());
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("2 items put in the pantry"),
    );
    expect(screen.queryByText("2 items put in the pantry")).toBeNull();
  });

  it("goes under the list at the largest text, which the footer would hide", async () => {
    device.fontScale = 2;
    await show();
    const button = screen.getByText("Put 2 items in the pantry");
    expect(screen.getByTestId("footer").contains(button)).toBe(false);
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByTestId("footer").textContent).toContain(
        "2 items put in the pantry",
      ),
    );
  });

  it("offers nothing with nothing to put in", async () => {
    items = [
      item(1, "Salmon"),
      item(4, "Cumin", { isChecked: true, addedToPantry: true }),
    ];
    await show();
    expect(screen.queryByText(/in the pantry/)).toBeNull();
  });
});
