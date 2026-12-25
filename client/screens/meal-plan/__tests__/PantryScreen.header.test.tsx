// @vitest-environment jsdom
//
// Regression guard for the header/focus-trap contract added in PR #981
// (todos/archive/P2-2026-09-14-confirmation-modal-navigator-header-escapes-talkback-trap.md).
//
// PantryScreen carries the SAME two-branch header effect as
// GroceryListsScreen, with the same three-state requirement:
//
//   route "Pantry" (every stack today) -> plain boolean `!isOpen`
//   any other route name (fallback; was the root modal "PantryModal",
//   removed 2026-10-01)               -> three-state `isOpen ? false : undefined`
//
// See GroceryListsScreen.header.test.tsx for why `undefined` (not `false`, and
// not an omitted key) is the required closed-state value on the modal route:
// a plain `!isOpen` yields `true`, which makes react-native-screens skip its
// native-icon-nulling branch and draw the system back arrow ALONGSIDE the
// custom close "X".
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { renderComponent } from "../../../../test/utils/render-component";
import { renderKeyboardAwareScroll } from "@/components/KeyboardAwareScrollViewCompat";
import PantryScreen from "../PantryScreen";

const nav = vi.hoisted(() => ({
  setOptions: vi.fn(),
  routeName: "Pantry",
  isOpen: false,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: vi.fn(),
    goBack: vi.fn(),
    setOptions: nav.setOptions,
  }),
  useRoute: () => ({ name: nav.routeName, params: undefined }),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock("@/components/ConfirmationModal", () => ({
  useConfirmationModal: () => ({
    confirm: vi.fn(),
    ConfirmationModal: () => null,
    behindContentA11yProps: {},
    isOpen: nav.isOpen,
  }),
}));

vi.mock("@/hooks/usePantry", () => ({
  usePantryItems: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: () => {},
  }),
  useCreatePantryItem: () => ({ mutate: vi.fn(), isPending: false }),
  useDeletePantryItem: () => ({ mutate: vi.fn() }),
}));

const list = vi.hoisted(() => ({
  renderScrollComponent: undefined as unknown,
}));
// The shared SectionList mock drops ListHeaderComponent, where the Scan
// Receipt button and its tip live, and ListEmptyComponent; render both here.
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const SectionList = ({
    ListHeaderComponent,
    ListEmptyComponent,
    renderScrollComponent,
  }: {
    ListHeaderComponent?: React.ReactNode;
    ListEmptyComponent?: React.ReactNode;
    renderScrollComponent?: unknown;
  }) => {
    list.renderScrollComponent = renderScrollComponent;
    return React.createElement(
      "div",
      null,
      ListHeaderComponent ?? null,
      ListEmptyComponent ?? null,
    );
  };
  // Absent from the shared mock; a bare module mock must name it.
  const RefreshControl = () => null;
  return { ...actual, SectionList, RefreshControl };
});

const plan = vi.hoisted(() => ({
  receiptScanner: false,
  pantryTracking: true,
  resolved: true,
  statusError: false,
  refreshSubscription: vi.fn(),
}));
vi.mock("@/context/PremiumContext", () => ({
  usePremiumContext: () => ({
    features: {
      pantryTracking: plan.pantryTracking,
      receiptScanner: plan.receiptScanner,
    },
    isPremiumResolved: plan.resolved,
    isPremiumStatusError: plan.statusError,
    refreshSubscription: plan.refreshSubscription,
  }),
}));
vi.mock("@/hooks/useFeatureTip", () => ({
  // Visible exactly when the screen says it is eligible (seen/used rules are
  // tested in useFeatureTip.test.ts).
  useFeatureTip: (_id: string, opts: { eligible: boolean }) => ({
    visible: opts.eligible,
    dismiss: vi.fn(),
  }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ error: vi.fn(), success: vi.fn(), show: vi.fn() }),
}));

vi.mock("@/hooks/useFromHomeBackRedirect", () => ({
  useFromHomeBackRedirect: () => {},
}));

vi.mock("@/hooks/useHeaderContentInset", () => ({
  useHeaderContentInset: () => 0,
}));

// PantryScreen imports UpgradeModal, which pulls in client/lib/iap/index.ts and
// its CommonJS `require("./mock-iap")` — unresolvable under Vitest. Neutralizing
// the component keeps the header contract in scope; same shape as the existing
// mocks in MealPlanHomeScreen.test.tsx, SettingsScreen.test.tsx and
// ScanScreen.test.tsx. GroceryListsScreen needs no equivalent: it never imports
// this graph.
vi.mock("@/components/UpgradeModal", () => ({
  UpgradeModal: () => null,
}));

type HeaderOptions = {
  headerBackVisible?: boolean;
  headerLeft?: () => React.ReactElement | null;
};

/** The most recent options object the screen registered via setOptions. */
function lastOptions(): HeaderOptions {
  const call = nav.setOptions.mock.calls.at(-1);
  expect(call, "screen never called navigation.setOptions").toBeDefined();
  return call![0] as HeaderOptions;
}

