// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import GroceryListScreen from "../GroceryListScreen";

const toggleOptions = vi.hoisted(() => ({
  value: undefined as { onFailed?: () => void } | undefined,
}));
const mockToastError = vi.hoisted(() => vi.fn());
const { mockToggle, mockUpdate, mockSelection, mockNotification, listItems } =
  vi.hoisted(() => ({
    mockToggle: vi.fn(),
    mockUpdate: vi.fn(),
    mockSelection: vi.fn(),
    mockNotification: vi.fn(),
    listItems: {
      value: [] as {
        id: number;
        name: string;
        isChecked: boolean;
        category: string;
        quantity?: string | null;
        unit?: string | null;
        count?: number;
      }[],
    },
  }));

vi.mock("@/hooks/useGroceryList", () => ({
  groceryListKey: (id: number) => ["/api/meal-plan/grocery-lists", id],
  useGroceryListDetail: () => ({
    data: { id: 1, title: "Weekly shop", items: listItems.value },
    isLoading: false,
    isError: false,
    error: null,
    isRefetching: false,
    refetch: vi.fn(),
  }),
  useToggleGroceryItem: (options?: { onFailed?: () => void }) => {
    toggleOptions.value = options;
    return { mutate: mockToggle };
  },
  useUpdateGroceryItemAmount: () => ({ mutate: mockUpdate }),
  useAddManualGroceryItem: () => ({ mutate: vi.fn(), isPending: false }),
  useAddGroceryItemToPantry: () => ({ mutate: vi.fn() }),
  useRemoveGroceryItem: () => ({ mutateAsync: vi.fn() }),
  useClearGroceryItems: () => ({ mutateAsync: vi.fn() }),
  useRestoreGroceryItems: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/context/ToastContext", () => ({
  ModalToastHost: () => null,
  useToast: () => ({ error: mockToastError, success: vi.fn(), info: vi.fn() }),
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    impact: vi.fn(),
    selection: mockSelection,
    notification: mockNotification,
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

vi.mock("@/components/SwipeableRow", () => ({
  SwipeableRow: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  listItems.value = [];
});

// The add box sits in the list footer, which the SectionList test mock does
// not draw; its logic is covered in grocery-add-utils.test.ts.
describe("GroceryListScreen — amounts", () => {
  it("writes a row's amount the shared way, in sight and in its label", () => {
    listItems.value = [
      {
        id: 1,
        name: "Tomatoes",
        isChecked: false,
        category: "produce",
        quantity: "3.00",
        unit: "can",
      },
    ];
    renderComponent(<GroceryListScreen />);
    expect(screen.getByText("3 cans")).toBeTruthy();
    expect(screen.getByLabelText("Tomatoes, 3 cans")).toBeTruthy();
  });
});

it("says when a tick wasn't saved", () => {
  listItems.value = [
    { id: 1, name: "Salt", isChecked: false, category: "other" },
  ];
  renderComponent(<GroceryListScreen />);
  toggleOptions.value?.onFailed?.();
  expect(mockToastError).toHaveBeenCalledWith(
    "Couldn't update the list. Try again.",
  );
});

describe("GroceryListScreen — − / + and the Amount picker", () => {
  const milk = {
    id: 1,
    name: "Milk",
    isChecked: false,
    category: "dairy",
    quantity: "2.00",
    unit: "L",
    count: 1,
  };

  it("+ on a measured size adds a pack and says the new amount", () => {
    listItems.value = [milk];
    const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("More Milk"));

    expect(mockUpdate).toHaveBeenCalledWith({
      listId: 1,
      itemId: 1,
      quantity: 2,
      unit: "L",
      count: 2,
    });
    expect(announce).toHaveBeenCalledWith("Milk, 2 times 2 L");
    // (Whether the tap also ticks the row can't be seen here: the test
    // mock's click bubbles to the row, where RN gives the touch to the
    // innermost Pressable only.)
  });

  it("− on a counted unit takes one off, and stops at 1", () => {
    listItems.value = [
      { ...milk, id: 2, name: "Tomatoes", quantity: "3.00", unit: "can" },
      { ...milk, id: 3 },
    ];
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("Less Tomatoes"));
    expect(mockUpdate).toHaveBeenCalledWith({
      listId: 1,
      itemId: 2,
      quantity: 2,
      unit: "can",
      count: 1,
    });

    mockUpdate.mockClear();
    const lessMilk = screen.getByLabelText("Less Milk");
    // Reported disabled, but still takes the touch so it can't fall through
    // to the row and tick it.
    expect(lessMilk.getAttribute("aria-disabled")).toBe("true");
    expect(lessMilk.hasAttribute("disabled")).toBe(false);
    fireEvent.click(lessMilk);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("+ stops at the largest amount the list can hold", () => {
    listItems.value = [{ ...milk, count: 9999 }];
    renderComponent(<GroceryListScreen />);
    const more = screen.getByLabelText("More Milk");
    expect(more.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(more);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("an item with no amount offers the picker, and a pick is remembered", () => {
    listItems.value = [
      {
        id: 4,
        name: "Bob's Red Sauce",
        isChecked: false,
        category: "other",
        quantity: null,
        unit: null,
        count: 1,
      },
    ];
    renderComponent(<GroceryListScreen />);
    expect(screen.queryByLabelText("More Bob's Red Sauce")).toBeNull();

    fireEvent.click(screen.getByLabelText("Set amount for Bob's Red Sauce"));
    fireEvent.click(screen.getByText("1 jar"));

    expect(mockUpdate).toHaveBeenCalledWith({
      listId: 1,
      itemId: 4,
      quantity: 1,
      unit: "jar",
      count: 1,
      remember: true,
    });
  });

  it("tapping an amount opens the same picker, which reads a typed amount", () => {
    listItems.value = [milk];
    renderComponent(<GroceryListScreen />);

    fireEvent.click(screen.getByLabelText("Change amount for Milk, 2 L"));
    fireEvent.click(screen.getByText("Type an amount…"));
    const input = screen.getByLabelText("Amount");

    fireEvent.change(input, { target: { value: "banana" } });
    fireEvent.click(screen.getByLabelText("Use this amount"));
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("Try an amount like 500 g or 2 jars")).toBeTruthy();

    fireEvent.change(input, { target: { value: "500g x2" } });
    fireEvent.click(screen.getByLabelText("Use this amount"));
    expect(mockUpdate).toHaveBeenCalledWith({
      listId: 1,
      itemId: 1,
      quantity: 500,
      unit: "g",
      count: 2,
      remember: true,
    });
  });
});
