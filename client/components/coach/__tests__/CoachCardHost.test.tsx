// @vitest-environment jsdom
import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderComponent } from "../../../../test/utils/render-component";
import { CoachCardHost } from "../CoachCardHost";
import { MORPH_SHOWN_MS } from "@/components/kit/motion";
import { CardPressContext } from "../card-press-context";
import {
  buttonKey,
  messageSent,
  resetButtonUses,
  tapped,
  updateUse,
} from "@/lib/composed-uses";
import { clearCardTaps, takeCardTaps } from "@/lib/coach-card-tap-store";
import { COMPOSED_CARD_SAMPLES } from "@shared/constants/composed-card-samples";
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
    blockIndex?: number;
    messageId?: number;
    onCardTap?: (messageId: number, place: number, control: string) => void;
    askAgain?: { onPress: () => void; disabled: boolean };
    finder?: { onLockedButton: () => void };
    adjustChoices?: Map<string, unknown>;
    rowRef?: React.Ref<HTMLButtonElement>;
    onOpenPage?: (action: object) => void;
    saidOn?: string;
  }) => (
    <span data-place={p.blockIndex} data-said={p.saidOn}>
      {p.block.type === "recipe_card" ? (
        <>
          <button ref={p.rowRef}>{`row ${p.blockKey}`}</button>
          <button onClick={() => p.onOpenPage?.({ type: "navigate" })}>
            {`page ${p.blockKey}`}
          </button>
        </>
      ) : null}
      {p.finder ? (
        <button onClick={p.finder.onLockedButton}>locked</button>
      ) : null}
      {p.adjustChoices && p.block.type === "recipe_results"
        ? `choices ${p.adjustChoices.size} `
        : null}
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
      {p.onCardTap ? (
        <button
          onClick={() => p.onCardTap?.(p.messageId!, p.blockIndex!, "view")}
        >
          {`tap ${p.blockKey}`}
        </button>
      ) : null}
      {p.askAgain ? (
        <button disabled={p.askAgain.disabled} onClick={p.askAgain.onPress}>
          ask again
        </button>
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
] as unknown as CoachBlock[];

const search = {
  finder: { onAction: vi.fn(), onLockedButton: vi.fn(), onOpenItem: vi.fn() },
  adjustChoices: new Map(),
  finderPaused: false,
};

const host = (live: boolean, places?: number[]) => (
  <CoachCardHost
    {...search}
    messageId={5}
    blocks={blocks}
    places={places}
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

afterEach(() => void vi.useRealTimers());

describe("CoachCardHost", () => {
  it("tells each card the day of its reply", () => {
    const { container, rerender } = renderComponent(
      React.cloneElement(host(true), { saidOn: "2026-12-27" }),
    );
    const days = () =>
      [...container.querySelectorAll("[data-said]")].map((card) =>
        card.getAttribute("data-said"),
      );
    expect(days()).toEqual(["2026-12-27", "2026-12-27"]);
    rerender(React.cloneElement(host(true), { saidOn: "2026-12-28" }));
    expect(days()).toEqual(["2026-12-28", "2026-12-28"]);
  });

  it("draws every card of the newest reply in full", () => {
    renderComponent(host(true));
    expect(screen.getByText("card recipe_card active")).toBeTruthy();
    expect(screen.getByText("card quick_replies active")).toBeTruthy();
  });

  // The chat says it at the very moment the saved copy takes over.
  it("lands a card in the outline it had, once, and nothing else", () => {
    const { rerender } = renderComponent(host(true));
    expect(screen.queryByTestId("landing-outline")).toBeNull();
    rerender(React.cloneElement(host(true), { landing: true }));
    expect(screen.queryByTestId("landing-outline")).toBeNull();
    rerender(React.cloneElement(host(true), { key: "b", landing: true }));
    // The recipe card's; the quick replies had none.
    expect(screen.getAllByTestId("landing-outline")).toHaveLength(1);
  });

  // Shown under the reply as "From your notebook", not as a card.
  it("draws no card for the notes a reply used", () => {
    const only = (live: boolean, shown: unknown[]) => (
      <CoachCardHost
        {...search}
        messageId={5}
        blocks={shown as CoachBlock[]}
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
    const notes = { type: "memory_refs", ids: [3] };
    const { container, rerender } = renderComponent(only(true, [notes]));
    expect(container.textContent).toBe("");
    rerender(only(false, [notes]));
    expect(container.textContent).toBe("");
    rerender(only(true, [blocks[0], notes]));
    expect(screen.getByText("card recipe_card active")).toBeTruthy();
    expect(screen.queryByText(/memory_refs/)).toBeNull();
  });

  it("notes what is tapped on a card that acts", () => {
    clearCardTaps();
    const { rerender } = renderComponent(host(true, [2, 3]));
    fireEvent.click(screen.getByText("tap 5-0"));
    expect(takeCardTaps(() => true)).toEqual([
      { messageId: 5, blockIndex: 2, control: "view" },
    ]);
    rerender(host(false, [2, 3]));
    fireEvent.click(screen.getByLabelText(/Chicken wrap/));
    expect(screen.queryByText("tap 5-0")).toBeNull();
  });

  it("tells a card its place in the stored message", () => {
    const place = () =>
      screen.getByText("card quick_replies active").dataset.place;
    const { rerender } = renderComponent(host(true));
    expect(place()).toBe("1");
    rerender(host(true, [1, 3]));
    expect(place()).toBe("3");
  });

  describe("recipe search cards", () => {
    const results = {
      type: "recipe_results",
      source: "community",
      items: [{ id: 1 }, { id: 2 }],
      flow: { flowId: "f1" },
    } as unknown as CoachBlock;
    const finder = (onLockedButton = vi.fn()) => ({
      ...search.finder,
      onLockedButton,
    });
    const props = {
      messageId: 5,
      blocks: [results],
      content: "1. Soup",
      live: true,
      liveCardId: null,
      replyInFlight: false,
      usedKeys: new Set<string>(),
      onAction: vi.fn(),
      onQuickReply: vi.fn(),
      cardEdits: {},
      onWriteCardEdit: vi.fn(),
      adjustChoices: search.adjustChoices,
      finderPaused: false,
    };

    it("act on the newest reply, with the screen's search handlers", () => {
      const onLocked = vi.fn();
      renderComponent(<CoachCardHost {...props} finder={finder(onLocked)} />);
      expect(screen.getByText(/card recipe_results active/)).toBeTruthy();
      expect(screen.getByText(/choices 0/)).toBeTruthy();
      fireEvent.click(screen.getByText("locked"));
      expect(onLocked).toHaveBeenCalledTimes(1);
    });

    it("stop acting while an answer is on its way", () => {
      renderComponent(
        <CoachCardHost {...props} replyInFlight finder={finder()} />,
      );
      expect(screen.getByText(/card recipe_results read-only/)).toBeTruthy();
    });

    it("are off during a voice call", () => {
      renderComponent(
        <CoachCardHost {...props} finder={finder()} finderPaused />,
      );
      expect(screen.getByText(/card recipe_results read-only/)).toBeTruthy();
    });

    it("go off when a voice call starts under them", () => {
      const same = finder();
      const { rerender } = renderComponent(
        <CoachCardHost {...props} finder={same} />,
      );
      expect(screen.getByText(/card recipe_results active/)).toBeTruthy();
      rerender(<CoachCardHost {...props} finder={same} finderPaused />);
      expect(screen.getByText(/card recipe_results read-only/)).toBeTruthy();
    });

    it("fold on an older reply and open read-only", () => {
      renderComponent(
        <CoachCardHost {...props} live={false} finder={finder()} />,
      );
      expect(screen.queryByText(/card recipe_results/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "2 recipes found" }));
      expect(screen.getByText(/card recipe_results read-only/)).toBeTruthy();
    });

    it("follow a change to the handlers (an idea being made)", () => {
      const next = vi.fn();
      const { rerender } = renderComponent(
        <CoachCardHost {...props} finder={finder()} />,
      );
      rerender(<CoachCardHost {...props} finder={finder(next)} />);
      fireEvent.click(screen.getByText("locked"));
      expect(next).toHaveBeenCalledTimes(1);
    });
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

  it("takes no space on an older reply with only one-time controls", () => {
    const { container } = renderComponent(
      <CoachCardHost
        messageId={5}
        blocks={[{ type: "quick_replies", options: [] }]}
        content=""
        live={false}
        liveCardId={null}
        replyInFlight={false}
        usedKeys={new Set<string>()}
        onAction={vi.fn()}
        onQuickReply={vi.fn()}
        cardEdits={{}}
        onWriteCardEdit={vi.fn()}
        {...search}
      />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("draws nothing for a reply without cards", () => {
    const { container } = renderComponent(
      <CoachCardHost
        {...search}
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
        {...search}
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
        {...search}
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
        {...search}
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

  describe("a save card that closed", () => {
    const closed = (status: string) =>
      [
        {
          type: "write_card",
          kind: "food",
          status,
          cardId: "c1",
          payload: {},
        },
      ] as unknown as CoachBlock[];
    const old = {
      ...search,
      messageId: 7,
      blocks: closed("expired"),
      content: "",
      live: false,
      liveCardId: null,
      replyInFlight: false,
      usedKeys: new Set<string>(),
      onAction: vi.fn(),
      onQuickReply: vi.fn(),
      cardEdits: {},
      onWriteCardEdit: vi.fn(),
      askText: "Log two eggs",
    };

    it("shows its line on an older reply, with nothing to open", () => {
      const { rerender } = renderComponent(<CoachCardHost {...old} />);
      expect(screen.getByText("card write_card read-only")).toBeTruthy();
      expect(screen.queryByRole("button", { expanded: false })).toBeNull();
      rerender(<CoachCardHost {...old} blocks={closed("replaced")} />);
      expect(screen.getByText("card write_card read-only")).toBeTruthy();
    });

    it("keeps the line of a card saved on an older reply, for its Undo", () => {
      const { rerender } = renderComponent(
        <CoachCardHost {...old} blocks={closed("live")} liveCardId="c1" />,
      );
      expect(screen.getByText(/card write_card active/)).toBeTruthy();
      rerender(<CoachCardHost {...old} blocks={closed("saved")} />);
      expect(screen.getByText("card write_card read-only")).toBeTruthy();
      expect(screen.queryByRole("button", { expanded: false })).toBeNull();
    });

    it("sends the question again, once", () => {
      const { rerender } = renderComponent(<CoachCardHost {...old} />);
      fireEvent.click(screen.getByText("ask again"));
      expect(old.onQuickReply.mock.calls).toEqual([
        ["Log two eggs", "7-0:again"],
      ]);
      rerender(<CoachCardHost {...old} usedKeys={new Set(["7-0:again"])} />);
      expect(screen.queryByText("ask again")).toBeNull();
    });

    it("waits for an answer on its way or a voice call", () => {
      const off = () => screen.getByText("ask again").hasAttribute("disabled");
      const { rerender } = renderComponent(<CoachCardHost {...old} />);
      expect(off()).toBe(false);
      rerender(<CoachCardHost {...old} replyInFlight />);
      expect(off()).toBe(true);
      rerender(<CoachCardHost {...old} />);
      rerender(<CoachCardHost {...old} finderPaused />);
      expect(off()).toBe(true);
    });

    it("is not offered without a question to send", () => {
      const { rerender } = renderComponent(<CoachCardHost {...old} />);
      rerender(<CoachCardHost {...old} askText={null} />);
      expect(screen.queryByText("ask again")).toBeNull();
    });
  });

  describe("a card the Coach put together", () => {
    beforeEach(resetButtonUses);
    const composed = (live: boolean, messageId = 5) => (
      <CoachCardHost
        {...search}
        messageId={messageId}
        blocks={[COMPOSED_CARD_SAMPLES.SATURDAY]}
        // A card this app can't read came before it.
        places={[1]}
        content="Saturday"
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
    // Not only drawn: "try again" needs its button.
    const open = () => screen.queryByText(/card composed_card active/);
    const key = buttonKey({ messageId: 5, blockIndex: 1 }, "main", 0);

    it("folds on an older reply", () => {
      renderComponent(composed(false));
      expect(open()).toBeNull();
      expect(screen.getByRole("button")).toBeTruthy();
    });

    it("stays open and acts after a tap during the answer, until the next message", () => {
      act(() => messageSent());
      const { rerender } = renderComponent(composed(true));
      act(() => tapped(key, { busy: "save" }));
      rerender(composed(false));
      expect(open()).toBeTruthy();
      // The save failed after the answer: the card is there to say so.
      act(() => updateUse(key, { busy: null, error: "That didn't save." }));
      expect(open()).toBeTruthy();
      act(() => messageSent());
      expect(open()).toBeNull();
    });

    it("folds when only another reply's card was tapped", () => {
      act(() => tapped(key, { busy: "save" }));
      renderComponent(composed(false, 55));
      expect(open()).toBeNull();
    });
  });

  it("moves the screen reader to the row of a card opened from its receipt", () => {
    vi.useFakeTimers();
    focus.mockClear();
    renderComponent(host(false));
    expect(focus).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { expanded: false })[0]);
    // Android has nothing to land on while the card fades in from nothing.
    expect(focus).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(MORPH_SHOWN_MS);
    });
    expect(focus).toHaveBeenCalledTimes(1);
    // TalkBack can't land on a wrapper that is no control itself.
    expect(focus.mock.calls[0][0].current).toBe(screen.getByText("row 5-0"));
  });

  it("holds the chat still for a card opened from its receipt", () => {
    const onPress = vi.fn();
    renderComponent(
      <CardPressContext.Provider value={onPress}>
        {host(false)}
      </CardPressContext.Provider>,
    );
    fireEvent.click(screen.getAllByRole("button", { expanded: false })[0]);
    expect(onPress).toHaveBeenCalledOnce();
    // What is there before and after: the line itself is gone by then.
    const [top, space] = onPress.mock.calls[0];
    expect(top).toBe(space);
    expect(document.contains(top)).toBe(true);
    expect(top.contains(screen.getByText("row 5-0"))).toBe(true);
  });

  it("moves it to the card itself when that has no row", () => {
    vi.useFakeTimers();
    focus.mockClear();
    renderComponent(
      <CoachCardHost
        {...host(false).props}
        blocks={[
          {
            type: "action_card",
            title: "Scan it",
            subtitle: "",
            action: {},
            actionLabel: "Scan",
          },
        ]}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { expanded: false })[0]);
    act(() => {
      vi.advanceTimersByTime(MORPH_SHOWN_MS);
    });
    const landed = focus.mock.calls[0][0].current as HTMLElement;
    expect(landed.textContent).toContain("card action_card read-only");
  });

  it("opens a recipe's page from an older reply too", () => {
    const onAction = vi.fn();
    renderComponent(
      <CoachCardHost {...host(false).props} onAction={onAction} />,
    );
    fireEvent.click(screen.getAllByRole("button", { expanded: false })[0]);
    fireEvent.click(screen.getByText("page 5-0"));
    expect(onAction).toHaveBeenCalledOnce();
  });
});