function renderOn(routeName: string, isOpen: boolean) {
  nav.routeName = routeName;
  nav.isOpen = isOpen;
  nav.setOptions.mockClear();
  renderComponent(<PantryScreen />);
}

describe("PantryScreen -- the add field", () => {
  it("scrolls clear of the keyboard", () => {
    renderOn("Pantry", false);
    expect(list.renderScrollComponent).toBe(renderKeyboardAwareScroll);
  });
});

describe("PantryScreen -- MealPlanStack route (no custom headerLeft)", () => {
  it("leaves the native back button visible while the sheet is closed", () => {
    renderOn("Pantry", false);
    expect(lastOptions().headerBackVisible).toBe(true);
  });

  it("hides the native back button while the sheet is open", () => {
    renderOn("Pantry", true);
    expect(lastOptions().headerBackVisible).toBe(false);
  });
});

describe("PantryScreen -- RootStack modal route (custom close-X headerLeft)", () => {
  it("defers to the navigator with undefined -- never true -- while the sheet is closed", () => {
    renderOn("PantryModal", false);
    const options = lastOptions();

    expect(options.headerBackVisible).toBeUndefined();
    expect(
      "headerBackVisible" in options,
      "the key must be present-but-undefined, not omitted",
    ).toBe(true);
    expect(options.headerBackVisible).not.toBe(true);
  });

  it("registers a custom close control while the sheet is closed", () => {
    renderOn("PantryModal", false);
    expect(lastOptions().headerLeft).toBeTypeOf("function");
  });

  it("hides the native back button and empties headerLeft while the sheet is open", () => {
    renderOn("PantryModal", true);
    const options = lastOptions();

    expect(options.headerBackVisible).toBe(false);
    expect(options.headerLeft).toBeTypeOf("function");
    expect(options.headerLeft!()).toBeNull();
  });
});

describe("PantryScreen -- receipt tip", () => {
  afterEach(() => {
    plan.receiptScanner = false;
  });

  it("shows the receipt tip to Pro users", () => {
    plan.receiptScanner = true;
    renderOn("Pantry", false);
    expect(
      screen.getByText("Add a whole shop from the receipt."),
    ).toBeDefined();
  });

  it("does not show the receipt tip to free users", () => {
    renderOn("Pantry", false);
    expect(screen.queryByText("Add a whole shop from the receipt.")).toBeNull();
  });
});

// Free has the pantry but not the receipt scan, which is an AI call.
describe("PantryScreen -- empty pantry", () => {
  afterEach(() => {
    plan.receiptScanner = false;
  });

  it("offers a free user adding by hand, not a receipt scan", () => {
    renderOn("Pantry", false);
    expect(screen.getByText("Your pantry is empty")).toBeDefined();
    expect(screen.getByLabelText("Add an Item")).toBeDefined();
    expect(screen.queryByText(/receipt/i)).toBeNull();
  });

  it("offers a Pro user the receipt scan first", () => {
    plan.receiptScanner = true;
    renderOn("Pantry", false);
    expect(screen.getByLabelText("Scan a Receipt")).toBeDefined();
    expect(screen.getByLabelText("or add items manually")).toBeDefined();
  });
});

// Owner ruling 2026-11-02: unknown premium status is neutral. The features
// fall back to the free tier while the plan is unknown, so the paywall must
// wait for a resolved status; a failed check offers a retry instead.
describe("PantryScreen -- premium gate", () => {
  afterEach(() => {
    plan.pantryTracking = true;
    plan.resolved = true;
    plan.statusError = false;
    plan.refreshSubscription.mockClear();
  });

  it("shows the upgrade wall to a user known to be free", () => {
    plan.pantryTracking = false;
    renderOn("Pantry", false);
    expect(screen.getByLabelText("Upgrade to premium")).toBeDefined();
  });

  it("shows a retry state, not the upgrade wall, when the plan check failed", () => {
    plan.pantryTracking = false;
    plan.resolved = false;
    plan.statusError = true;
    renderOn("Pantry", false);
    expect(screen.queryByLabelText("Upgrade to premium")).toBeNull();
    expect(screen.getByText("Couldn't check your plan")).toBeDefined();
    fireEvent.click(screen.getByText("Try Again"));
    expect(plan.refreshSubscription).toHaveBeenCalledTimes(1);
  });

  it("announces a plan check that fails while the screen is open, not on mount", () => {
    const announce = vi
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    plan.pantryTracking = false;
    plan.resolved = false;
    nav.routeName = "Pantry";
    const { rerender } = renderComponent(<PantryScreen />);
    expect(announce).not.toHaveBeenCalled();

    plan.statusError = true;
    rerender(<PantryScreen />);
    expect(announce).toHaveBeenCalledWith("Couldn't check your plan.");
    announce.mockRestore();
  });

  it("shows neither the wall nor the pantry while the plan is loading", () => {
    plan.pantryTracking = false;
    plan.resolved = false;
    renderOn("Pantry", false);
    expect(screen.queryByLabelText("Upgrade to premium")).toBeNull();
    expect(screen.queryByText("Couldn't check your plan")).toBeNull();
    expect(screen.getByRole("progressbar")).toBeDefined();
  });
});
