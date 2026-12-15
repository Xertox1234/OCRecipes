// @vitest-environment jsdom
import React from "react";
import { AccessibilityInfo, Alert, Platform } from "react-native";
import { screen, fireEvent, act } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import GroceryListScreen from "../GroceryListScreen";

type Row = {
  id: number;
  name: string;
  isChecked: boolean;
  category: string;
};

const { mocks, listItems, pantry } = vi.hoisted(() => ({
  mocks: {
    toggle: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    restore: vi.fn(),
    toastError: vi.fn(),
    toastInfo: vi.fn(),
  },
  listItems: { value: [] as Row[] },
  pantry: { on: false },
}));

vi.mock("@/hooks/useGroceryList", () => ({
  useGroceryListDetail: () => ({
    data: { id: 1, title: "Weekly shop", items: listItems.value },
    isLoading: false,
    isError: false,
    error: null,
    isRefetching: false,
    refetch: vi.fn(),
  }),
  useToggleGroceryItem: () => ({ mutate: mocks.toggle }),
  useAddManualGroceryItem: () => ({ mutate: mocks.add }),
  useAddGroceryItemToPantry: () => ({ mutate: vi.fn() }),
  useRemoveGroceryItem: () => ({ mutateAsync: mocks.remove }),
  useClearGroceryItems: () => ({ mutateAsync: mocks.clear }),
  useUpdateGroceryItemAmount: () => ({ mutate: vi.fn() }),
  useRestoreGroceryItems: () => ({
    mutateAsync: mocks.restore,
    isPending: false,
  }),
}));

vi.mock("@/context/ToastContext", () => ({
  ModalToastHost: () => null,
  useToast: () => ({
    error: mocks.toastError,
    success: vi.fn(),
    info: mocks.toastInfo,
  }),
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    selection: vi.fn(),
    notification: vi.fn(),
  }),
}));

vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({ features: { pantryTracking: pantry.on } }),
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn(), setOptions: vi.fn() }),
  useRoute: () => ({ params: { listId: 1 } }),
}));

vi.mock("@react-navigation/elements", () => ({
  useHeaderHeight: () => 44,
}));

// The swipe itself is the gesture library's; the row's actions are buttons
// here, as SwipeableRow draws them for screen-reader users.
vi.mock("@/components/SwipeableRow", () => ({
  SwipeableRow: ({
    children,
    rightAction,
  }: {
    children: React.ReactNode;
    rightAction?: { label: string; onAction: () => void };
  }) => (
    <>
      {children}
      {rightAction ? (
        <button onClick={rightAction.onAction}>{rightAction.label}</button>
      ) : null}
    </>
  ),
}));

const milk = { id: 1, name: "Milk", isChecked: false, category: "dairy" };
const eggs = { id: 2, name: "Eggs", isChecked: true, category: "dairy" };
const receipt = "r".repeat(64);

/** A promise the test settles by hand, returned from a mutateAsync mock. */
function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Make the next call to a mutateAsync mock return a promise the test settles. */
function nextCall(mock: ReturnType<typeof vi.fn>) {
  const d = deferred();
  mock.mockReturnValueOnce(d.promise);
  return {
    resolve: (v: unknown) => act(async () => d.resolve(v)),
    reject: (e: unknown) => act(async () => d.reject(e)),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  listItems.value = [milk, eggs];
  pantry.on = false;
});

