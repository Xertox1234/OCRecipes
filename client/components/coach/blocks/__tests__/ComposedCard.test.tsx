// @vitest-environment jsdom
import React from "react";
import { StyleSheet, type TextStyle, type ViewStyle } from "react-native";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../../test/utils/render-component";
import { reactProps } from "../../../../../test/utils/react-props";
import {
  composedCardBlockSchema,
  type ComposedCardBlock,
} from "@shared/schemas/composed-card";
import {
  COMPOSED_CARD_OTHER_PARTS,
  COMPOSED_CARD_SAMPLES,
} from "@shared/constants/composed-card-samples";
import BlockRenderer from "..";
import ComposedCard, { useComposedPicks } from "../ComposedCard";
import type { ComposedTap } from "../composed-card-utils";

const device = vi.hoisted(() => ({ fontScale: 1, today: "2026-12-24" }));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useWindowDimensions: () => ({
    width: 390,
    height: 844,
    scale: 3,
    fontScale: device.fontScale,
  }),
}));
vi.mock("@/hooks/useLocalToday", () => ({
  useLocalToday: () => device.today,
}));
afterEach(() => {
  device.fontScale = 1;
  device.today = "2026-12-24";
});

const { TONIGHT, PROTEIN, SATURDAY, CHILI } = COMPOSED_CARD_SAMPLES;

/** A card the schema refuses would never reach the phone. */
const cardOf = (over: Partial<ComposedCardBlock>): ComposedCardBlock =>
  composedCardBlockSchema.parse({
    type: "composed_card",
    title: "A card",
    date: "2026-12-24",
    parts: [{ part: "text", text: "Hello" }],
    buttons: [],
    ...over,
  });
function Card({
  block,
  cardKey,
  onTap,
}: {
  block: ComposedCardBlock;
  cardKey?: string;
  onTap?: (tap: ComposedTap) => void;
}) {
  const picks = useComposedPicks(block, cardKey);
  return (
    <ComposedCard
      block={block}
      {...picks}
      onTap={onTap && ((tap) => onTap(tap))}
    />
  );
}
const draw = (block: ComposedCardBlock) => {
  const onTap = vi.fn();
  return { onTap, ...renderComponent(<Card block={block} onTap={onTap} />) };
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("the approved cards", () => {
  it("use these first: the days, the recipes to open and one to plan", () => {
    const { onTap } = draw(TONIGHT);
    expect(screen.getByLabelText("Spinach, use by Tomorrow")).toBeDefined();
    expect(
      screen.getByLabelText("Bean chili, 50 minutes, 480 calories a serving"),
    ).toBeDefined();
    fireEvent.click(button("Open, Bean chili"));
    expect(onTap).toHaveBeenLastCalledWith({
      buttonId: "row-1",
      choice: 0,
      people: null,
    });
    fireEvent.click(button("Plan Bean chili for dinner today"));
    expect(onTap).toHaveBeenLastCalledWith({
      buttonId: "main",
      choice: 0,
      people: null,
    });
  });

  it("protein: the average, the goal and the days; a chip changes the button", () => {
    const { onTap } = draw(PROTEIN);
    expect(screen.getByLabelText("Average a day, 101 grams")).toBeDefined();
    expect(screen.getByLabelText("Your goal, 130 grams")).toBeDefined();
    expect(
      screen.getByLabelText(/Friday, 88 grams.*Sunday, nothing logged/),
    ).toBeDefined();
    // The section's title already asks it.
    expect(
      screen.getAllByText("Which meal is easiest to change?"),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "Lunch" }));
    fireEvent.click(button("Show me lunch ideas"));
    expect(onTap).toHaveBeenCalledWith({
      buttonId: "main",
      choice: 1,
      people: null,
    });
  });

  it("Saturday: picking the other recipe changes the button", () => {
    draw(SATURDAY);
    expect(button("Plan Lemon salmon for dinner on Saturday")).toBeDefined();
    fireEvent.click(
      screen.getByRole("radio", {
        name: "Bean chili, 480 calories, 24 grams of protein, 50 minutes, 1 item to buy, 1 item to check",
      }),
    );
    expect(button("Plan Bean chili for dinner on Saturday")).toBeDefined();
  });

  it("bean chili: the amounts follow the counter, and what's there is hidden", () => {
    const { onTap } = draw(CHILI);
    expect(screen.getByLabelText("3 cans beans, have it")).toBeDefined();
    const colourOf = (words: string) =>
      StyleSheet.flatten(reactProps(screen.getByText(words)).style as TextStyle)
        ?.color;
    expect(colourOf("Have it")).not.toBe(colourOf("Need it"));
    fireEvent.click(screen.getByLabelText("More People eating"));
    fireEvent.click(screen.getByLabelText("More People eating"));
    expect(screen.getByLabelText("4 cans beans")).toBeDefined();
    expect(screen.queryByText("Have it")).toBeNull();
    fireEvent.click(button("Add to groceries"));
    expect(onTap).toHaveBeenCalledWith({
      buttonId: "main",
      choice: 0,
      people: 8,
    });
    // Back at the server's own number, its words are right again.
    fireEvent.click(screen.getByLabelText("Fewer People eating"));
    fireEvent.click(screen.getByLabelText("Fewer People eating"));
    expect(screen.getByText("Have it")).toBeDefined();
    expect(button("Add 2 items to groceries")).toBeDefined();
  });
});

