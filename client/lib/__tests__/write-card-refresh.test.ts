import { describe, it, expect } from "vitest";
import {
  arrivedSavedRefreshKeys,
  loggedAtOnceReceipt,
  refetchedSavedRefreshKeys,
  writeCardRefreshKeys,
} from "../write-card-refresh";

describe("writeCardRefreshKeys", () => {
  it("a food card refreshes the diary and the day's totals", () => {
    expect(writeCardRefreshKeys("food")).toEqual([
      ["/api/scanned-items"],
      ["/api/daily-summary"],
      ["/api/daily-budget"],
    ]);
  });

  it("a grocery card refreshes the grocery lists", () => {
    expect(writeCardRefreshKeys("grocery")).toEqual([
      ["/api/meal-plan/grocery-lists"],
    ]);
  });

  it("a plan card refreshes the plan, its copied recipes, the day's budget and the grocery lists", () => {
    expect(writeCardRefreshKeys("plan")).toEqual([
      ["/api/meal-plan"],
      ["/api/meal-plan/recipes"],
      ["/api/recipes/browse"],
      ["/api/recipes/search"],
      ["/api/daily-budget"],
      ["/api/meal-plan/grocery-lists"],
      ["/api/daily-summary", "log"],
    ]);
  });

  it("a pantry card refreshes the pantry and its expiring list, and pantry searches", () => {
    expect(writeCardRefreshKeys("pantry")).toEqual([
      ["/api/pantry"],
      ["/api/pantry/expiring"],
      ["/api/recipes/search", { pantry: true }],
    ]);
  });

  it("a goals card refreshes the goals and the day's totals", () => {
    expect(writeCardRefreshKeys("goals")).toEqual([
      ["/api/goals"],
      ["/api/daily-summary"],
      ["/api/daily-budget"],
    ]);
  });

  it("an allergy card refreshes the dietary profile and Safe for me searches", () => {
    expect(writeCardRefreshKeys("allergy")).toEqual([
      ["/api/user/dietary-profile"],
      ["/api/recipes/search", { safeForMe: true }],
    ]);
  });

  it("a reminders card refreshes the profile the Coach Reminders screen reads (A3)", () => {
    expect(writeCardRefreshKeys("reminders")).toEqual([
      ["/api/user/dietary-profile"],
    ]);
  });

  it("a family card refreshes the family list and the meal plan (A3)", () => {
    expect(writeCardRefreshKeys("family")).toEqual([
      ["/api/family-profiles"],
      ["/api/meal-plan"],
      ["/api/daily-summary", "log"],
    ]);
  });

  it("an unknown kind refreshes nothing extra", () => {
    expect(writeCardRefreshKeys(undefined)).toEqual([]);
  });
});

// Coach roadmap T2: a reply can arrive with a food log already applied.
describe("arrivedSavedRefreshKeys", () => {
  const card = (over: Record<string, unknown>) =>
    ({
      type: "write_card",
      cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      kind: "food",
      payload: { items: [], mealType: "breakfast", day: "today" },
      status: "saved",
      ...over,
    }) as Parameters<typeof arrivedSavedRefreshKeys>[0][number];

  it("refreshes the diary and totals for a log applied at once", () => {
    expect(arrivedSavedRefreshKeys([card({ loggedAtOnce: true })])).toEqual(
      writeCardRefreshKeys("food"),
    );
  });

  it("nothing for a card still waiting on Save, or other blocks", () => {
    expect(arrivedSavedRefreshKeys([card({ status: "live" })])).toEqual([]);
    expect(
      arrivedSavedRefreshKeys([{ type: "quick_replies", options: [] }]),
    ).toEqual([]);
    expect(arrivedSavedRefreshKeys([])).toEqual([]);
  });
});

// A stream that dies after the server logged the food: the reply comes back
// only in the onError re-read, so its saved card has to refresh the totals.
describe("refetchedSavedRefreshKeys", () => {
  const savedCard = {
    type: "write_card",
    cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
    kind: "food",
    payload: {
      items: [
        {
          name: "Apple",
          unitLabel: "apple",
          perUnit: { calories: 95, protein: 0, carbs: 25, fat: 0 },
          count: 1,
          source: "estimate",
        },
      ],
      mealType: "snack",
      day: "today",
    },
    status: "saved",
    loggedAtOnce: true,
  };
  const reply = (id: number, blocks: unknown[]) => ({
    id,
    role: "assistant" as const,
    metadata: { blocks },
  });

  it("refreshes the diary and totals when the newest re-read reply logged food at once", () => {
    expect(
      refetchedSavedRefreshKeys(
        [{ id: 10, role: "user", metadata: null }, reply(11, [savedCard])],
        9,
      ),
    ).toEqual(writeCardRefreshKeys("food"));
  });

  it("nothing when the newest reply is the one already shown before the turn", () => {
    expect(refetchedSavedRefreshKeys([reply(11, [savedCard])], 11)).toEqual([]);
  });

  it("nothing when the turn's reply was never saved (newest row is the question)", () => {
    expect(
      refetchedSavedRefreshKeys(
        [reply(11, [savedCard]), { id: 12, role: "user", metadata: null }],
        11,
      ),
    ).toEqual([]);
  });

  it("nothing for a card still waiting on Save, junk metadata or no messages", () => {
    expect(
      refetchedSavedRefreshKeys(
        [reply(12, [{ ...savedCard, status: "live" }])],
        null,
      ),
    ).toEqual([]);
    expect(
      refetchedSavedRefreshKeys(
        [{ id: 12, role: "assistant", metadata: { blocks: "nope" } }],
        null,
      ),
    ).toEqual([]);
    expect(refetchedSavedRefreshKeys([], null)).toEqual([]);
  });
});

// Mobile review: on iOS a card that arrives saved is silent, so the reply's
// finish announcement carries its receipt.
describe("loggedAtOnceReceipt", () => {
  const card = (over: Record<string, unknown>) =>
    ({
      type: "write_card",
      cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      kind: "food",
      payload: { items: [], mealType: "breakfast", day: "today" },
      status: "saved",
      receipt: "✓ Logged to Breakfast · 144 cal",
      ...over,
    }) as Parameters<typeof loggedAtOnceReceipt>[0][number];

  it("gives the receipt, without the tick, for a log applied at once", () => {
    expect(loggedAtOnceReceipt([card({ loggedAtOnce: true })])).toBe(
      "Logged to Breakfast · 144 cal. Undo is on the card.",
    );
  });

  it("is null for any other card", () => {
    expect(loggedAtOnceReceipt([card({})])).toBeNull();
    expect(
      loggedAtOnceReceipt([card({ loggedAtOnce: true, status: "live" })]),
    ).toBeNull();
    expect(loggedAtOnceReceipt([])).toBeNull();
  });
});
