// @vitest-environment jsdom
import React from "react";
import { Keyboard } from "react-native";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachDrawer } from "../CoachDrawer";

const mockUnread = vi.hoisted(() => ({ recipe: false }));
vi.mock("@/hooks/useGeneratedRecipeNotices", () => ({
  useHasUnreadGeneratedRecipe: () => mockUnread.recipe,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const { focus } = vi.hoisted(() => ({ focus: vi.fn() }));
vi.mock("@/lib/a11y-focus", () => ({ focusForScreenReader: focus }));
// The test animation never finishes on its own; here it finishes at once,
// so the slide-out's unmount (when focus goes back) can be seen.
vi.mock("@/components/kit/motion", async (orig) => ({
  ...(await orig<typeof import("@/components/kit/motion")>()),
  kitAnimate: (
    target: number,
    _name: string,
    _reduced: boolean,
    done?: (finished: boolean) => void,
  ) => {
    done?.(true);
    return target;
  },
}));

describe("CoachDrawer", () => {
  beforeEach(() => {
    focus.mockClear();
    mockUnread.recipe = false;
  });

  it("moves the screen reader into the menu on opening, and back on closing", () => {
    const back = { current: null };
    const { rerender } = renderComponent(
      <CoachDrawer
        open={false}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        returnFocusRef={back}
      />,
    );
    expect(focus).not.toHaveBeenCalled();
    rerender(
      <CoachDrawer
        open
        onClose={vi.fn()}
        onSelect={vi.fn()}
        returnFocusRef={back}
      />,
    );
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus.mock.calls[0][0].current).toBe(screen.getByRole("header"));
    rerender(
      <CoachDrawer
        open={false}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        returnFocusRef={back}
      />,
    );
    expect(focus).toHaveBeenLastCalledWith(back);
  });

  it("puts the keyboard away on opening, so it can't cover the rows", () => {
    const dismiss = vi.spyOn(Keyboard, "dismiss");
    const { rerender } = renderComponent(
      <CoachDrawer open={false} onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(dismiss).not.toHaveBeenCalled();
    rerender(<CoachDrawer open onClose={vi.fn()} onSelect={vi.fn()} />);
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });

  it("draws nothing while shut", () => {
    renderComponent(
      <CoachDrawer open={false} onClose={vi.fn()} onSelect={vi.fn()} />,
    );
    expect(screen.queryByLabelText("Today")).toBeNull();
  });

  it("lists every area as a labelled button and reports the pick", () => {
    const onSelect = vi.fn();
    renderComponent(<CoachDrawer open onClose={vi.fn()} onSelect={onSelect} />);
    for (const label of ["Today", "Recipes", "Plan", "Grocery", "Settings"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    fireEvent.click(screen.getByLabelText("Grocery"));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ key: "grocery" }),
    );
  });

  it("sets You and Settings apart, below the areas", () => {
    renderComponent(<CoachDrawer open onClose={vi.fn()} onSelect={vi.fn()} />);
    const divider = screen.getByTestId("drawer-divider");
    const after = (label: string) =>
      !!(
        divider.compareDocumentPosition(screen.getByLabelText(label)) &
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    expect(after("Side chats")).toBe(false);
    expect(after("Progress")).toBe(false);
    expect(after("You")).toBe(true);
    expect(after("Settings")).toBe(true);
  });

  it("closes from the dimmed backdrop", () => {
    const onClose = vi.fn();
    renderComponent(<CoachDrawer open onClose={onClose} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Close the menu"));
    expect(onClose).toHaveBeenCalled();
  });

  // Saved items, where a finished recipe lands, is under You.
  it("marks You, and says so, while a generated recipe is unopened", () => {
    const menu = <CoachDrawer open onClose={vi.fn()} onSelect={vi.fn()} />;
    const { unmount } = renderComponent(menu);
    expect(screen.queryByTestId("drawer-dot-you")).toBeNull();
    unmount();

    mockUnread.recipe = true;
    renderComponent(menu);
    expect(screen.getByTestId("drawer-dot-you")).toBeTruthy();
    expect(screen.getByLabelText("You, new recipe")).toBeTruthy();
    expect(screen.getByLabelText("Settings")).toBeTruthy();
  });
});