describe("GroceryListScreen — swipe to remove", () => {
  it("removes the item and offers an untimed Undo", async () => {
    const announceSpy = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    renderComponent(<GroceryListScreen />);

    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    expect(mocks.remove).toHaveBeenCalledWith({ listId: 1, itemId: 1 });

    await remove.resolve({ items: [milk], receipt });
    expect(screen.getByText("Removed Milk")).toBeTruthy();
    expect(announceSpy).toHaveBeenCalledWith(
      "Milk removed. Undo is available.",
    );
    announceSpy.mockRestore();
  });

  it("on Android leaves the announcement to the Undo bar's live region", async () => {
    const announceSpy = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    const os = Platform.OS;
    Platform.OS = "android";
    try {
      renderComponent(<GroceryListScreen />);
      const remove = nextCall(mocks.remove);
      fireEvent.click(screen.getAllByText("Remove")[0]);
      await remove.resolve({ items: [milk], receipt });
      expect(screen.getByText("Removed Milk")).toBeTruthy();
      expect(announceSpy).not.toHaveBeenCalled();
    } finally {
      Platform.OS = os;
      announceSpy.mockRestore();
    }
  });

  it("Undo sends the removed row back and closes the bar", async () => {
    renderComponent(<GroceryListScreen />);
    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await remove.resolve({ items: [milk], receipt });

    const restore = nextCall(mocks.restore);
    fireEvent.click(screen.getByLabelText("Undo: Removed Milk"));
    expect(mocks.restore).toHaveBeenCalledWith({
      listId: 1,
      items: [milk],
      receipt,
    });

    await restore.resolve({ items: [milk], skipped: 0 });
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("the next action on the list closes the Undo bar", async () => {
    renderComponent(<GroceryListScreen />);
    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await remove.resolve({ items: [milk], receipt });

    fireEvent.click(screen.getByLabelText("Eggs"));
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("says so when the remove fails", async () => {
    renderComponent(<GroceryListScreen />);
    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await remove.reject(new Error("offline"));
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Couldn't remove Milk. Please try again.",
    );
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("a failed remove still says so when a second remove started after it", async () => {
    renderComponent(<GroceryListScreen />);
    const first = nextCall(mocks.remove);
    const second = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    fireEvent.click(screen.getAllByText("Remove")[1]);

    await first.reject(new Error("offline"));
    await second.resolve({ items: [eggs], receipt });
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Couldn't remove Milk. Please try again.",
    );
    expect(screen.getByText("Removed Eggs")).toBeTruthy();
  });

  it("a slow Undo doesn't close the bar of a removal made after it", async () => {
    renderComponent(<GroceryListScreen />);
    const removeMilk = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await removeMilk.resolve({ items: [milk], receipt });

    const restore = nextCall(mocks.restore);
    fireEvent.click(screen.getByLabelText("Undo: Removed Milk"));
    const removeEggs = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[1]);
    await removeEggs.resolve({ items: [eggs], receipt });
    await restore.resolve({ items: [milk], skipped: 0 });

    expect(screen.getByText("Removed Eggs")).toBeTruthy();
  });

  it("a remove that answers after the next action opens no Undo bar", async () => {
    renderComponent(<GroceryListScreen />);
    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    fireEvent.click(screen.getByLabelText("Eggs"));
    await remove.resolve({ items: [milk], receipt });
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("a removal closes the pantry prompt, so Undo doesn't bring it back", async () => {
    pantry.on = true;
    renderComponent(<GroceryListScreen />);
    fireEvent.click(screen.getByLabelText("Milk"));
    act(() => {
      mocks.toggle.mock.calls.at(-1)?.[1]?.onSuccess?.();
    });
    expect(screen.getByText(/Add Milk to pantry\?/)).toBeTruthy();

    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[1]);
    await remove.resolve({ items: [eggs], receipt });
    const restore = nextCall(mocks.restore);
    fireEvent.click(screen.getByLabelText("Undo: Removed Eggs"));
    await restore.resolve({ items: [eggs], skipped: 0 });

    expect(screen.queryByText(/Add Milk to pantry\?/)).toBeNull();
  });

  it("says so when Undo fails, and keeps the bar", async () => {
    renderComponent(<GroceryListScreen />);
    const remove = nextCall(mocks.remove);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    await remove.resolve({ items: [milk], receipt });

    const restore = nextCall(mocks.restore);
    fireEvent.click(screen.getByLabelText("Undo: Removed Milk"));
    await restore.reject(new Error("offline"));
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Couldn't put it back. Please try again.",
    );
    expect(screen.getByText("Removed Milk")).toBeTruthy();
  });
});

describe("GroceryListScreen — ⋯ menu", () => {
  type AlertButton = { text: string; onPress?: () => void };
  const buttons = (spy: ReturnType<typeof vi.spyOn>, call = -1) =>
    (spy.mock.calls.at(call)?.[2] ?? []) as AlertButton[];

  it("Clear ticked items clears at once and offers Undo", async () => {
    const alertSpy = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("List options"));
    const clearTicked = buttons(alertSpy).find(
      (b) => b.text === "Clear ticked items",
    );
    const clear = nextCall(mocks.clear);
    act(() => clearTicked?.onPress?.());
    expect(mocks.clear).toHaveBeenCalledWith({ listId: 1, which: "checked" });

    await clear.resolve({ items: [eggs], receipt });
    expect(screen.getByText("Cleared 1 ticked item")).toBeTruthy();
    alertSpy.mockRestore();
  });

  it("Clear all items asks first, then clears with no Undo", async () => {
    const alertSpy = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("List options"));
    act(() =>
      buttons(alertSpy)
        .find((b) => b.text === "Clear all items…")
        ?.onPress?.(),
    );
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(alertSpy.mock.calls.at(-1)?.[0]).toBe("Clear all items?");

    const clear = nextCall(mocks.clear);
    act(() =>
      buttons(alertSpy)
        .find((b) => b.text === "Clear all")
        ?.onPress?.(),
    );
    expect(mocks.clear).toHaveBeenCalledWith({ listId: 1, which: "all" });
    await clear.resolve({ items: [milk, eggs], receipt });
    expect(screen.queryByText(/Undo/)).toBeNull();
    alertSpy.mockRestore();
  });

  it("has no options button on an empty list", () => {
    listItems.value = [];
    renderComponent(<GroceryListScreen />);
    expect(screen.queryByLabelText("List options")).toBeNull();
  });

  it("leaves out Clear ticked items when nothing is ticked", () => {
    listItems.value = [milk];
    const alertSpy = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("List options"));
    expect(buttons(alertSpy).map((b) => b.text)).not.toContain(
      "Clear ticked items",
    );
    alertSpy.mockRestore();
  });
});
