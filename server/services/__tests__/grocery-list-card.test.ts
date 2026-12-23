import { describe, it, expect, vi, beforeEach } from "vitest";
import { GROCERY_CARD_MAX_ITEMS } from "@shared/constants/grocery";
import { coachBlockSchema } from "@shared/schemas/coach-blocks";
import {
  createMockGroceryList,
  createMockGroceryListItem,
} from "../../__tests__/factories";
import { storage } from "../../storage";
import {
  getBlocksSystemPrompt,
  parseBlocksFromContent,
  validateBlocks,
} from "../coach-blocks";
import { deriveCardCapability } from "../coach-pro-chat/card-capability";
import { cardTurnFlags } from "../coach-pro-chat/card-request";
import type { CoachChatParams } from "../coach-pro-chat/types";
import { buildGroceryListBlock } from "../grocery-list-card";

vi.mock("../../storage", () => ({
  storage: { getGroceryListsWithOpenItems: vi.fn() },
}));

const mince = createMockGroceryListItem({
  id: 11,
  name: "Beef mince",
  quantity: "500.00",
  unit: "g",
  count: 2,
});
const salt = createMockGroceryListItem({
  id: 12,
  name: "Salt",
  quantity: null,
  unit: null,
  count: 1,
});
const week = {
  ...createMockGroceryList({ id: 5, title: "Week" }),
  items: [mince, salt],
  openCount: 2,
  boughtCount: 3,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(storage.getGroceryListsWithOpenItems).mockResolvedValue([week]);
});

describe("buildGroceryListBlock", () => {
  it("holds the first items still to buy, and how many there are", async () => {
    const block = await buildGroceryListBlock({}, "1");
    expect(block).toEqual({
      type: "grocery_list",
      listId: 5,
      snapshot: {
        title: "Week",
        openCount: 2,
        boughtCount: 3,
        items: [
          { id: 11, name: "Beef mince", quantity: 500, unit: "g", count: 2 },
          { id: 12, name: "Salt", quantity: null, unit: null, count: 1 },
        ],
      },
    });
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });

  it.each([
    ["the newest list when none is named", {}, undefined],
    ["the list it names", { listId: 5 }, 5],
  ])("reads %s, for this user", async (_which, request, listId) => {
    await buildGroceryListBlock(request, "1");
    expect(storage.getGroceryListsWithOpenItems).toHaveBeenCalledWith("1", {
      listId,
      limit: 1,
      itemsPerList: GROCERY_CARD_MAX_ITEMS,
    });
  });

  it("makes no card for a list that isn't there", async () => {
    vi.mocked(storage.getGroceryListsWithOpenItems).mockResolvedValue([]);
    await expect(buildGroceryListBlock({ listId: 9 }, "1")).rejects.toThrow();
  });

  it("still parses with everything bought", async () => {
    vi.mocked(storage.getGroceryListsWithOpenItems).mockResolvedValue([
      { ...week, items: [], openCount: 0 },
    ]);
    const block = await buildGroceryListBlock({}, "1");
    expect(block.snapshot).toMatchObject({ openCount: 0, boughtCount: 3 });
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });

  // A stored card that doesn't parse is lost whole, and half an emoji is
  // refused by jsonb, which would lose the whole reply.
  it("cuts long text to what a card holds, never through an emoji", async () => {
    vi.mocked(storage.getGroceryListsWithOpenItems).mockResolvedValue([
      {
        ...week,
        title: "t".repeat(500),
        items: [
          { ...mince, name: `${"x".repeat(199)}😀 pie`, unit: "u".repeat(90) },
        ],
      },
    ]);
    const block = await buildGroceryListBlock({}, "1");
    expect(block.snapshot.items[0]!.name).toBe("x".repeat(199));
    expect(coachBlockSchema.safeParse(block).success).toBe(true);
  });
});

describe("the grocery list request", () => {
  const read = (block: object) =>
    parseBlocksFromContent(
      `Here it is.\n\`\`\`coach_blocks\n${JSON.stringify([block])}\n\`\`\``,
    );

  it.each([
    ["no list", { type: "grocery_list" }, {}],
    ["a null list", { type: "grocery_list", listId: null }, {}],
    ["a list", { type: "grocery_list", listId: 5 }, { listId: 5 }],
  ])("is read from the reply, naming %s", (_name, block, request) => {
    const parsed = read({ ...block, items: [{ name: "Invented pie" }] });
    expect(parsed.groceryList).toEqual(request);
    expect(parsed.blocks).toEqual([]);
  });

  // Showing the newest list instead would be the wrong list.
  it.each(["5", 0, 1.5, 2147483648])(
    "is refused when it names a list no id can be: %s",
    (listId) => {
      expect(read({ type: "grocery_list", listId })).not.toHaveProperty(
        "groceryList",
      );
    },
  );

  it("drops a whole card the model wrote itself", async () => {
    expect(validateBlocks([await buildGroceryListBlock({}, "1")])).toEqual([]);
  });
});

describe("offering the grocery list card", () => {
  const LINE = '- grocery_list: { type: "grocery_list", listId?: id }';
  const RULE = "use one grocery_list block";

  it.each([
    ["alone", {}],
    [
      "beside every other card",
      {
        writeCards: true,
        quickLog: true,
        dayProgress: true,
        weekProgress: true,
        weekPlan: true,
        moreCharts: true,
        labelCompare: true,
        weeklyReport: true,
        layoutPanel: true,
      },
    ],
  ])("puts its line and its rule in the prompt once, %s", (_name, others) => {
    for (const finder of [false, true]) {
      const prompt = getBlocksSystemPrompt(finder, {
        ...others,
        groceryList: true,
      });
      const rules = prompt.indexOf("\nRules:\n");
      expect(prompt.split(LINE)).toHaveLength(2);
      expect(prompt.split(RULE)).toHaveLength(2);
      expect(prompt.indexOf(LINE)).toBeLessThan(rules);
      expect(prompt.indexOf(RULE)).toBeGreaterThan(rules);
      expect(prompt.indexOf(RULE)).toBeLessThan(
        prompt.indexOf("Example response"),
      );
    }
  });

  it("says nothing of it to an app that can't draw it", () => {
    expect(getBlocksSystemPrompt(false, { writeCards: true })).not.toContain(
      "- grocery_list:",
    );
  });

  it("is on only for a Coach Pro turn from an app that names it", () => {
    const features = { pantryTracking: true, familyProfiles: true };
    const on = (cardKinds: "grocery_list"[] | undefined, isCoachPro = true) =>
      deriveCardCapability({
        ...cardTurnFlags({ writeCards: true, cardKinds }, features, false),
        isCoachPro,
      } as CoachChatParams).groceryList;
    expect(on(["grocery_list"])).toBe(true);
    expect(on(undefined)).toBe(false);
    expect(on(["grocery_list"], false)).toBe(false);
  });
});
