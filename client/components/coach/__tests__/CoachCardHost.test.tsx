// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachCardHost } from "../CoachCardHost";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

// Today's card bodies are tested on their own; here a stand-in shows which
// card was drawn and whether it acts.
vi.mock("@/components/coach/blocks", () => ({
  default: (p: {
    block: { type: string };
    isActive?: boolean;
    writeCardEdits?: { counts?: number[] };
    onWriteCardEdit?: (id: string, e: object) => void;
    onQuickReply?: (m: string, k?: string) => void;
    blockKey?: string;
  }) => (
    <span>
      {p.onQuickReply ? (
        <>
          <button onClick={() => p.onQuickReply?.("hi")}>
            {`reply ${p.blockKey}`}
          </button>
          <button onClick={() => p.onQuickReply?.("hi", `${p.blockKey}:plan`)}>
            {`ask ${p.blockKey}`}
          </button>
        </>
      ) : null}
      {`card ${p.block.type} ${p.isActive ? "active" : "read-only"}`}
      {p.writeCardEdits ? ` edits ${p.writeCardEdits.counts?.join(",")}` : ""}
      {p.onWriteCardEdit ? " editable" : ""}
    </span>
  ),
}));
const { focus } = vi.hoisted(() => ({ focus: vi.fn() }));
vi.mock("@/lib/a11y-focus", () => ({ focusForScreenReader: focus }));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const blocks = [
  {
    type: "recipe_card",
    recipe: {
      title: "Chicken wrap",
      calories: 540,
      protein: 32,
      prepTime: "15 min",
      imageUrl: null,
      recipeId: 3,
      source: "community",
    },
  },
  { type: "quick_replies", options: [{ label: "More", message: "More" }] },
  { type: "recipe_results", results: [] },
] as unknown as CoachBlock[];

const host = (live: boolean) => (
  <CoachCardHost
    messageId={5}
    blocks={blocks}
    content="Here you go"
    live={live}
    liveCardId={null}
    replyInFlight={false}
    usedKeys={new Set()}
    onAction={vi.fn()}
    onQuickReply={vi.fn()}
    cardEdits={{}}
    onWriteCardEdit={vi.fn()}
  />
);

describe("CoachCardHost", () => {
  it("draws every card of the newest reply in full", () => {
    renderComponent(host(true));
    expect(screen.getByText("card recipe_card active")).toBeTruthy();
    expect(screen.getByText("card quick_replies active")).toBeTruthy();
  });

  it("keeps recipe finder cards as a receipt that does not open", () => {
    renderComponent(host(true));
    expect(screen.queryByText(/card recipe_results/)).toBeNull();
    expect(screen.getByLabelText("Recipes found")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recipes found" })).toBeNull();
  });

  it("folds an older reply's cards to receipts and drops one-time controls", () => {
    renderComponent(host(false));
    expect(screen.queryByText(/card recipe_card/)).toBeNull();
    expect(screen.queryByText(/quick_replies/)).toBeNull();
    const receipt = screen.getByRole("button", {
      name: "Recipe, Chicken wrap, 540 calories",
    });

    fireEvent.click(receipt);
    expect(screen.getByText("card recipe_card read-only")).toBeTruthy();
  });

  it("draws nothing for a reply without cards", () => {
    const { container } = renderComponent(
      <CoachCardHost
        messageId={6}
        blocks={[]}
        content="Just text"
        live
        liveCardId={null}
        replyInFlight={false}
        usedKeys={new Set()}
        onAction={vi.fn()}
        onQuickReply={vi.fn()}
        cardEdits={{}}
        onWriteCardEdit={vi.fn()}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("hands a live write card its edits and lets it change them", () => {
    const card = {
      type: "write_card",
      kind: "food",
      status: "live",
      cardId: "c1",
      payload: {},
    } as unknown as CoachBlock;
    renderComponent(
      <CoachCardHost
        messageId={7}
        blocks={[card]}
        content=""
        live
        liveCardId={null}
        replyInFlight={false}
        usedKeys={new Set()}
        onAction={vi.fn()}
        onQuickReply={vi.fn()}
        cardEdits={{ c1: { counts: [2] } }}
        onWriteCardEdit={vi.fn()}
      />,
    );
    expect(
      screen.getByText("card write_card active edits 2 editable"),
    ).toBeTruthy();
  });

  it("keeps the live write card acting on an older reply", () => {
    const card = {
      type: "write_card",
      kind: "food",
      status: "live",
      cardId: "c1",
      payload: {},
    } as unknown as CoachBlock;
    renderComponent(
      <CoachCardHost
        messageId={7}
        blocks={[card, blocks[1]]}
        content=""
        live={false}
        liveCardId="c1"
        replyInFlight={false}
        usedKeys={new Set()}
        onAction={vi.fn()}
        onQuickReply={vi.fn()}
        cardEdits={{}}
        onWriteCardEdit={vi.fn()}
      />,
    );
    expect(screen.getByText("card write_card active editable")).toBeTruthy();
    // The reply's one-time controls still fold away.
    expect(screen.queryByText(/quick_replies/)).toBeNull();
  });

  it("sends a chip under the card's key, and a card's own ask under its own", () => {
    const onQuickReply = vi.fn();
    renderComponent(
      <CoachCardHost
        messageId={5}
        blocks={blocks}
        content="Here you go"
        live
        liveCardId={null}
        replyInFlight={false}
        usedKeys={new Set()}
        onAction={vi.fn()}
        onQuickReply={onQuickReply}
        cardEdits={{}}
        onWriteCardEdit={vi.fn()}
      />,
    );
    fireEvent.click(screen.getAllByText(/^reply 5-/)[0]);
    expect(onQuickReply).toHaveBeenLastCalledWith("hi", "5-0");
    fireEvent.click(screen.getAllByText(/^ask 5-/)[0]);
    expect(onQuickReply).toHaveBeenLastCalledWith("hi", "5-0:plan");
  });

  it("moves the screen reader to a card opened from its receipt", () => {
    focus.mockClear();
    renderComponent(host(false));
    expect(focus).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { expanded: false })[0]);
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
