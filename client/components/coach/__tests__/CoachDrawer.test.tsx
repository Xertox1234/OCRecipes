// @vitest-environment jsdom
import React from "react";
import { BackHandler, Keyboard } from "react-native";
import { act, fireEvent, screen } from "@testing-library/react";
import type { SharedValue } from "react-native-reanimated";
import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import type { AccentId } from "@/constants/accents";
import { CoachDrawer as Drawer } from "../CoachDrawer";

type DrawerProps = React.ComponentProps<typeof Drawer>;
/** With the two values the screen owns, and moves its page by. */
function CoachDrawer(props: Omit<DrawerProps, "progress" | "drag">) {
  return <Drawer {...props} {...values.current} />;
}
const held = () => {
  let now = 0;
  return {
    get: () => now,
    set: (next: number) => void (now = next),
  } as unknown as SharedValue<number>;
};

interface Pan {
  hitSlop: { left: number };
  activeOffsetY?: number[];
  failOffsetY?: number[];
  onBegin: (e: object) => void;
  onActivate: (e: object) => void;
  onUpdate: (e: object) => void;
  onDeactivate: (e: object) => void;
}
const { pan, values, detent } = vi.hoisted(() => ({
  pan: { current: null as unknown },
  values: {
    current: null as unknown as Pick<DrawerProps, "progress" | "drag">,
  },
  detent: vi.fn(),
}));
vi.mock("react-native-gesture-handler", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePanGesture: (config: unknown) => (pan.current = config),
}));
// Shared values that last from one render to the next, as the real ones do.
vi.mock("react-native-reanimated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("react-native-reanimated")>();
  const { useRef } = await import("react");
  return {
    ...actual,
    useSharedValue: (init: number) => {
      const ref = useRef<unknown>(null);
      ref.current ??= actual.useSharedValue(init);
      return ref.current;
    },
  };
});

const mockUnread = vi.hoisted(() => ({ recipe: false }));
vi.mock("@/hooks/useGeneratedRecipeNotices", () => ({
  useHasUnreadGeneratedRecipe: () => mockUnread.recipe,
}));

vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: detent,
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

// A status bar, which the words start under.
const inset = vi.hoisted(() => ({ top: 40 }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ ...inset, bottom: 34, left: 0, right: 0 }),
}));

