// @vitest-environment jsdom
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AccessibilityInfo, type AccessibilityActionEvent } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { createQueryWrapper } from "../../../../../test/utils/query-wrapper";
import GroceryListCard from "../GroceryListCard";
import { CardPressContext } from "../../card-press-context";
import { CoachGroceryContext } from "../../coach-grocery-context";
import { useGroceryRemovals } from "@/hooks/useGroceryRemoval";
import { groceryListKey } from "@/hooks/useGroceryList";
import { clearCardMemory } from "@/components/kit/card-memory";
import { ApiError } from "@/lib/api-error";
import { toLocalDateString } from "@shared/lib/date";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";

/** Each row's props as last drawn: jsdom has no screen-reader actions. */
const rows = vi.hoisted(
  () => new Map<string, import("react-native").PressableProps>(),
);
// As on a phone, a button inside a row takes the touch: the row gets none.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const Pressable = (props: React.ComponentProps<typeof actual.Pressable>) => {
    if (props.accessibilityRole === "checkbox")
      rows.set(String(props.accessibilityLabel), props);
    return (
      <div onClick={(event) => event.stopPropagation()}>
        <actual.Pressable {...props} />
      </div>
    );
  };
  return { ...actual, Pressable };
});
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/query-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/query-client")>()),
  apiRequest: (...args: unknown[]) => api(...args),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@/context/ToastContext", () => ({
  ModalToastHost: () => null,
  useToast: () => toast,
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));
const access = vi.hoisted(() => ({
  reducedMotion: false,
  screenReaderEnabled: false,
}));
vi.mock("@/hooks/useAccessibility", () => ({ useAccessibility: () => access }));
// Its gestures don't run here: each side is a button.
vi.mock("@/components/SwipeableRow", () => ({
  SwipeableRow: ({
    children,
    leftAction,
    rightAction,
    pops,
  }: {
    children: React.ReactNode;
    pops?: boolean;
    leftAction?: { label: string; onAction: () => void };
    rightAction?: { label: string; onAction: () => void };
  }) => (
    <div data-testid="swipe-row" data-pops={`${!!pops}`}>
      {children}
      {leftAction ? (
        <button onClick={leftAction.onAction}>{leftAction.label}</button>
      ) : null}
      {rightAction ? (
        <button onClick={rightAction.onAction}>{rightAction.label}</button>
      ) : null}
    </div>
  ),
}));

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
const snapshot: GroceryListBlock["snapshot"] = {
  title: "Old title",
  openCount: 1,
  boughtCount: 0,
  items: [{ id: 1, name: "Beans", quantity: 2, unit: "can", count: 1 }],
};

let server: {
  items: ReturnType<typeof item>[];
  error: Error | null;
  refuse: boolean;
};
beforeEach(() => {
  vi.clearAllMocks();
  rows.clear();
  clearCardMemory();
  server = {
    items: [
      item(1, "Beans"),
      item(2, "Cumin", { isChecked: true }),
      item(3, "Rice", { quantity: "500.00", unit: "g", count: 2 }),
      item(4, "Salt", { quantity: null, unit: null }),
      item(5, "Tortillas"),
    ],
    error: null,
    refuse: false,
  };
  api.mockImplementation(async (method: string, url: string, body: object) => {
    if (server.error) throw server.error;
    if (method === "DELETE") {
      if (server.refuse) throw new ApiError("429: slow", undefined, 429);
      const id = Number(url.split("/").pop());
      const gone = server.items.filter((i) => i.id === id);
      server.items = server.items.filter((i) => i.id !== id);
      return { json: async () => ({ items: gone, receipt: "signed" }) };
    }
    if (method === "POST") {
      const { items } = body as { items: ReturnType<typeof item>[] };
      server.items = [...items, ...server.items].sort((a, b) => a.id - b.id);
      return { json: async () => ({ items, skipped: 0 }) };
    }
    if (method === "PUT") {
      if (server.refuse) throw new ApiError("429: slow", undefined, 429);
      const id = Number(url.split("/").pop());
      server.items = server.items.map((i) =>
        i.id === id ? { ...i, ...body } : i,
      );
      return { json: async () => ({}) };
    }
    return { json: async () => ({ id: 9, title: "This week", ...server }) };
  });
});
afterEach(() => onlineManager.setOnline(true));

