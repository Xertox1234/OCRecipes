// @vitest-environment jsdom
import React from "react";
import { screen, fireEvent } from "@testing-library/react";
import { renderComponent } from "../../../test/utils/render-component";
import { ScanFAB } from "../ScanFAB";

const mockNavigate = vi.fn();

// The real shape: ScanFAB sits beside the tab navigator, so it reads the ROOT
// state, with the tabs nested under Main. `tabs` is absent until the tab
// navigator has reported its state, as at app start. Mutable, so a test can
// move the user without unmounting the component.
interface TabsState {
  index?: number;
  routes: { name: string }[];
}
const { navState } = vi.hoisted(() => ({
  navState: { tabs: undefined as TabsState | undefined },
}));
const TAB_ROUTES = ["HomeTab", "MealPlanTab", "CoachTab", "ProfileTab"].map(
  (name) => ({ name }),
);
const onTab = (name: string): TabsState => ({
  index: TAB_ROUTES.findIndex((r) => r.name === name),
  routes: TAB_ROUTES,
});

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useNavigationState: (selector: (state: unknown) => unknown) =>
    selector({
      index: 0,
      routes: [{ key: "Main", name: "Main", state: navState.tabs }],
    }),
}));

describe("ScanFAB", () => {
  const onOpen = vi.fn();
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    navState.tabs = onTab("HomeTab");
  });

  it("renders", () => {
    renderComponent(
      <ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />,
    );
    expect(screen.getByRole("button")).toBeDefined();
  });

  it("has correct accessibility label when closed", () => {
    renderComponent(
      <ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />,
    );
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Open scan menu",
    );
  });

  it("has correct accessibility label when open", () => {
    renderComponent(
      <ScanFAB menuOpen={true} onOpen={onOpen} onClose={onClose} />,
    );
    // Scoped by name: menuOpen renders SpeedDial's own action buttons too.
    expect(
      screen
        .getByRole("button", { name: "Close scan menu" })
        .getAttribute("aria-label"),
    ).toBe("Close scan menu");
  });

  it("calls onOpen (not navigate) on press when the menu is closed", () => {
    renderComponent(
      <ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button"));
    // FAB opens a menu instead of navigating directly
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("calls onClose on press when the menu is open", () => {
    renderComponent(
      <ScanFAB menuOpen={true} onOpen={onOpen} onClose={onClose} />,
    );
    // Scoped by name: menuOpen renders SpeedDial's own action buttons too.
    fireEvent.click(screen.getByRole("button", { name: "Close scan menu" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays off the Coach, where the app opens, before and after the tabs report in", () => {
    navState.tabs = undefined;
    const { rerender } = renderComponent(
      <ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    navState.tabs = onTab("CoachTab");
    rerender(<ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows when a link starts the app on Home (its state has no index yet)", () => {
    navState.tabs = { routes: [{ name: "HomeTab" }] };
    renderComponent(
      <ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />,
    );
    expect(screen.getByRole("button")).toBeDefined();
  });

  it("closes the menu when navigation moves off the root screen while it's still open", () => {
    // Regression guard: menuOpen lives in MainTabNavigator, which does NOT
    // unmount with the FAB — `isOnHome` going false only makes ScanFAB
    // `return null`, it does not unmount it (a deep link into a nested
    // screen, e.g. CoachTab > Chat, can trigger this while the menu is
    // still open, bypassing SpeedDial's own close-then-navigate handlers).
    // Without this reset, an orphaned menuOpen: true would leave every tab +
    // the tab bar permanently hidden from the Android a11y tree with no
    // FAB/SpeedDial left to close it.
    const { rerender } = renderComponent(
      <ScanFAB menuOpen={true} onOpen={onOpen} onClose={onClose} />,
    );
    expect(onClose).not.toHaveBeenCalled();

    navState.tabs = onTab("CoachTab");
    rerender(<ScanFAB menuOpen={true} onOpen={onOpen} onClose={onClose} />);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders plus icon", () => {
    renderComponent(
      <ScanFAB menuOpen={false} onOpen={onOpen} onClose={onClose} />,
    );
    expect(screen.getByText("plus")).toBeDefined();
  });
});
