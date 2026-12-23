// @vitest-environment jsdom
// A row is one stop for a screen reader, so the bin inside it can't be
// reached: the row itself offers "Delete" as an action.
import React from "react";
import { act } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import GroceryListsScreen from "../GroceryListsScreen";

const { rows, confirm, remove } = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  confirm: vi.fn(),
  remove: vi.fn(),
}));

// jsdom drops accessibility actions, so the row's props are read here.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const Real = actual.Pressable as React.ComponentType<Record<string, unknown>>;
  return {
    ...actual,
    Pressable: (props: Record<string, unknown>) => {
      rows.push(props);
      return <Real {...props} />;
    },
  };
});
vi.mock("@react-native-community/datetimepicker", () => ({
  default: () => null,
  DateTimePickerAndroid: { open: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/hooks/useGroceryList", () => ({
  useGroceryLists: () => ({
    data: [
      {
        id: 9,
        title: "Party",
        dateRangeStart: "2026-12-23",
        dateRangeEnd: "2026-12-29",
      },
    ],
    isLoading: false,
    isError: false,
    refetch: () => {},
  }),
  useCreateGroceryList: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteGroceryList: () => ({ mutate: remove }),
}));
vi.mock("@/components/ConfirmationModal", () => ({
  useConfirmationModal: () => ({ confirm, ConfirmationModal: () => null }),
}));
vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({ streakUnlocks: [] }),
}));
vi.mock("@/hooks/useSafeTabBarHeight", () => ({
  useSafeTabBarHeight: () => 0,
}));
vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: vi.fn(), setOptions: vi.fn() }),
  useRoute: () => ({ name: "GroceryLists", params: undefined }),
  usePreventRemove: () => {},
  useIsFocused: () => true,
}));

it("lets a screen reader delete a list, after asking", () => {
  renderComponent(<GroceryListsScreen />);
  const row = rows.find((props) => props.accessibilityLabel === "Party")!;
  expect(row.accessibilityActions).toEqual([
    { name: "delete", label: "Delete Party" },
  ]);
  const act_ = row.onAccessibilityAction as (event: unknown) => void;
  act(() => act_({ nativeEvent: { actionName: "delete" } }));
  expect(remove).not.toHaveBeenCalled();
  act(() => {
    confirm.mock.calls[0]![0].onConfirm();
  });
  expect(remove).toHaveBeenCalledWith(9);
});