const show = (
  saved?: GroceryListBlock["snapshot"],
  props?: Partial<React.ComponentProps<typeof GroceryListCard>>,
) => {
  const { wrapper, queryClient } = createQueryWrapper();
  render(<GroceryListCard listId={9} snapshot={saved} {...props} />, {
    wrapper,
  });
  return queryClient;
};
const button = (name: RegExp) => screen.getByRole("button", { name });
/** Opens the card, then a part of it. */
const openPart = async (part = /^To buy/) => {
  const top = await screen.findByRole("button", { name: /in the cart/ });
  if (top.getAttribute("aria-expanded") !== "true") fireEvent.click(top);
  fireEvent.click(await screen.findByRole("button", { name: part }));
};
/** The live list, open at what is still to buy. */
const ready = async () => {
  await screen.findByText("This week");
  await openPart();
};

const row = (name: string) => screen.getByRole("checkbox", { name });
const ticked = (name: string) =>
  row(name).getAttribute("aria-checked") === "true";
const sent = () =>
  api.mock.calls.filter(([method]) => method === "PUT").map((c) => c[2]);

describe("GroceryListCard", () => {
  it("shows the first items still to buy and how far the shop is", async () => {
    show();
    expect(await screen.findByText("This week")).toBeTruthy();
    // One row until it is opened.
    expect(button(/^This week, 1 of 5 in the cart$/)).toBeTruthy();
    expect(screen.queryByText("Beans")).toBeNull();
    await openPart(/^To buy, 4$/);
    expect(row("Beans, 2 cans")).toBeTruthy();
    expect(row("Rice, 2 times 500 g")).toBeTruthy();
    expect(row("Salt")).toBeTruthy();
    expect(screen.queryByText("Cumin")).toBeNull();
    expect(screen.queryByText("Tortillas")).toBeNull();
    expect(screen.getByText("and 1 more")).toBeTruthy();
  });

  it("shows the reply's items, then the list as it is now", async () => {
    show(snapshot);
    expect(screen.getByText("Old title")).toBeTruthy();
    await openPart();
    // The same words from the saved number and the live decimal string.
    expect(screen.getByLabelText("Beans, 2 cans")).toBeTruthy();
    expect(await screen.findByText("This week")).toBeTruthy();
    expect(row("Beans, 2 cans")).toBeTruthy();
  });

  it("swipes rows that pop where letting go counts", async () => {
    show();
    await openPart();
    const rows = screen.getAllByTestId("swipe-row");
    expect(rows.map((r) => r.dataset.pops)).toEqual(rows.map(() => "true"));
  });

  it("says whose numbers they are once the reply's day has passed", async () => {
    show(snapshot, { saidOn: "2020-01-01" });
    expect(screen.getByText("As of the Coach's reply")).toBeTruthy();
    // Live by now, however old the reply.
    expect(await screen.findByText("This week")).toBeTruthy();
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
  });

  it("does not say so on the reply's own day, unless the read failed", async () => {
    let fail: (e: Error) => void = () => {};
    api.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    show(snapshot, { saidOn: toLocalDateString(new Date()) });
    expect(screen.queryByText("As of the Coach's reply")).toBeNull();
    await act(async () => fail(new ApiError("500: down", undefined, 500)));
    expect(await screen.findByText("As of the Coach's reply")).toBeTruthy();
    // What is in the cart was not in the reply.
    await openPart(/^Got it, 0$/);
    expect(button(/^This didn't load/)).toBeTruthy();
  });

  it("is a row on the newest reply, and headings once an old one is opened", async () => {
    show(undefined, { live: false });
    await screen.findByText("This week");
    expect(button(/^To buy, 4$/).getAttribute("aria-expanded")).toBe("false");
  });

  it("says when everything is in the cart, or there is nothing", async () => {
    server.items = [item(2, "Cumin", { isChecked: true })];
    const queryClient = show();
    await openPart(/^To buy, 0$/);
    expect(await screen.findByText("Everything is in the cart.")).toBeTruthy();
    server.items = [];
    await queryClient.invalidateQueries({ queryKey: groceryListKey(9) });
    expect(await screen.findByText("This list is empty.")).toBeTruthy();
  });

  it("says a deleted list is gone, over what was loaded or saved", async () => {
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const queryClient = show(snapshot);
    await screen.findByText("This week");
    server.error = new ApiError("404: gone", "NOT_FOUND", 404);
    await queryClient.invalidateQueries({ queryKey: groceryListKey(9) });
    expect(await screen.findByText("This list was deleted.")).toBeTruthy();
    await waitFor(() =>
      expect(say).toHaveBeenCalledWith("This list was deleted."),
    );
    expect(screen.queryByText("Beans")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("keeps the last items after a failed refresh, and says so", async () => {
    const queryClient = show();
    await screen.findByText("This week");
    server.error = new ApiError("500: down", undefined, 500);
    await queryClient.invalidateQueries({ queryKey: groceryListKey(9) });
    expect(await screen.findByText("This may be out of date.")).toBeTruthy();
    await openPart();
    expect(screen.getByText("Beans")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
  });

  it("says it did not load, aloud too, with nothing to show", async () => {
    server.error = new ApiError("500: down", undefined, 500);
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    show();
    expect(await screen.findByText("Your list didn't load.")).toBeTruthy();
    await waitFor(() =>
      expect(say).toHaveBeenCalledWith("Your list didn't load."),
    );
  });

  it("does not wait for ever offline", async () => {
    onlineManager.setOnline(false);
    show();
    expect(await screen.findByText("Your list didn't load.")).toBeTruthy();
  });
});

describe("GroceryListCard ticking", () => {
  it("ticks at once and keeps the row where it is", async () => {
    show();
    await ready();
    fireEvent.click(row("Beans, 2 cans"));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(true));
    expect(screen.getByText("2 of 5 in the cart")).toBeTruthy();
    expect(screen.getByText("and 1 more")).toBeTruthy();
    await waitFor(() => expect(sent()).toEqual([{ isChecked: true }]));
    // Nothing slid in under the finger; a wrong tap can be put right here.
    expect(screen.queryByText("Tortillas")).toBeNull();
    fireEvent.click(row("Beans, 2 cans"));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(false));
  });

  it("ticks with a swipe, which then puts it back", async () => {
    show();
    await ready();
    fireEvent.click(screen.getAllByText("Got it")[0]);
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(true));
    fireEvent.click(screen.getByText("Put back"));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(false));
  });

  it("moves on to the next items once those shown are all ticked", async () => {
    server.items.push(item(6, "Limes"));
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    show();
    await ready();
    for (const name of ["Beans, 2 cans", "Rice, 2 times 500 g", "Salt"]) {
      fireEvent.click(row(name));
      await waitFor(() => expect(ticked(name)).toBe(true));
    }
    // A moment to put a wrong tap right.
    expect(screen.queryByText("Tortillas")).toBeNull();
    expect(
      await screen.findByText("Tortillas", {}, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText("Limes")).toBeTruthy();
    expect(screen.queryByText("Beans")).toBeNull();
    expect(say).toHaveBeenCalledWith("Next: Tortillas, Limes");
  });

  it("has what is in the cart, where a tick puts it back", async () => {
    show();
    await screen.findByText("This week");
    await openPart(/^Got it, 1$/);
    expect(ticked("Cumin, 2 cans")).toBe(true);
    expect(screen.queryByText("Beans")).toBeNull();
    fireEvent.click(row("Cumin, 2 cans"));
    await waitFor(() => expect(sent()).toEqual([{ isChecked: false }]));
    // The counts change at once, and the row waits for a wrong tap.
    expect(button(/^Got it, 0$/)).toBeTruthy();
    expect(button(/^To buy, 5$/)).toBeTruthy();
    expect(ticked("Cumin, 2 cans")).toBe(false);
    expect(
      await screen.findByText(
        "Nothing is in the cart yet.",
        {},
        { timeout: 4000 },
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Cumin")).toBeNull();
  });

  it("goes back and says so when the save fails", async () => {
    server.refuse = true;
    show();
    await ready();
    fireEvent.click(row("Beans, 2 cans"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(false));
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't update the list. Try again.",
    );
  });

  it("says so when the last item goes in the cart", async () => {
    server.items = [item(1, "Beans")];
    const say = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    show();
    await ready();
    fireEvent.click(row("Beans, 2 cans"));
    expect(say).toHaveBeenCalledWith("Everything is in the cart.");
    expect(await screen.findByText("1 of 1 in the cart")).toBeTruthy();
  });

  it("only shows the reply's items, as they may have changed", async () => {
    // The live list never comes.
    api.mockReturnValue(new Promise(() => {}));
    show(snapshot);
    await openPart();
    fireEvent.click(screen.getByLabelText("Beans, 2 cans"));
    expect(sent()).toEqual([]);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
    expect(screen.queryByLabelText("More Beans")).toBeNull();
  });
});

describe("GroceryListCard amounts", () => {
  it("adds each quick tap to the one before it", async () => {
    show();
    await ready();
    const more = screen.getByLabelText("More Beans");
    // Two taps, the second before the first is saved.
    await act(async () => void fireEvent.click(more));
    await act(async () => void fireEvent.click(more));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({ quantity: 4, unit: "can", count: 1 });
    expect(row("Beans, 4 cans")).toBeTruthy();
    // Not a tick: the button sits inside the row.
    expect(ticked("Beans, 4 cans")).toBe(false);
  });

  it("counts packs of a measured size", async () => {
    show();
    await ready();
    fireEvent.click(screen.getByLabelText("Less Rice"));
    await waitFor(() =>
      expect(sent()).toEqual([{ quantity: 500, unit: "g", count: 1 }]),
    );
  });

  it("does nothing at 1", async () => {
    server.items = [item(1, "Beans", { quantity: "1.00" })];
    show();
    await ready();
    fireEvent.click(screen.getByLabelText("Less Beans"));
    // A change is sent a moment after its tap: a later one shows none came.
    fireEvent.click(screen.getByLabelText("More Beans"));
    await waitFor(() => expect(sent()).not.toEqual([]));
    expect(sent()).toEqual([{ quantity: 2, unit: "can", count: 1 }]);
  });

  it("gives a screen reader the buttons as the row's actions", async () => {
    show();
    await ready();
    const actions = (name: string) =>
      rows.get(name)?.accessibilityActions?.map((action) => action.name);
    const run = async (name: string, actionName: string) => {
      await waitFor(() => row(name));
      await act(async () =>
        rows.get(name)!.onAccessibilityAction!({
          nativeEvent: { actionName },
        } as AccessibilityActionEvent),
      );
    };
    expect(actions("Beans, 2 cans")).toEqual(["more", "less", "amount"]);
    expect(actions("Salt")).toEqual(["amount"]);
    await run("Beans, 2 cans", "more");
    await run("Beans, 3 cans", "less");
    await waitFor(() =>
      expect(sent()).toMatchObject([{ quantity: 3 }, { quantity: 2 }]),
    );
    await run("Salt", "amount");
    expect(await screen.findByText("1 pack")).toBeTruthy();
    fireEvent.click(await screen.findByLabelText("Beans, 2 cans"));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(true));
    expect(actions("Beans, 2 cans")).toEqual([]);
  });

  it("remembers an amount picked from the choices", async () => {
    show();
    await ready();
    fireEvent.click(screen.getByLabelText("Set amount for Salt"));
    fireEvent.click(await screen.findByText("1 pack"));
    await waitFor(() =>
      expect(sent()).toEqual([
        { quantity: 1, unit: "pack", count: 1, remember: true },
      ]),
    );
  });

  it("keeps the choices open for the only item just put back", async () => {
    show();
    await screen.findByText("This week");
    await openPart(/^Got it, 1$/);
    fireEvent.click(row("Cumin, 2 cans"));
    fireEvent.click(
      await screen.findByRole("button", { name: /^Change amount for Cumin/ }),
    );
    expect(screen.getByText("Type an amount…")).toBeTruthy();
    // Its row goes once the moment to put a wrong tap right is over.
    expect(
      await screen.findByText(
        "Nothing is in the cart yet.",
        {},
        { timeout: 4000 },
      ),
    ).toBeTruthy();
    expect(screen.getByText("Type an amount…")).toBeTruthy();
  });

  it("says when an amount wasn't saved", async () => {
    server.refuse = true;
    show();
    await ready();
    fireEvent.click(screen.getByLabelText("More Beans"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't change the amount. Try again.",
      ),
    );
    expect(row("Beans, 2 cans")).toBeTruthy();
  });

  it("shows a ticked item's amount without its buttons", async () => {
    show();
    await ready();
    fireEvent.click(row("Beans, 2 cans"));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(true));
    expect(screen.queryByLabelText("More Beans")).toBeNull();
    expect(screen.getByText("2 cans")).toBeTruthy();
  });
});

describe("GroceryListCard in the Coach home", () => {
  const open = vi.fn();
  function Home({ card = true }: { card?: boolean }) {
    const removal = useGroceryRemovals();
    return (
      <CoachGroceryContext.Provider value={{ open, removal }}>
        {card ? <GroceryListCard listId={9} /> : null}
      </CoachGroceryContext.Provider>
    );
  }

  it("opens the full list, from its own button", async () => {
    render(<Home />, { wrapper: createQueryWrapper().wrapper });
    fireEvent.click(await screen.findByText("Open the full list"));
    expect(open).toHaveBeenCalledWith(9, expect.any(Object));
  });

  it("moves on at once when the full list opens over it", async () => {
    render(<Home />, { wrapper: createQueryWrapper().wrapper });
    await ready();
    fireEvent.click(row("Beans, 2 cans"));
    await waitFor(() => expect(ticked("Beans, 2 cans")).toBe(true));
    // Else it could read its next items out from behind the list.
    fireEvent.click(screen.getByText("Open the full list"));
    expect(screen.queryByText("Beans")).toBeNull();
    expect(screen.getByText("Tortillas")).toBeTruthy();
  });

  it("removes with a swipe, and Undo outlives the card", async () => {
    const { rerender } = render(<Home />, {
      wrapper: createQueryWrapper().wrapper,
    });
    await ready();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    expect(await screen.findByText("Removed Beans")).toBeTruthy();
    expect(screen.queryByText("Beans")).toBeNull();
    // Its place goes to the next one still to buy.
    expect(screen.getByText("Tortillas")).toBeTruthy();

    // Scrolled away and back.
    rerender(<Home card={false} />);
    rerender(<Home />);
    await openPart();
    fireEvent.click(await screen.findByLabelText("Undo Removed Beans"));
    await waitFor(() => expect(row("Beans, 2 cans")).toBeTruthy());
    await waitFor(() => expect(screen.queryByText("Removed Beans")).toBeNull());
  });

  it("asks the chat to show Undo, on the card it was removed from", async () => {
    const shown = vi.fn();
    // The same list on two cards.
    const Two = () => (
      <CardPressContext.Provider value={shown}>
        <Home />
      </CardPressContext.Provider>
    );
    function Both() {
      const removal = useGroceryRemovals();
      return (
        <CardPressContext.Provider value={shown}>
          <CoachGroceryContext.Provider value={{ open, removal }}>
            <GroceryListCard listId={9} live={false} />
            <GroceryListCard listId={9} />
          </CoachGroceryContext.Provider>
        </CardPressContext.Provider>
      );
    }
    const alone = render(<Two />, { wrapper: createQueryWrapper().wrapper });
    await ready();
    shown.mockClear();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    const line = await screen.findByText("Removed Beans");
    await waitFor(() => expect(shown).toHaveBeenCalledTimes(1));
    const [heading, part] = shown.mock.calls[0];
    expect(heading).toBe(part);
    expect(heading.contains(line)).toBe(true);
    alone.unmount();

    render(<Both />, { wrapper: createQueryWrapper().wrapper });
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: /^To buy/ })).toHaveLength(
        1,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /^To buy/ }));
    shown.mockClear();
    fireEvent.click((await screen.findAllByText("Remove"))[0]);
    expect(await screen.findAllByText(/^Removed /)).toHaveLength(2);
    await waitFor(() => expect(shown).toHaveBeenCalledTimes(1));
  });

  it("leaves the chat alone for a removal made on another card", async () => {
    const asked = { old: vi.fn(), newest: vi.fn() };
    function Both() {
      const removal = useGroceryRemovals();
      return (
        <CoachGroceryContext.Provider value={{ open, removal }}>
          <CardPressContext.Provider value={asked.old}>
            <GroceryListCard listId={9} live={false} />
          </CardPressContext.Provider>
          <CardPressContext.Provider value={asked.newest}>
            <GroceryListCard listId={9} />
          </CardPressContext.Provider>
        </CoachGroceryContext.Provider>
      );
    }
    render(<Both />, { wrapper: createQueryWrapper().wrapper });
    const tops = await screen.findAllByRole("button", { name: /in the cart/ });
    fireEvent.click(tops[1]);
    screen
      .getAllByRole("button", { name: /^To buy/ })
      .forEach((heading) => fireEvent.click(heading));
    // Used a moment ago: a tick, and a removal that failed.
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Salt" })[1]);
    server.refuse = true;
    const removes = screen.getAllByText("Remove");
    fireEvent.click(removes[removes.length - 1]);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    server.refuse = false;
    asked.old.mockClear();
    asked.newest.mockClear();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    expect(await screen.findAllByText("Removed Beans")).toHaveLength(2);
    await waitFor(() => expect(asked.old).toHaveBeenCalledTimes(1));
    expect(asked.newest).not.toHaveBeenCalled();
  });

  it.each(["reducedMotion", "screenReaderEnabled"] as const)(
    "%s: no button beside the row that only ticks it again",
    async (setting) => {
      access[setting] = true;
      render(<Home />, { wrapper: createQueryWrapper().wrapper });
      await ready();
      expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
      expect(screen.getAllByText("Remove").length).toBeGreaterThan(0);
      access[setting] = false;
    },
  );

  it("the next change ends Undo", async () => {
    render(<Home />, { wrapper: createQueryWrapper().wrapper });
    await ready();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await screen.findByText("Removed Beans");
    fireEvent.click(row("Salt"));
    await waitFor(() => expect(screen.queryByText("Removed Beans")).toBeNull());
  });

  it("keeps an item it could not remove, and says so", async () => {
    server.refuse = true;
    render(<Home />, { wrapper: createQueryWrapper().wrapper });
    await ready();
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't remove Beans. Please try again.",
      ),
    );
    expect(row("Beans, 2 cans")).toBeTruthy();
  });
});
