// @vitest-environment jsdom
import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachCardHost } from "../CoachCardHost";

// Today's card bodies are tested on their own; here a stand-in shows which
// card was drawn and whether it acts.
vi.mock("@/components/coach/blocks", () => ({
  default: (p: { block: { type: string }; isActive?: boolean }) => (
    <span>{`card ${p.block.type} ${p.isActive ? "active" : "read-only"}`}</span>
  ),
}));
vi.mock("@/hooks/useHaptics", () => ({
  useHaptics: () => ({
    selection: vi.fn(),
    impact: vi.fn(),
    notification: vi.fn(),
  }),
}));

const metadata = {
  blocks: [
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
  ],
};

const host = (live: boolean) => (
  <CoachCardHost
    messageId={5}
    metadata={metadata}
    content="Here you go"
    live={live}
    replyInFlight={false}
    onAction={vi.fn()}
    onQuickReply={vi.fn()}
  />
);

describe("CoachCardHost", () => {
  it("draws every card of the newest reply in full", () => {
    renderComponent(host(true));
    expect(screen.getByText("card recipe_card active")).toBeTruthy();
    expect(screen.getByText("card quick_replies active")).toBeTruthy();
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
        metadata={null}
        content="Just text"
        live
        replyInFlight={false}
        onAction={vi.fn()}
        onQuickReply={vi.fn()}
      />,
    );
    expect(container.textContent).toBe("");
  });
});
