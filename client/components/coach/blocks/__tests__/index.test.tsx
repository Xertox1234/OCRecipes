// @vitest-environment jsdom
/**
 * BlockRenderer dispatch tests — verifies each block.type routes to the right
 * child component and that unknown types render nothing (default branch).
 * Child cards are mocked to thin doubles so this isolates the switch logic.
 */
import React from "react";
import type { ViewInstance } from "react-native";
import { act, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { FadeInUp } from "react-native-reanimated";
import { renderComponent } from "../../../../../test/utils/render-component";
import { resetKeptReplies, useReplyKept } from "@/lib/kept-replies";
import BlockRenderer from "../index";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

const { a11y, letGo, mockApiRequest } = vi.hoisted(() => ({
  /** What the recipe card got to call when its save was refused. */
  letGo: { current: undefined as (() => void) | undefined },
  a11y: { reducedMotion: false },
  mockApiRequest: vi.fn(),
}));

vi.mock("@/lib/query-client", () => ({
  apiRequest: (...args: unknown[]) => mockApiRequest(...args),
}));

vi.mock("@/hooks/useAccessibility", () => ({
  useAccessibility: () => a11y,
}));

vi.mock("../ActionCard", () => ({
  default: () => <div data-testid="r-action" />,
}));
vi.mock("../SuggestionList", () => ({
  default: () => <div data-testid="r-suggestion" />,
}));
vi.mock("../InlineChart", () => ({
  default: () => <div data-testid="r-chart" />,
}));
vi.mock("../DayCard", () => ({
  default: (p: {
    date: string;
    canAct?: boolean;
    onLog?: () => void;
    cardKey?: string;
    saidOn?: string;
  }) => (
    <button
      data-testid="r-daylog"
      data-key={p.cardKey ?? "none"}
      data-said={p.saidOn}
      data-date={p.date}
      data-act={`${p.canAct}`}
      onClick={p.onLog}
    />
  ),
}));
vi.mock("../WeekProgress", () => ({
  default: (p: {
    newest?: boolean;
    cardKey?: string;
    saidOn?: string;
    rowRef?: React.Ref<HTMLDivElement>;
  }) => (
    <div
      ref={p.rowRef}
      data-testid="r-week"
      data-newest={`${p.newest}`}
      data-key={p.cardKey ?? "none"}
      data-said={p.saidOn}
    />
  ),
}));
vi.mock("../DayProgress", () => ({
  default: (p: { block: { type: string; date: string } }) => (
    <div data-testid="r-dayprogress" data-date={p.block.date} />
  ),
}));
vi.mock("../CommitmentCard", () => ({
  default: () => <div data-testid="r-commitment" />,
}));
vi.mock("../QuickReplies", () => ({
  default: (p: { animateEntry?: boolean; entryDelayMs?: number }) => (
    <div
      data-testid="r-quick"
      data-animate={String(!!p.animateEntry)}
      data-delay={String(p.entryDelayMs ?? "")}
    />
  ),
}));
vi.mock("../FormBlock", () => ({
  default: (p: { live?: boolean; busy?: boolean; blockKey?: string }) => (
    <div
      data-testid="r-form"
      data-live={String(p.live)}
      data-busy={String(!!p.busy)}
      data-key={p.blockKey ?? ""}
    />
  ),
}));
vi.mock("../GroceryListCard", () => ({
  default: (p: {
    listId: number;
    live?: boolean;
    cardKey?: string;
    saidOn?: string;
  }) => (
    <div
      data-testid="r-grocery-list"
      data-list={p.listId}
      data-live={`${p.live}`}
      data-key={p.cardKey ?? "none"}
      data-said={p.saidOn}
    />
  ),
}));
vi.mock("../WeekPlan", () => ({
  default: (p: {
    snapshot: { meals: unknown[] };
    live?: boolean;
    cardKey?: string;
    saidOn?: string;
  }) => (
    <div
      data-testid="r-week-plan"
      data-meals={p.snapshot.meals.length}
      data-live={`${p.live}`}
      data-key={p.cardKey ?? "none"}
      data-said={p.saidOn}
    />
  ),
}));
vi.mock("../RecipeHero", () => ({
  default: (p: {
    block: { type: string };
    live: boolean;
    cardKey?: string;
    rowRef?: React.Ref<HTMLDivElement>;
    onOpenPage?: () => void;
    onSave?: () => () => void;
  }) => (
    <div
      ref={p.rowRef}
      data-testid="r-hero"
      data-type={p.block.type}
      data-live={`${p.live}`}
      data-key={p.cardKey}
    >
      <button onClick={p.onOpenPage}>page</button>
      <button onClick={() => (letGo.current = p.onSave?.())}>save</button>
    </div>
  ),
}));
vi.mock("../RecipeCard", () => ({
  default: () => <div data-testid="r-recipe" />,
}));
vi.mock("../MealPlanCard", () => ({
  default: ({ initiallyExpanded }: { initiallyExpanded?: boolean }) => (
    <div
      data-testid="r-mealplan"
      data-expanded={initiallyExpanded ? "yes" : "no"}
    />
  ),
}));
vi.mock("@/components/recipe-finder/RecipeFinderMessage", () => ({
  RecipeFinderMessage: ({ isActive }: { isActive: boolean }) => (
    <div data-testid="r-finder" data-active={String(isActive)} />
  ),
}));

const blocks: Record<string, CoachBlock> = {
  action_card: {
    type: "action_card",
    title: "t",
    subtitle: "s",
    actionLabel: "go",
    action: { type: "set_goal", goalType: "calories" },
  },
  suggestion_list: { type: "suggestion_list", items: [] },
  inline_chart: {
    type: "inline_chart",
    chartType: "stat_row",
    title: "c",
    data: [],
  },
  commitment_card: {
    type: "commitment_card",
    title: "c",
    followUpText: "f",
    followUpDate: "2026-06-01",
  },
  quick_replies: { type: "quick_replies", options: [] },
  recipe_card: {
    type: "recipe_card",
    recipe: {
      title: "r",
      calories: 1,
      protein: 1,
      prepTime: "1 min",
      imageUrl: null,
      recipeId: 1,
      source: "community",
    },
  },
  meal_plan_card: { type: "meal_plan_card", title: "m", days: [] },
};

describe("BlockRenderer", () => {
  it.each([
    ["action_card", "r-action"],
    ["suggestion_list", "r-suggestion"],
    ["inline_chart", "r-chart"],
    ["commitment_card", "r-commitment"],
    ["quick_replies", "r-quick"],
    ["recipe_card", "r-recipe"],
    ["meal_plan_card", "r-mealplan"],
  ])("renders the %s block", (type, testId) => {
    renderComponent(<BlockRenderer block={blocks[type]} />);
    expect(screen.getByTestId(testId)).toBeTruthy();
  });

  const finderFlow = {
    flowId: "00000000-0000-4000-8000-000000000000",
    stage: "results" as const,
    request: "x",
    query: { q: "x" },
    round: 0 as const,
    shownIds: [],
  };
  it.each([
    [
      {
        type: "recipe_results",
        source: "community",
        items: [],
        actions: [],
        notice: null,
        flow: finderFlow,
      },
    ],
    [
      {
        type: "recipe_questions",
        questions: [{ question: "Q?", options: ["a", "b"] }],
        flow: { ...finderFlow, stage: "clarifying" },
      },
    ],
  ] as [CoachBlock][])(
    "renders a finder block with the shared component",
    (block) => {
      renderComponent(<BlockRenderer block={block} isActive />);
      expect(screen.getByTestId("r-finder").getAttribute("data-active")).toBe(
        "true",
      );
    },
  );

  // Both Coaches read one chat, and only the new home asks for this card.
  it("draws the week plan in the new home only", () => {
    const block: CoachBlock = {
      type: "week_plan",
      startDate: "2026-12-22",
      snapshot: { meals: [] },
    };
    const old = renderComponent(<BlockRenderer block={block} />);
    expect(old.container.firstChild).toBeNull();
    const { rerender } = renderComponent(
      <BlockRenderer
        block={block}
        heroCards
        isActive
        blockKey="4-0"
        saidOn="2026-12-28"
      />,
    );
    const card = () => ({ ...screen.getByTestId("r-week-plan").dataset });
    expect(card()).toMatchObject({
      meals: "0",
      live: "true",
      key: "4-0",
      said: "2026-12-28",
    });
    rerender(
      <BlockRenderer block={block} heroCards isActive={false} blockKey="4-0" />,
    );
    expect(card()).toMatchObject({ live: "false", key: "none" });
  });

  it("draws the grocery list in the new home only", () => {
    const block: CoachBlock = {
      type: "grocery_list",
      listId: 9,
      snapshot: { title: "This week", openCount: 0, boughtCount: 0, items: [] },
    };
    const old = renderComponent(<BlockRenderer block={block} />);
    expect(old.container.firstChild).toBeNull();
    const { rerender } = renderComponent(
      <BlockRenderer
        block={block}
        heroCards
        isActive
        blockKey="4-0"
        saidOn="2026-12-28"
      />,
    );
    const card = () => ({ ...screen.getByTestId("r-grocery-list").dataset });
    expect(card()).toMatchObject({
      list: "9",
      live: "true",
      key: "4-0",
      said: "2026-12-28",
    });
    // An older one that was opened folds again out of sight.
    rerender(
      <BlockRenderer block={block} heroCards isActive={false} blockKey="4-0" />,
    );
    expect(card()).toMatchObject({ live: "false", key: "none" });
  });

  it("draws the user's own recipe in the new home only", () => {
    const block: CoachBlock = {
      type: "my_recipe",
      recipe: {
        recipeId: 9,
        title: "Red curry tofu",
        calories: 550,
        protein: 24,
        minutes: 35,
        imageUrl: null,
      },
    };
    const old = renderComponent(<BlockRenderer block={block} />);
    expect(old.container.firstChild).toBeNull();
    renderComponent(<BlockRenderer block={block} heroCards />);
    expect(screen.getByTestId("r-hero").getAttribute("data-type")).toBe(
      "my_recipe",
    );
  });

  it("remembers a recipe card while it is live, and opens its page after", () => {
    const rowRef = React.createRef<never>();
    const onOpenPage = vi.fn();
    const hero = (isActive: boolean) => (
      <BlockRenderer
        block={blocks.recipe_card}
        heroCards
        isActive={isActive}
        blockKey="4-0"
        rowRef={rowRef}
        onOpenPage={onOpenPage}
      />
    );
    const { rerender } = renderComponent(hero(true));
    const card = () => screen.getByTestId("r-hero");
    expect(card().dataset).toMatchObject({ live: "true", key: "4-0" });
    expect(rowRef.current).toBe(card());
    rerender(hero(false));
    expect(card().dataset.live).toBe("false");
    expect(card().dataset.key).toBeUndefined();
    fireEvent.click(screen.getByText("page"));
    expect(onOpenPage).toHaveBeenCalledOnce();
  });

  it("keeps a recipe's reply once it is saved, until that is refused", () => {
    resetKeptReplies();
    const Kept = () => <p>{useReplyKept(4) ? "kept" : "not kept"}</p>;
    renderComponent(
      <>
        <BlockRenderer
          block={blocks.recipe_card}
          heroCards
          isActive
          messageId={4}
          blockIndex={0}
        />
        <Kept />
      </>,
    );
    fireEvent.click(screen.getByText("save"));
    expect(screen.getByText("kept")).toBeDefined();
    act(() => letGo.current!());
    expect(screen.getByText("not kept")).toBeDefined();
  });

  it("renders nothing for an unknown block type (default branch)", () => {
    const { container } = renderComponent(
      <BlockRenderer block={{ type: "mystery" } as unknown as CoachBlock} />,
    );
    expect(container.firstChild).toBeNull();
  });
});

describe("BlockRenderer — entrance", () => {
  const card = blocks.action_card;
  const quickReplies = {
    type: "quick_replies",
    options: [{ label: "Yes", message: "Yes" }],
  } as unknown as CoachBlock;

  let delay: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    a11y.reducedMotion = false;
    delay = vi.spyOn(
      FadeInUp as unknown as { delay: (ms: number) => unknown },
      "delay",
    );
  });
  afterEach(() => {
    delay.mockRestore();
  });

  // Positive control: the live footer copy fades in on its beat.
  it("fades in after its stagger delay when asked", () => {
    renderComponent(
      <BlockRenderer block={card} animateEntry entryDelayMs={90} />,
    );
    expect(delay).toHaveBeenCalledWith(90);
    expect(screen.getByTestId("r-action")).toBeTruthy();
  });

  // Each chip of a quick-reply row enters on its own beat, so the row
  // takes the entrance over instead of fading in as one piece.
  it("hands a quick-reply row its entrance to stagger chip by chip", () => {
    renderComponent(
      <BlockRenderer block={quickReplies} animateEntry entryDelayMs={45} />,
    );
    const row = screen.getByTestId("r-quick");
    expect(row.getAttribute("data-animate")).toBe("true");
    expect(row.getAttribute("data-delay")).toBe("45");
    expect(delay).not.toHaveBeenCalled();
  });

  // Saved messages (history, scroll-back, the swap after a reply) appear
  // without replaying an entrance.
  it("does not animate by default", () => {
    renderComponent(<BlockRenderer block={card} />);
    renderComponent(<BlockRenderer block={quickReplies} />);
    expect(delay).not.toHaveBeenCalled();
    expect(screen.getByTestId("r-quick").getAttribute("data-animate")).toBe(
      "false",
    );
  });

  it("does not animate under reduced motion", () => {
    a11y.reducedMotion = true;
    renderComponent(<BlockRenderer block={card} animateEntry />);
    renderComponent(<BlockRenderer block={quickReplies} animateEntry />);
    expect(delay).not.toHaveBeenCalled();
    expect(screen.getByTestId("r-quick").getAttribute("data-animate")).toBe(
      "false",
    );
  });

  it("still renders nothing for an unknown block type", () => {
    const { container } = renderComponent(
      <BlockRenderer
        block={{ type: "mystery" } as unknown as CoachBlock}
        animateEntry
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});

describe("BlockRenderer write_card", () => {
  it("renders a write card and reports edits with its card id", () => {
    const onWriteCardEdit = vi.fn();
    renderComponent(
      <BlockRenderer
        block={{
          type: "write_card",
          cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
          kind: "food",
          status: "live",
          payload: {
            items: [
              {
                name: "Large eggs",
                unitLabel: "egg",
                perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
                count: 2,
                source: "lookup",
              },
            ],
            mealType: "breakfast",
            day: "today",
          },
        }}
        onWriteCardEdit={onWriteCardEdit}
      />,
    );
    expect(screen.getByRole("button", { name: "Log 144 cal" })).toBeDefined();
    fireEvent.click(screen.getByLabelText("More Large eggs"));
    expect(onWriteCardEdit).toHaveBeenCalledWith(
      "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      { counts: [3] },
    );
  });
});

describe("BlockRenderer write_card Undo", () => {
  it("passes replyInFlight on, so sending the next message ends Undo", async () => {
    mockApiRequest.mockResolvedValue({
      json: async () => ({ status: "saved", receipt: "✓ Logged" }),
    });
    const block: CoachBlock = {
      type: "write_card",
      cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      kind: "food",
      status: "live",
      payload: {
        items: [
          {
            name: "Large eggs",
            unitLabel: "egg",
            perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
            count: 2,
            source: "lookup",
          },
        ],
        mealType: "breakfast",
        day: "today",
      },
    };
    const { rerender } = renderComponent(<BlockRenderer block={block} />);
    fireEvent.click(screen.getByRole("button", { name: "Log 144 cal" }));
    await screen.findByRole("button", { name: "Undo" });
    rerender(<BlockRenderer block={block} replyInFlight />);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("BlockRenderer — form", () => {
  const form = {
    type: "form",
    fields: [{ kind: "choice", label: "Which meal?", options: ["a", "b"] }],
  } as CoachBlock;
  const attrs = () => {
    const el = screen.getByTestId("r-form");
    return {
      live: el.getAttribute("data-live"),
      busy: el.getAttribute("data-busy"),
      key: el.getAttribute("data-key"),
    };
  };

  it("is live where no message row says otherwise (the just-finished reply)", () => {
    renderComponent(<BlockRenderer block={form} />);
    expect(attrs()).toEqual({ live: "true", busy: "false", key: "" });
  });

  it("is live on the latest reply, with its block key", () => {
    renderComponent(<BlockRenderer block={form} isActive blockKey="7-0" />);
    expect(attrs()).toEqual({ live: "true", busy: "false", key: "7-0" });
  });

  it("is closed on an older reply, and once answered", () => {
    const { unmount } = renderComponent(
      <BlockRenderer block={form} isActive={false} />,
    );
    expect(attrs().live).toBe("false");
    unmount();
    renderComponent(<BlockRenderer block={form} isActive isUsed />);
    expect(attrs().live).toBe("false");
  });

  it("waits while a reply is on its way", () => {
    renderComponent(<BlockRenderer block={form} isActive replyInFlight />);
    expect(attrs().busy).toBe("true");
  });
});

describe("BlockRenderer — checked_trail", () => {
  it("draws a checked_trail block as the trail line", () => {
    renderComponent(
      <BlockRenderer
        block={{ type: "checked_trail", items: ["today's log"] }}
      />,
    );
    expect(screen.getByText("Checked: today's log")).toBeTruthy();
  });
});

describe("BlockRenderer — layout_panel", () => {
  it("draws a layout_panel block as the layout panel", () => {
    renderComponent(
      <BlockRenderer
        block={{
          type: "layout_panel",
          title: "Your week",
          window: "7d",
          endDate: "2026-12-07",
          pieces: [
            {
              piece: "headline",
              figure: "days_logged",
              label: "Days logged",
              value: { kind: "count", value: 5, of: 7 },
            },
          ],
        }}
      />,
    );
    expect(screen.getByTestId("layout-panel")).toBeTruthy();
    expect(screen.getByText("5 of 7 days logged")).toBeTruthy();
  });
});

describe("BlockRenderer — in the card sheet (Coach roadmap M1)", () => {
  const plan = { type: "meal_plan_card", title: "m", days: [] } as CoachBlock;

  describe("day_log", () => {
    const totals = { calories: 1, protein: 1, carbs: 1, fat: 1 };
    const dayLog: CoachBlock = {
      type: "day_log",
      date: "2026-12-22",
      snapshot: { totals, goals: totals, items: [], planned: [] },
    };

    it("is the day log in the new home, acting only on the live card", () => {
      renderComponent(
        <BlockRenderer
          block={dayLog}
          heroCards
          isActive
          blockKey="4-0"
          saidOn="2026-12-22"
        />,
      );
      expect(screen.getByTestId("r-daylog").dataset).toMatchObject({
        date: "2026-12-22",
        act: "true",
        key: "4-0",
        said: "2026-12-22",
      });
    });

    it("marks its reply as kept once a meal is logged from it", () => {
      const Kept = () => <p>{useReplyKept(4) ? "kept" : "not kept"}</p>;
      renderComponent(
        <>
          <BlockRenderer
            block={dayLog}
            heroCards
            isActive
            messageId={4}
            blockIndex={0}
          />
          <Kept />
        </>,
      );
      expect(screen.getByText("not kept")).toBeTruthy();
      fireEvent.click(screen.getByTestId("r-daylog"));
      expect(screen.getByText("kept")).toBeTruthy();
      resetKeptReplies();
    });

    it("only shows on an older reply", () => {
      renderComponent(
        <BlockRenderer
          block={dayLog}
          heroCards
          isActive={false}
          blockKey="4-0"
        />,
      );
      expect(screen.getByTestId("r-daylog").dataset).toMatchObject({
        act: "false",
        key: "none",
      });
    });

    it("is the plain day card in today's Coach", () => {
      renderComponent(<BlockRenderer block={dayLog} isActive />);
      expect(screen.queryByTestId("r-daylog")).toBeNull();
      expect(screen.getByTestId("r-dayprogress").dataset.date).toBe(
        "2026-12-22",
      );
    });
  });

  it.each([
    { isActive: true, newest: "true", key: "4-0" },
    { isActive: false, newest: "false", key: "none" },
  ])(
    "gives the week of calories its row, and its memory only on the newest reply ($isActive)",
    ({ isActive, newest, key }) => {
      const rowRef = React.createRef<ViewInstance>();
      renderComponent(
        <BlockRenderer
          block={{
            type: "week_progress",
            endDate: "2026-12-22",
            snapshot: { calories: [1, 2, 3, 4, 5, 6, 7], calorieGoal: 2000 },
          }}
          isActive={isActive}
          blockKey="4-0"
          rowRef={rowRef}
          saidOn="2026-12-22"
        />,
      );
      const week = screen.getByTestId("r-week");
      expect(week.dataset).toMatchObject({ newest, key, said: "2026-12-22" });
      expect(rowRef.current).toBe(week);
    },
  );

  it("opens a meal plan with every day shown", () => {
    renderComponent(<BlockRenderer block={plan} presentation="sheet" />);
    expect(screen.getByTestId("r-mealplan").dataset.expanded).toBe("yes");
  });

  it("keeps a meal plan collapsed in the chat", () => {
    renderComponent(<BlockRenderer block={plan} />);
    expect(screen.getByTestId("r-mealplan").dataset.expanded).toBe("no");
  });
});