describe("what was picked", () => {
  it("is still there when the row comes back", () => {
    const draws = (block: ComposedCardBlock, cardKey: string) =>
      renderComponent(<Card block={block} cardKey={cardKey} onTap={vi.fn()} />);
    const first = draws(CHILI, "9-0");
    fireEvent.click(screen.getByLabelText("More People eating"));
    first.unmount();
    const second = draws(CHILI, "9-0");
    expect(screen.getByLabelText("3 1/2 cans beans")).toBeDefined();
    second.unmount();
    // Another card starts from its own.
    const other = draws(CHILI, "10-0");
    expect(screen.getByLabelText("3 cans beans, have it")).toBeDefined();
    other.unmount();
    const pick = draws(SATURDAY, "11-0");
    fireEvent.click(screen.getByRole("radio", { name: /^Bean chili/ }));
    pick.unmount();
    draws(SATURDAY, "11-0");
    expect(button("Plan Bean chili for dinner on Saturday")).toBeDefined();
  });
});

describe("a card later on", () => {
  it("says which day it is from and moves its days", () => {
    device.today = "2026-12-25";
    draw(TONIGHT);
    expect(
      screen.getByLabelText("Use these first. As of Thursday"),
    ).toBeDefined();
    expect(screen.getByLabelText("Spinach, use by Today")).toBeDefined();
    expect(button("Plan Bean chili for dinner yesterday")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("has no buttons when it is read-only, but keeps its numbers", () => {
    renderComponent(<Card block={TONIGHT} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(
      screen.getByLabelText("Bean chili, 50 minutes, 480 calories a serving"),
    ).toBeDefined();
  });
});

describe("a long list", () => {
  const rows = (n: number) =>
    cardOf({
      parts: [
        {
          part: "list",
          rows: Array.from({ length: n }, (_, i) => ({
            kind: "pantry" as const,
            name: `Food ${i + 1}`,
            expiresOn: "2026-12-26",
          })),
        },
      ],
    });

  it("shows eight, then all", () => {
    draw(rows(9));
    expect(screen.getByText("Food 8")).toBeDefined();
    expect(screen.queryByText("Food 9")).toBeNull();
    fireEvent.click(button("Show all 9"));
    expect(screen.getByText("Food 9")).toBeDefined();
    fireEvent.click(button("Show fewer"));
    expect(screen.queryByText("Food 9")).toBeNull();
  });

  it("has no such button at eight", () => {
    draw(rows(8));
    expect(screen.getByText("Food 8")).toBeDefined();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

/** The style of the nearest box that holds both words. */
function around(one: string, other: string) {
  let at: Element | null = screen.getByText(one);
  while (at && !at.contains(screen.getByText(other))) at = at.parentElement;
  return at ? StyleSheet.flatten(reactProps(at).style as ViewStyle) : undefined;
}

describe("the other parts", () => {
  it("are all drawn, from a card the phone accepts", () => {
    draw(composedCardBlockSchema.parse(COMPOSED_CARD_OTHER_PARTS));
    expect(screen.getByLabelText("Days logged, 5 of 7 days")).toBeDefined();
    expect(
      screen.getByLabelText("Bean chili, Tomorrow, dinner, 480 calories"),
    ).toBeDefined();
    expect(button("Log again, Eggs and rye toast")).toBeDefined();
    expect(screen.getByText("High protein")).toBeDefined();
    expect(screen.getByLabelText("Spinach curry")).toBeDefined();
    expect(screen.getByText("Ready in 20 minutes")).toBeDefined();
  });

  const recipe = { source: "mine" as const, id: 1, title: "Bean chili" };

  it("say whose figure it is, how many days, and which", () => {
    draw(
      cardOf({
        parts: [
          {
            part: "stat",
            label: "Protein",
            recipe,
            value: 24,
            unit: "g",
          },
          { part: "stat", label: "Days logged", value: 5, of: 7, unit: "days" },
          {
            part: "days",
            label: "Days you met your protein goal",
            dates: ["2026-12-22", "2026-12-23"],
          },
        ],
      }),
    );
    expect(
      screen.getByLabelText("Bean chili, Protein, 24 grams"),
    ).toBeDefined();
    expect(screen.getByLabelText("Days logged, 5 of 7 days")).toBeDefined();
    expect(
      screen.getByText("Days you met your protein goal: Tuesday, Yesterday"),
    ).toBeDefined();
  });

  it("names the recipe of an ingredient list only when nothing else does", () => {
    const chiliNeeds = CHILI.parts[1];
    const { unmount } = draw(cardOf({ parts: [chiliNeeds] }));
    expect(screen.getByText("Bean chili")).toBeDefined();
    unmount();
    draw(cardOf({ title: "Bean chili", parts: [chiliNeeds] }));
    expect(screen.getAllByText("Bean chili")).toHaveLength(1);
  });

  it("show a name once when the card is about one recipe, and still say it", () => {
    draw(
      cardOf({
        title: "Bean chili",
        parts: [
          { part: "stat", label: "Protein", recipe, value: 24, unit: "g" },
        ],
      }),
    );
    expect(screen.getByText("Protein")).toBeDefined();
    expect(
      screen.getByLabelText("Bean chili, Protein, 24 grams"),
    ).toBeDefined();
  });

  it("keep the count on a card with an ingredient list and no counter", () => {
    draw(cardOf({ parts: [CHILI.parts[1]], buttons: CHILI.buttons }));
    expect(button("Add 2 items to groceries")).toBeDefined();
    expect(screen.getByLabelText("3 cans beans, have it")).toBeDefined();
  });

  it("stop saying what to buy for the recipe whose people changed", () => {
    const [choice] = SATURDAY.parts;
    draw(cardOf({ parts: [...CHILI.parts, choice] }));
    fireEvent.click(screen.getByLabelText("More People eating"));
    expect(
      screen.getByRole("radio", { name: /^Bean chili.*To buy not known$/ }),
    ).toBeDefined();
    expect(
      screen.getByRole("radio", { name: /^Lemon salmon.*2 items to buy$/ }),
    ).toBeDefined();
  });

  it("stand side by side, and under each other at large text", () => {
    const pair = cardOf({
      parts: [
        {
          part: "row",
          parts: [
            { part: "text", text: "Left" },
            { part: "text", text: "Right" },
          ],
        },
      ],
    });
    const direction = () => around("Left", "Right")?.flexDirection;
    const { unmount } = draw(pair);
    expect(direction()).toBe("row");
    unmount();
    device.fontScale = 1.5;
    draw(pair);
    expect(direction()).toBeUndefined();
  });

  it("take a second line when long labels don't fit on one", () => {
    draw(
      cardOf({
        parts: [
          {
            part: "row",
            parts: ["High protein and fibre", "Ready in half an hour"].map(
              (text) => ({ part: "chip" as const, text }),
            ),
          },
        ],
      }),
    );
    expect(
      around("High protein and fibre", "Ready in half an hour")?.flexWrap,
    ).toBe("wrap");
  });
});

describe("in the chat", () => {
  const place = { messageId: 77, blockIndex: 0, blockKey: "77-0" };
  it("is drawn by the new home only", () => {
    const { unmount } = renderComponent(
      <BlockRenderer block={TONIGHT} {...place} heroCards isActive />,
    );
    expect(screen.getByText("Use these first")).toBeDefined();
    unmount();
    renderComponent(<BlockRenderer block={TONIGHT} {...place} isActive />);
    expect(screen.queryByText("Use these first")).toBeNull();
  });

  it("keeps its counter when the row comes back, and is read-only when old", () => {
    const row = () =>
      renderComponent(<BlockRenderer block={CHILI} {...place} heroCards />);
    const { unmount } = row();
    fireEvent.click(screen.getByLabelText("More People eating"));
    unmount();
    row();
    expect(screen.getByLabelText("3 1/2 cans beans")).toBeDefined();
    expect(screen.queryByText("Open recipe")).toBeNull();
    expect(screen.queryByText(/groceries/)).toBeNull();
  });
});
