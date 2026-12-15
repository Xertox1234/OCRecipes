// @vitest-environment jsdom
import React from "react";
import { AccessibilityInfo, Alert } from "react-native";
import { screen, fireEvent, act } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import GroceryListScreen from "../GroceryListScreen";

type Row = {
  id: number;
  name: string;
  isChecked: boolean;
  category: string;
};

const { mocks, listItems } = vi.hoisted(() => ({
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
  useRemoveGroceryItem: () => ({ mutate: mocks.remove }),
  useClearGroceryItems: () => ({ mutate: mocks.clear }),
  useRestoreGroceryItems: () => ({ mutate: mocks.restore, isPending: false }),
}));

vi.mock("@/context/ToastContext", () => ({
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
  usePremiumContext: () => ({ features: { pantryTracking: false } }),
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

/** Options passed with the last call to a mutate mock. */
function lastOptions(mock: ReturnType<typeof vi.fn>) {
  return mock.mock.calls.at(-1)?.[1] as {
    onSuccess?: (data: unknown) => void;
    onError?: (err: unknown) => void;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  listItems.value = [milk, eggs];
});

describe("GroceryListScreen — swipe to remove", () => {
  it("removes the item and offers an untimed Undo", () => {
    const announceSpy = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getAllByText("Remove")[0]);
    expect(mocks.remove).toHaveBeenCalledWith(
      { listId: 1, itemId: 1 },
      expect.any(Object),
    );

    act(() => lastOptions(mocks.remove).onSuccess?.(milk));
    expect(screen.getByText("Removed Milk")).toBeTruthy();
    expect(announceSpy).toHaveBeenCalledWith(
      "Milk removed. Undo is available.",
    );
    announceSpy.mockRestore();
  });

  it("Undo sends the removed row back and closes the bar", () => {
    renderComponent(<GroceryListScreen />);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    act(() => lastOptions(mocks.remove).onSuccess?.(milk));

    fireEvent.click(screen.getByLabelText("Undo: Removed Milk"));
    expect(mocks.restore).toHaveBeenCalledWith(
      { listId: 1, items: [milk] },
      expect.any(Object),
    );

    act(() =>
      lastOptions(mocks.restore).onSuccess?.({ items: [milk], skipped: 0 }),
    );
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("the next action on the list closes the Undo bar", () => {
    renderComponent(<GroceryListScreen />);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    act(() => lastOptions(mocks.remove).onSuccess?.(milk));

    fireEvent.click(screen.getByLabelText("Eggs"));
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("says so when the remove fails", () => {
    renderComponent(<GroceryListScreen />);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    act(() => lastOptions(mocks.remove).onError?.(new Error("offline")));
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Couldn't remove Milk. Please try again.",
    );
    expect(screen.queryByText("Removed Milk")).toBeNull();
  });

  it("says so when Undo fails, and keeps the bar", () => {
    renderComponent(<GroceryListScreen />);
    fireEvent.click(screen.getAllByText("Remove")[0]);
    act(() => lastOptions(mocks.remove).onSuccess?.(milk));
    fireEvent.click(screen.getByLabelText("Undo: Removed Milk"));
    act(() => lastOptions(mocks.restore).onError?.(new Error("offline")));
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

  it("Clear ticked items clears at once and offers Undo", () => {
    const alertSpy = vi.spyOn(Alert, "alert").mockImplementation(() => {});
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("List options"));
    const clearTicked = buttons(alertSpy).find(
      (b) => b.text === "Clear ticked items",
    );
    act(() => clearTicked?.onPress?.());
    expect(mocks.clear).toHaveBeenCalledWith(
      { listId: 1, which: "checked" },
      expect.any(Object),
    );

    act(() => lastOptions(mocks.clear).onSuccess?.({ items: [eggs] }));
    expect(screen.getByText("Cleared 1 ticked item")).toBeTruthy();
    alertSpy.mockRestore();
  });

  it("Clear all items asks first, then clears with no Undo", () => {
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

    act(() =>
      buttons(alertSpy)
        .find((b) => b.text === "Clear all")
        ?.onPress?.(),
    );
    expect(mocks.clear).toHaveBeenCalledWith(
      { listId: 1, which: "all" },
      expect.any(Object),
    );
    act(() => lastOptions(mocks.clear).onSuccess?.({ items: [milk, eggs] }));
    expect(screen.queryByText(/Undo/)).toBeNull();
    alertSpy.mockRestore();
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