const colour = vi.hoisted(() => ({ accent: "orange" as AccentId }));
vi.mock("@/hooks/useTheme", async () => {
  const { themeFor } = await import("@/constants/accents");
  return {
    useTheme: () => ({
      theme: themeFor("light", colour.accent),
      isDark: false,
      colorScheme: "light",
    }),
  };
});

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
    inset.top = 40;
    colour.accent = "orange";
    values.current = { progress: held(), drag: held() };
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

  it("closes on Android's back and on a screen reader's escape", () => {
    const add = vi.spyOn(BackHandler, "addEventListener");
    const onClose = vi.fn();
    renderComponent(<CoachDrawer open onClose={onClose} onSelect={vi.fn()} />);
    const back = add.mock.calls.at(-1)![1] as () => boolean;
    expect(back()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    const menu = screen.getByTestId("coach-menu");
    (reactProps(menu).onAccessibilityEscape as () => void)();
    expect(onClose).toHaveBeenCalledTimes(2);
    add.mockRestore();
  });

  it("moves the page's value to open, and back when it shuts", () => {
    const props = { onClose: vi.fn(), onSelect: vi.fn() };
    const { rerender } = renderComponent(<CoachDrawer open {...props} />);
    expect(values.current.progress.get()).toBe(1);
    rerender(<CoachDrawer open={false} {...props} />);
    expect(values.current.progress.get()).toBe(0);
    expect(screen.queryByTestId("coach-menu")).toBeNull();
  });

  it("opens with nothing lit, even after shutting under a finger", () => {
    const props = { onClose: vi.fn(), onSelect: vi.fn() };
    const { rerender } = renderComponent(<CoachDrawer open {...props} />);
    const row = screen.getByLabelText("Today");
    act(() => (reactProps(row).onMouseDown as () => void)());
    expect(screen.queryByTestId("drawer-marked-Today")).not.toBeNull();
    rerender(<CoachDrawer open={false} {...props} />);
    rerender(<CoachDrawer open {...props} />);
    expect(screen.getByLabelText("Today")).toBeTruthy();
    expect(screen.queryByTestId("drawer-marked-Today")).toBeNull();
  });

  // Saved items, where a finished recipe lands, is under You.
  // There the lit word is the colour of the others, on a patch close to the grey.
  it.each([
    ["black", true],
    ["orange", false],
  ] as const)("makes a lit word heavier in %s: %s", (accent, heavier) => {
    colour.accent = accent;
    renderComponent(<CoachDrawer open onClose={vi.fn()} onSelect={vi.fn()} />);
    const word = () => screen.getByText("Today");
    const family = () => getComputedStyle(word()).fontFamily;
    const resting = family();
    act(() =>
      (reactProps(screen.getByLabelText("Today")).onMouseDown as () => void)(),
    );
    expect(family() !== resting).toBe(heavier);
  });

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

  describe("a finger run down the words", () => {
    /** Every row 50 high from 100 down; You and Settings below a 17 gap. */
    const LABELS = [
      "Search the chat",
      "Calendar",
      "Side chats",
      "Today",
      "Scan & log",
      "Recipes",
      "Plan",
      "Grocery",
      "Pantry",
      "Family",
      "Progress",
      "You",
      "Settings",
    ];
    const middle = (label: string) => {
      const i = LABELS.indexOf(label);
      return 125 + i * 50 + (i > 10 ? 17 : 0);
    };
    const layout = (el: Element, y: number, height: number) =>
      (reactProps(el).onLayout as (e: object) => void)({
        nativeEvent: { layout: { x: 0, y, width: 260, height } },
      });
    const gesture = () => pan.current as Pan;
    const at = (label: string, more: object = {}) => ({
      x: 80,
      y: middle(label),
      translationX: 0,
      translationY: 60,
      velocityX: 0,
      canceled: false,
      ...more,
    });
    /**
     * The finger comes down, then moves enough to count. Android starts
     * counting the distance only then, so the first event says 0 and 0.
     */
    const start = (label: string, by = { x: 0, y: 9 }) =>
      act(() => {
        gesture().onBegin(at(label));
        gesture().onActivate(
          at(label, {
            x: 80 + by.x,
            y: middle(label) + by.y,
            translationX: 0,
            translationY: 0,
          }),
        );
      });
    const show = ({ content = 700 } = {}) => {
      const onSelect = vi.fn();
      const onClose = vi.fn();
      const drawer = () => (
        <CoachDrawer open onClose={onClose} onSelect={onSelect} />
      );
      const { rerender } = renderComponent(drawer());
      act(() => {
        const list = screen.getByTestId("coach-menu-words");
        layout(list, 0, 800);
        (
          reactProps(list).onContentSizeChange as (w: number, h: number) => void
        )(260, content);
        for (const label of LABELS)
          layout(screen.getByLabelText(label), middle(label) - 25 - 40, 50);
      });
      detent.mockClear();
      return { onSelect, onClose, again: () => rerender(drawer()) };
    };
    const marked = () =>
      LABELS.filter(
        (label) => screen.queryByTestId(`drawer-marked-${label}`) !== null,
      );

    it("marks one word at a time, each with a tick", () => {
      show();
      start("Today");
      expect(marked()).toEqual(["Today"]);
      act(() => gesture().onUpdate(at("Today")));
      expect(detent).toHaveBeenCalledTimes(1);
      act(() => gesture().onUpdate(at("Plan")));
      expect(marked()).toEqual(["Plan"]);
      expect(marked()).toHaveLength(1);
    });

    // Split screen: the words move up, and no row is laid out again.
    it("finds the word when the room at the top changes", () => {
      const { again } = show();
      inset.top = 0;
      again();
      start("Today", { x: 0, y: -40 });
      expect(marked()).toEqual(["Today"]);
      act(() => gesture().onUpdate(at("Plan", { y: middle("Plan") - 60 })));
      expect(marked()).toEqual(["Plan"]);
    });

    // Android tells a row its press ended only when the finger lifts.
    it("takes the mark from the word the finger came down on", () => {
      show();
      const down = screen.getByLabelText("Today");
      act(() => (reactProps(down).onMouseDown as () => void)());
      expect(marked()).toEqual(["Today"]);
      start("Today");
      act(() => gesture().onUpdate(at("Plan")));
      expect(marked()).toEqual(["Plan"]);
      act(() => gesture().onUpdate(at("Plan", { y: 40 })));
      expect(marked()).toEqual([]);
    });

    it("opens the word it lets go of, once", () => {
      const { onSelect, onClose } = show();
      start("Today");
      act(() => gesture().onUpdate(at("You")));
      act(() => gesture().onDeactivate(at("You")));
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect.mock.calls[0][0].key).toBe("you");
      expect(onClose).not.toHaveBeenCalled();
      expect(marked()).toEqual([]);
    });

    it("opens nothing when let go off the words, or when the phone takes the touch", () => {
      const { onSelect } = show();
      const ends = [
        at("Today", { y: 40 }),
        at("Today", { y: 658 }),
        at("Today", { x: 400 }),
        at("Today", { canceled: true }),
      ];
      for (const end of ends) {
        start("Today");
        act(() => gesture().onUpdate(end));
        act(() => gesture().onDeactivate(end));
        expect(marked()).toEqual([]);
      }
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("opens nothing when the finger slides away to the left", () => {
      const { onSelect, onClose } = show();
      const left = at("Today", { translationX: -70 });
      start("Today");
      act(() => gesture().onUpdate(left));
      expect(marked()).toEqual([]);
      act(() => gesture().onDeactivate(left));
      expect(onSelect).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("closes on a slide to the left, and marks nothing on the way", () => {
      const { onSelect, onClose } = show();
      const slide = at("Today", { translationX: -150, translationY: 4 });
      const down = screen.getByLabelText("Today");
      act(() => (reactProps(down).onMouseDown as () => void)());
      start("Today", { x: -9, y: 2 });
      act(() => gesture().onUpdate(slide));
      expect(values.current.drag.get()).toBe(-150);
      expect(marked()).toEqual([]);
      act(() => gesture().onDeactivate(slide));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("puts the page back when the phone takes a slide to the left", () => {
      const { onClose } = show();
      const slide = at("Today", { translationX: -150, translationY: 4 });
      start("Today", { x: -9, y: 2 });
      act(() => gesture().onUpdate(slide));
      act(() => gesture().onDeactivate({ ...slide, canceled: true }));
      expect(onClose).not.toHaveBeenCalled();
      expect(values.current.drag.get()).toBe(0);
    });

    // Android's own back swipe starts there.
    it("leaves the screen's left edge alone", () => {
      show();
      expect(gesture().hitSlop.left).toBe(-24);
    });

    it("scrolls instead when the words are taller than the screen", () => {
      show({ content: 1200 });
      expect(gesture().activeOffsetY).toBeUndefined();
      expect(gesture().failOffsetY).toEqual([-12, 12]);
      expect(
        reactProps(screen.getByTestId("coach-menu-words")).scrollEnabled,
      ).toBe(true);
    });

    it("marks and opens nothing when a slide starts on words that scroll", () => {
      const { onSelect } = show({ content: 1200 });
      start("Today", { x: 9, y: 11 });
      expect(marked()).toEqual([]);
      act(() => gesture().onDeactivate(at("Today")));
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("doesn't scroll when they fit, so the run has the finger", () => {
      show();
      expect(gesture().activeOffsetY).toEqual([-8, 8]);
      expect(gesture().failOffsetY).toBeUndefined();
      expect(
        reactProps(screen.getByTestId("coach-menu-words")).scrollEnabled,
      ).toBe(false);
    });
  });
});
