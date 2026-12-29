// @vitest-environment jsdom
import React from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  Text,
  View,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { act, fireEvent, screen } from "@testing-library/react";
import * as Reanimated from "react-native-reanimated";

import { renderComponent } from "../../../../test/utils/render-component";
import { reactProps } from "../../../../test/utils/react-props";
import { clearCardMemory } from "../card-memory";
import { ExpandCard, type ExpandCardPart } from "../ExpandCard";

const { focus, device } = vi.hoisted(() => ({
  focus: vi.fn(),
  device: { fontScale: 1 },
}));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 402,
    height: 874,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));
vi.mock("@/lib/a11y-focus", () => ({ focusForScreenReader: focus }));
// Animations that finish, so what closed is taken away.
vi.mock("../motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../motion")>()),
  kitAnimate: (
    to: number,
    _name: string,
    _reduced: boolean,
    done?: (finished: boolean) => void,
  ) => {
    done?.(true);
    return to;
  },
}));

const PARTS: ExpandCardPart[] = [
  { id: "a", title: "Ingredients", count: "9", content: <Text>Lentils</Text> },
  { id: "b", title: "Steps", content: <Text>Boil</Text> },
];
type Props = React.ComponentProps<typeof ExpandCard>;
const draw = (props: Partial<Props> = {}) => {
  const all = { title: "Lemon dal", detail: "35 min", parts: PARTS, ...props };
  return { all, ...renderComponent(<ExpandCard {...all} />) };
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const isOpen = (name: string | RegExp) =>
  button(name).getAttribute("aria-expanded");
const ROW = "Lemon dal, 35 min";
/** Gives the space around `el` its height, as the phone does once drawn. */
const measure = (el: HTMLElement | null, height: number) => {
  while (el && !reactProps(el).onLayout) el = el.parentElement;
  act(() =>
    (reactProps(el as HTMLElement).onLayout as (e: object) => void)({
      nativeEvent: { layout: { height } },
    }),
  );
};

beforeEach(() => {
  focus.mockClear();
  clearCardMemory();
  device.fontScale = 1;
});

describe("ExpandCard", () => {
  it("opens its row, then one part at a time", () => {
    draw();
    expect(isOpen(ROW)).toBe("false");
    expect(screen.queryByText("Ingredients")).toBeNull();
    press(ROW);
    expect(isOpen(ROW)).toBe("true");
    expect(isOpen("Ingredients, 9")).toBe("false");
    press("Ingredients, 9");
    expect(isOpen("Ingredients, 9")).toBe("true");
    expect(screen.getByText("Lentils")).toBeDefined();
    press("Steps");
    expect(screen.queryByText("Lentils")).toBeNull();
    expect(screen.getByText("Boil")).toBeDefined();
  });

  it("is a plain row when it has no parts", () => {
    draw({ parts: [] });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByLabelText(ROW)).toBeDefined();
  });

  it("tells the chat each time it changes size", () => {
    const onOpenChange = vi.fn();
    draw({ onOpenChange });
    press(ROW);
    press("Steps");
    expect(onOpenChange).toHaveBeenCalledTimes(2);
    // What was pressed, and the space that opens with it.
    const [row, card] = onOpenChange.mock.calls[0];
    expect(row).toBe(button(ROW));
    expect(card.contains(row)).toBe(true);
    const [heading, part] = onOpenChange.mock.calls[1];
    expect(heading.getAttribute("aria-expanded")).toBe("true");
    expect(part.contains(heading)).toBe(false);
  });

  it("shows its actions open or closed when it saves nothing", () => {
    draw({ actions: <Text>Cook</Text> });
    expect(screen.getByText("Cook")).toBeDefined();
  });

  it("holds Save back until all it saves has been open, then keeps it", () => {
    draw({ actions: <Text>Save</Text>, needsSeen: ["a", "b"] });
    press(ROW);
    press("Ingredients, 9");
    expect(screen.queryByText("Save")).toBeNull();
    press("Steps");
    expect(screen.getByText("Save")).toBeDefined();
    press(ROW);
    expect(screen.getByText("Save")).toBeDefined();
  });

  it("locks what is in it, but not what is under it", () => {
    const { all, rerender } = draw({ actions: <Text>Slide</Text> });
    const box = (el: HTMLElement): (string | undefined)[] => {
      const found: (string | undefined)[] = [];
      for (
        let up: HTMLElement | null = el;
        up && up.parentElement !== document.body;
        up = up.parentElement
      ) {
        const { pointerEvents } = reactProps(up);
        if (pointerEvents) found.push(pointerEvents as string);
      }
      return found;
    };
    expect(box(button(ROW))).not.toContain("none");
    rerender(<ExpandCard {...all} locked />);
    expect(box(button(ROW))).toContain("none");
    expect(box(screen.getByText("Slide"))).not.toContain("none");
  });

  it("cuts a long title at two lines, unless all of it has to be read", () => {
    const { all, rerender } = draw();
    const lines = () => reactProps(screen.getByText("Lemon dal")).numberOfLines;
    expect(lines()).toBe(2);
    rerender(<ExpandCard {...all} wholeTitle />);
    expect(lines()).toBeUndefined();
  });

  it("takes a second line of its own making, with words to read for it", () => {
    draw({ detail: <Text>340</Text>, spoken: "Lemon dal, 340 calories" });
    expect(screen.getByText("340")).toBeDefined();
    expect(button("Lemon dal, 340 calories")).toBeDefined();
  });

  it("takes a title of its own making, with words to read for it", () => {
    draw({ title: <Text>1,170 left</Text>, spoken: "1,170 calories left" });
    // As it is: not inside the words' own style, or their two lines.
    let at: HTMLElement | null = screen.getByText("1,170 left");
    for (; at && at !== button(/left/); at = at.parentElement) {
      expect(reactProps(at).numberOfLines).toBeUndefined();
      expect(at.style.fontSize).toBe("");
    }
    expect(button("1,170 calories left")).toBeTruthy();
  });

  it("doesn't count a part as seen until it has loaded", () => {
    const parts = (state: ExpandCardPart["state"]) => [{ ...PARTS[0], state }];
    const { all, rerender } = draw({
      actions: <Text>Save</Text>,
      needsSeen: ["a"],
      start: { part: "a" },
      parts: parts("loading"),
    });
    expect(screen.queryByText("Save")).toBeNull();
    rerender(<ExpandCard {...all} parts={parts("failed")} />);
    expect(screen.queryByText("Save")).toBeNull();
    rerender(<ExpandCard {...all} parts={parts("ready")} />);
    expect(screen.getByText("Save")).toBeDefined();
  });

  it("can start open at a part, without taking the focus", () => {
    draw({ start: { part: "b" } });
    expect(isOpen("Steps")).toBe("true");
    expect(screen.getByText("Boil")).toBeDefined();
    expect(focus).not.toHaveBeenCalled();
  });

  it("says which part is open, from the start and at each press", () => {
    const onPartOpen = vi.fn();
    draw({ start: { part: "a" }, onPartOpen });
    expect(onPartOpen.mock.calls).toEqual([["a"]]);
    press("Steps");
    expect(onPartOpen.mock.calls).toEqual([["a"], ["b"]]);
    press("Steps");
    expect(onPartOpen).toHaveBeenCalledTimes(2);
  });

  it("can start at its headings, with no part open", () => {
    draw({ start: "headings" });
    expect(isOpen(ROW)).toBe("true");
    expect(isOpen("Ingredients, 9")).toBe("false");
    expect(isOpen("Steps")).toBe("false");
  });

  it("comes back as it was left, with its Save, when the chat scrolls back", () => {
    const save = {
      cardKey: "5-0",
      actions: <Text>Save</Text>,
      needsSeen: ["b"],
    };
    const { unmount } = draw(save);
    press(ROW);
    press("Steps");
    press(ROW);
    unmount();
    draw(save);
    expect(isOpen(ROW)).toBe("false");
    expect(screen.getByText("Save")).toBeDefined();
  });

  it("hands over its row, which a screen reader can land on", () => {
    const rowRef = React.createRef<ViewInstance>();
    draw({ rowRef });
    expect(rowRef.current).toBe(button(ROW));
  });

  it("puts a line above the buttons, there from the start", () => {
    draw({
      aboveActions: <Text>Not saved yet</Text>,
      actions: <Text>Save</Text>,
      needsSeen: ["b"],
    });
    expect(screen.getByText("Not saved yet")).toBeDefined();
    expect(screen.queryByText("Save")).toBeNull();
  });

  it("offers no retry when a failed part cannot be retried", () => {
    draw({ start: { part: "a" }, parts: [{ ...PARTS[0], state: "failed" }] });
    expect(screen.getByText("This didn't load.")).toBeDefined();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("keeps a part that failed or is loading to itself", () => {
    const onRetry = vi.fn();
    draw({
      start: { part: "a" },
      parts: [
        { ...PARTS[0], state: "failed", onRetry },
        PARTS[1],
        { ...PARTS[1], id: "c", title: "Notes", state: "loading" },
      ],
    });
    expect(screen.queryByText("Lentils")).toBeNull();
    press("This didn't load. Try again");
    expect(onRetry).toHaveBeenCalledTimes(1);
    press("Notes");
    expect(screen.getByLabelText("Loading Notes")).toBeDefined();
    expect(screen.queryByText("Boil")).toBeNull();
    press("Steps");
    expect(screen.getByText("Boil")).toBeDefined();
  });

  it("moves a screen reader into a part, and back to its heading", () => {
    draw();
    press(ROW);
    expect(focus).not.toHaveBeenCalled();
    press("Steps");
    // Not before it has a height: a reader can't land on an empty space.
    expect(focus).not.toHaveBeenCalled();
    measure(screen.getByText("Boil"), 80);
    expect(focus).toHaveBeenCalledTimes(1);
    const inside = focus.mock.calls[0][0].current as HTMLElement;
    expect(inside.textContent).toBe("Boil");
    // Growing later (a picture arrives) must not pull a reader back in.
    measure(screen.getByText("Boil"), 120);
    expect(focus).toHaveBeenCalledTimes(1);
    press("Steps");
    expect(focus).toHaveBeenCalledTimes(2);
    expect(focus.mock.calls[1][0].current).toBe(button("Steps"));
  });

  it("lays a part out apart from its closed space, so it can be measured", () => {
    // In the flow of a space 0 high, the phone measures it as 0 for ever.
    const positionOf = (el: HTMLElement | null) => {
      while (el && !reactProps(el).onLayout) el = el.parentElement;
      return StyleSheet.flatten(
        reactProps(el as HTMLElement).style as ViewStyle,
      )?.position;
    };
    draw({ start: { part: "b" } });
    // Never closed: nothing else gives its space a height yet.
    expect(positionOf(screen.getByText("Boil"))).toBeUndefined();
    press("Ingredients, 9");
    expect(positionOf(screen.getByText("Lentils"))).toBe("absolute");
    press("Steps");
    expect(positionOf(screen.getByText("Boil"))).toBe("absolute");
  });

  it("gives large text its whole width, and cuts nothing off", () => {
    const lines = () => reactProps(screen.getByText("Lemon dal")).numberOfLines;
    const headingRuns = () =>
      StyleSheet.flatten(
        reactProps(screen.getByText("Ingredients").parentElement!)
          .style as ViewStyle,
      )?.flexDirection;
    const { all, rerender } = draw({ start: { part: "b" } });
    expect(lines()).toBe(2);
    expect(headingRuns()).toBe("row");
    device.fontScale = 3.1;
    rerender(<ExpandCard {...all} />);
    expect(lines()).toBeUndefined();
    expect(headingRuns()).toBe("column");
  });

  it("puts the picture under the words when the text is large", () => {
    const pictureFirst = () =>
      !!(
        screen
          .getByTestId("photo")
          .compareDocumentPosition(screen.getByText("Lemon dal")) &
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    const { all, rerender } = draw({ picture: <View testID="photo" /> });
    expect(pictureFirst()).toBe(true);
    device.fontScale = 3.1;
    rerender(<ExpandCard {...all} />);
    expect(pictureFirst()).toBe(false);
  });

  it("says how a retry went, and keeps the screen reader's place", () => {
    const say = vi.spyOn(
      AccessibilityInfo,
      "announceForAccessibilityWithOptions",
    );
    say.mockClear();
    const parts = (state: ExpandCardPart["state"]) => [
      { ...PARTS[1], state, onRetry: vi.fn() },
      { ...PARTS[0], state },
    ];
    const { all, rerender } = draw({
      start: { part: "b" },
      parts: parts("failed"),
    });
    const next = (state: ExpandCardPart["state"]) =>
      rerender(<ExpandCard {...all} parts={parts(state)} />);
    // Nothing as it arrives, and never for a part that is closed.
    expect(say).not.toHaveBeenCalled();
    press("This didn't load. Try again");
    // The button is about to go; its heading stays.
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus.mock.calls[0][0].current).toBe(button("Steps"));
    next("loading");
    next("failed");
    next("loading");
    next("ready");
    expect(say.mock.calls.map(([words]) => words)).toEqual([
      "Loading Steps",
      "Steps didn't load",
      "Loading Steps",
      "Steps loaded",
    ]);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("still opens and closes under Reduce Motion", () => {
    vi.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    draw();
    press(ROW);
    press("Steps");
    expect(screen.getByText("Boil")).toBeDefined();
    press("Steps");
    expect(screen.queryByText("Boil")).toBeNull();
  });
});

describe("what must not be missed", () => {
  it("shows between the row and the headings, open or not", () => {
    draw({ underRow: <Text>Contains celery</Text> });
    const warning = screen.getByText("Contains celery");
    // Read by itself, not as part of the row's button.
    expect(warning.closest("[role=button]")).toBeNull();
    press(ROW);
    press(/^Ingredients/);
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(button(ROW).compareDocumentPosition(warning)).toBe(follows);
    expect(warning.compareDocumentPosition(button(/^Ingredients/))).toBe(
      follows,
    );
  });
});
