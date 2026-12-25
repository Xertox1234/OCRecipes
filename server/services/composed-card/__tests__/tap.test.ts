import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";
import type {
  ComposedButton,
  ComposedCardBlock,
} from "@shared/schemas/composed-card";
import {
  closeTestPool,
  createTestUser,
  getTestTx,
  rollbackTestTransaction,
  setupTestTransaction,
} from "../../../../test/db-test-utils";

vi.mock("../../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { tapComposedCard, readNeedsNow } = await import("../tap");
const { withUsedButtons } = await import("../used");
const { getComposedSave, saveFromComposedCard } = await import(
  "../../../storage/composed-card-saves"
);
const { undoWriteCard, createWriteCard, getLiveWriteCard } = await import(
  "../../../storage/coach-write-cards"
);
const { revertWriteCardSave, WriteCardEditError } = await import(
  "../../write-cards"
);

const now = new Date("2026-12-24T19:00:00Z");
const TODAY = "2026-12-24";

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let other: schema.User;
let conversationId: number;
let recipeId: number;

const ctx = (userId = user.id) => ({ userId, tz: "America/Phoenix", now });

/** A saved reply holding one composed card, after a card of another kind. */
async function reply(
  buttons: ComposedButton[],
  parts: ComposedCardBlock["parts"] = [{ part: "text", text: "Hello" }],
) {
  const [message] = await tx
    .insert(schema.chatMessages)
    .values({
      conversationId,
      role: "assistant",
      content: "Here.",
      metadata: {
        blocks: [
          { type: "quick_replies", options: [] },
          { type: "composed_card", title: "Card", date: TODAY, parts, buttons },
        ],
      },
    })
    .returning();
  return message;
}

const recipe = () => ({ source: "mine" as const, id: recipeId });
const planButton = (date = "2026-12-26"): ComposedButton => ({
  id: "main",
  action: "plan_recipe",
  options: [
    {
      label: "Plan Bean chili for dinner on Saturday",
      target: { recipe: recipe(), date, mealType: "dinner" },
    },
  ],
});
const groceryButton = (): ComposedButton => ({
  id: "second",
  action: "add_to_groceries",
  options: [
    { label: "Add 9 items to groceries", target: { recipe: recipe() } },
  ],
});
const needs = (people: number | null): ComposedCardBlock["parts"] => [
  { part: "stepper", value: 4 },
  {
    part: "needs",
    recipe: { ...recipe(), title: "Bean chili" },
    servings: 4,
    people,
    rows: [{ name: "beans", quantity: 2, unit: "can", state: "have" }],
  },
];

const tap = (
  message: { id: number },
  over: Partial<Parameters<typeof tapComposedCard>[0]> = {},
  userId?: string,
) =>
  tapComposedCard(
    {
      messageId: message.id,
      blockIndex: 1,
      buttonId: "main",
      choice: 0,
      people: null,
      ...over,
    },
    ctx(userId),
  );

const planned = () =>
  tx
    .select()
    .from(schema.mealPlanItems)
    .where(eq(schema.mealPlanItems.userId, user.id));
const logs = () =>
  tx
    .select()
    .from(schema.dailyLogs)
    .innerJoin(
      schema.scannedItems,
      eq(schema.dailyLogs.scannedItemId, schema.scannedItems.id),
    )
    .where(eq(schema.dailyLogs.userId, user.id))
    .orderBy(schema.dailyLogs.id);
const groceries = () =>
  tx
    .select({
      name: schema.groceryListItems.name,
      quantity: schema.groceryListItems.quantity,
      unit: schema.groceryListItems.unit,
    })
    .from(schema.groceryListItems)
    .innerJoin(
      schema.groceryLists,
      eq(schema.groceryListItems.groceryListId, schema.groceryLists.id),
    )
    .where(eq(schema.groceryLists.userId, user.id));
const undo = (id: string) =>
  undoWriteCard(id, user.id, (t, c) => revertWriteCardSave(t, c));

beforeEach(async () => {
  // A save words its receipt by its own clock ("Saturday", then "tomorrow").
  vi.useFakeTimers({ toFake: ["Date"], now });
  tx = await setupTestTransaction();
  user = await createTestUser(tx);
  other = await createTestUser(tx);
  const [conv] = await tx
    .insert(schema.chatConversations)
    .values({ userId: user.id, title: "Coach", type: "coach" })
    .returning();
  conversationId = conv.id;
  const [made] = await tx
    .insert(schema.mealPlanRecipes)
    .values({
      userId: user.id,
      title: "Bean chili",
      servings: 4,
      caloriesPerServing: "480",
      proteinPerServing: "24",
      carbsPerServing: "60",
      fatPerServing: "12",
      imageUrl: "/api/recipe-images/x.png",
    })
    .returning();
  recipeId = made.id;
  await tx.insert(schema.recipeIngredients).values([
    { recipeId, name: "beans", quantity: "2", unit: "can" },
    { recipeId, name: "tomatoes", quantity: "2", unit: "can" },
    { recipeId, name: "salt", quantity: null, unit: null },
  ]);
  await tx
    .insert(schema.pantryItems)
    .values([{ userId: user.id, name: "beans", quantity: "2", unit: "can" }]);
});
afterEach(async () => {
  vi.useRealTimers();
  await rollbackTestTransaction();
});
afterAll(closeTestPool);

describe("a tap on a button that saves", () => {
  it("keeps one user's save and message from another at the storage layer", async () => {
    const message = await reply([planButton()]);
    await tap(message);
    const key = {
      messageId: message.id,
      blockIndex: 1,
      buttonId: "main" as const,
      choice: 0,
    };
    expect(await getComposedSave(user.id, conversationId, key)).toBeDefined();
    expect(
      await getComposedSave(other.id, conversationId, key),
    ).toBeUndefined();
    const perform = vi.fn(async () => ({}));
    expect(
      await saveFromComposedCard(
        { userId: other.id, conversationId, kind: "plan", payload: {}, key },
        perform,
      ),
    ).toBeUndefined();
    expect(perform).not.toHaveBeenCalled();
  });

  it("plans the meal the card offered, once however often it is tapped", async () => {
    const message = await reply([planButton()]);
    const first = await tap(message);
    expect(first).toMatchObject({
      status: "saved",
      used: {
        buttonId: "main",
        choice: 0,
        receipt: "Bean chili is planned for Saturday",
        canUndo: true,
      },
    });
    // Another pick on the card changes nothing for a button with one meaning.
    const second = await tap(message, { choice: 1 });
    expect(second).toMatchObject({ status: "already_saved" });
    expect(second.used.cardId).toBe(first.used.cardId);
    expect(await planned()).toEqual([
      expect.objectContaining({
        recipeId,
        plannedDate: "2026-12-26",
        mealType: "dinner",
      }),
    ]);
  });

  it("can be undone and tapped again, and never becomes the chat's open card", async () => {
    const message = await reply([planButton()]);
    const { card: open } = await createWriteCard({
      userId: user.id,
      conversationId,
      kind: "goals",
      payload: {},
    });
    const { used } = await tap(message);
    expect((await undo(used.cardId)).status).toBe("undone");
    expect(await planned()).toEqual([]);
    expect((await getLiveWriteCard(conversationId, user.id))?.id).toBe(open.id);

    const again = await tap(message);
    expect(again.status).toBe("saved");
    expect(again.used.cardId).not.toBe(used.cardId);
    expect(await planned()).toHaveLength(1);
  });

  it("stays closed after Undo with no other card open", async () => {
    const { used } = await tap(await reply([planButton()]));
    await undo(used.cardId);
    expect(await getLiveWriteCard(conversationId, user.id)).toBeUndefined();
  });

  it("saves each choice on its own", async () => {
    const button = planButton();
    if (button.action !== "plan_recipe") throw new Error("not a plan button");
    const [only] = button.options;
    const message = await reply([
      {
        ...button,
        options: [
          only,
          { ...only, target: { ...only.target, mealType: "lunch" } },
        ],
      },
    ]);
    await tap(message, { choice: 0 });
    await tap(message, { choice: 1 });
    expect((await planned()).map((p) => p.mealType).sort()).toEqual([
      "dinner",
      "lunch",
    ]);
  });

  it("refuses a day that is over, and a recipe that is gone", async () => {
    await expect(tap(await reply([planButton("2026-12-23")]))).rejects.toThrow(
      WriteCardEditError,
    );
    const message = await reply([planButton()]);
    await tx
      .update(schema.mealPlanRecipes)
      .set({ deletedAt: new Date() })
      .where(eq(schema.mealPlanRecipes.id, recipeId));
    await expect(tap(message)).rejects.toThrow(WriteCardEditError);
    expect(await planned()).toEqual([]);
  });

  it("still answers a repeated tap once the recipe is gone", async () => {
    const message = await reply([planButton()]);
    const { used } = await tap(message);
    await tx
      .update(schema.mealPlanRecipes)
      .set({ deletedAt: new Date() })
      .where(eq(schema.mealPlanRecipes.id, recipeId));
    const again = await tap(message);
    expect(again.status).toBe("already_saved");
    expect(again.used.cardId).toBe(used.cardId);
  });

  it("reads someone else's message, another card or a missing one as not found", async () => {
    const message = await reply([planButton()]);
    for (const [over, userId] of [
      [{}, other.id],
      [{ blockIndex: 0 }, user.id],
      [{ blockIndex: 7 }, user.id],
      [{ messageId: 2_000_000_000 }, user.id],
      [{ buttonId: "second" }, user.id],
    ] as const) {
      await expect(tap(message, over, userId)).rejects.toThrow(
        "Button not found",
      );
    }
    expect(await planned()).toEqual([]);
  });

  it("saves nothing for a button the phone handles itself", async () => {
    const message = await reply([
      {
        id: "main",
        action: "open_recipe",
        options: [{ label: "Open", target: { recipe: recipe() } }],
      },
    ]);
    await expect(tap(message)).rejects.toThrow("Button not found");
  });
});

describe("Add to groceries", () => {
  it("adds what the pantry lacks or can't be judged on, not what it holds", async () => {
    const { used } = await tap(await reply([groceryButton()]), {
      buttonId: "second",
    });
    expect((await groceries()).map((g) => g.name).sort()).toEqual([
      "salt",
      "tomatoes",
    ]);
    expect(used.receipt).toBe("Added 2 items to Coach list");
    await undo(used.cardId);
    expect(await groceries()).toEqual([]);
  });

  it("buys for the people on the counter", async () => {
    await tap(await reply([groceryButton()], needs(4)), {
      buttonId: "second",
      people: 8,
    });
    expect(await groceries()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "beans", quantity: "4.00" }),
        expect.objectContaining({ name: "tomatoes", quantity: "4.00" }),
      ]),
    );
  });

  it("ignores a number of people the card has no counter for", async () => {
    await tap(await reply([groceryButton()]), {
      buttonId: "second",
      people: 24,
    });
    expect(await groceries()).toContainEqual(
      expect.objectContaining({ name: "tomatoes", quantity: "2.00" }),
    );
  });

  it("keeps a second save's items when the one that made the list is undone", async () => {
    const button = groceryButton();
    if (button.action !== "add_to_groceries") throw new Error("not groceries");
    const [soup] = await tx
      .insert(schema.mealPlanRecipes)
      .values({ userId: user.id, title: "Soup", servings: 2 })
      .returning();
    await tx
      .insert(schema.recipeIngredients)
      .values([{ recipeId: soup.id, name: "leeks", quantity: "3" }]);
    const message = await reply([
      {
        ...button,
        options: [
          ...button.options,
          {
            label: "Add 1 item to groceries",
            target: { recipe: { source: "mine", id: soup.id } },
          },
        ],
      },
    ]);
    const first = await tap(message, { buttonId: "second", choice: 0 });
    const second = await tap(message, { buttonId: "second", choice: 1 });
    await undo(first.used.cardId);
    expect((await groceries()).map((g) => g.name)).toEqual(["leeks"]);
    await undo(second.used.cardId);
    expect(await groceries()).toEqual([]);
  });

  it("refuses to scale a recipe that no longer says how many it serves", async () => {
    const message = await reply([groceryButton()], needs(4));
    await tx
      .update(schema.mealPlanRecipes)
      .set({ servings: null })
      .where(eq(schema.mealPlanRecipes.id, recipeId));
    await expect(
      tap(message, { buttonId: "second", people: 8 }),
    ).rejects.toThrow("no longer says how many it serves");
    await expect(
      readNeedsNow({ messageId: message.id, blockIndex: 1, people: 8 }, ctx()),
    ).rejects.toThrow("no longer says how many it serves");
    expect(await groceries()).toEqual([]);
  });

  it("offers no button for more items than one save holds", async () => {
    const pad = (count: number, herb: string) =>
      tx.insert(schema.recipeIngredients).values(
        Array.from({ length: count }, (_, i) => ({
          recipeId,
          name: `${herb} ${i}`,
          quantity: null,
          unit: null,
        })),
      );
    const message = await reply([groceryButton()], needs(4));
    const words = async () =>
      (
        await readNeedsNow(
          { messageId: message.id, blockIndex: 1, people: 4 },
          ctx(),
        )
      ).groceries;
    const start = Number(/\d+/.exec((await words()).label)?.[0]);
    await pad(40 - start, "spice");
    expect(await words()).toEqual({ label: "Add 40 items to groceries" });
    await pad(1, "herb");
    expect(await words()).toEqual({
      label: "Too many items to add at once",
      off: true,
    });
  });

  it("says so when there is nothing left to buy", async () => {
    await tx.insert(schema.pantryItems).values([
      { userId: user.id, name: "tomatoes", quantity: "9", unit: "can" },
      { userId: user.id, name: "salt" },
    ]);
    await tx
      .delete(schema.recipeIngredients)
      .where(eq(schema.recipeIngredients.name, "salt"));
    await expect(
      tap(await reply([groceryButton()]), { buttonId: "second" }),
    ).rejects.toThrow("You already have everything for this.");
  });
});

describe("Log again", () => {
  async function logged() {
    const [item] = await tx
      .insert(schema.scannedItems)
      .values({
        userId: user.id,
        productName: "Oats",
        servingSize: "40 g",
        calories: "150",
        fiber: "4",
        sourceType: "barcode",
        idempotencyKey: "k1",
      })
      .returning();
    const at = new Date("2026-12-23T15:00:00Z");
    return tx
      .insert(schema.dailyLogs)
      .values([
        {
          userId: user.id,
          scannedItemId: item.id,
          servings: "1.5",
          mealType: "breakfast",
          loggedAt: at,
        },
        {
          userId: user.id,
          recipeId,
          servings: "2",
          mealType: "breakfast",
          calories: "300",
          loggedAt: new Date(at.getTime() + 1),
        },
      ])
      .returning();
  }
  const again = (logIds: number[]): ComposedButton => ({
    id: "main",
    action: "log_again",
    options: [
      { label: "Log breakfast from yesterday again", target: { logIds } },
    ],
  });

  it("copies each entry as it was eaten, for now", async () => {
    const rows = await logged();
    const { used } = await tap(await reply([again(rows.map((r) => r.id))]));
    expect(used.receipt).toBe("Logged 2 items again");
    const copies = (await logs()).slice(1);
    expect(copies).toEqual([
      {
        daily_logs: expect.objectContaining({
          servings: "1.50",
          mealType: "breakfast",
          source: "coach",
        }),
        scanned_items: expect.objectContaining({
          productName: "Oats",
          servingSize: "40 g",
          calories: "150.00",
          protein: null,
          fiber: "4.00",
        }),
      },
      {
        daily_logs: expect.objectContaining({ servings: "2.00" }),
        // The figures copied when it was logged, not the recipe's of today.
        scanned_items: expect.objectContaining({
          productName: "Bean chili",
          calories: "300.00",
          // The recipe's picture file goes when the recipe's picture changes.
          imageUrl: null,
        }),
      },
    ]);
    expect(copies[0].daily_logs.loggedAt.getTime()).toBeGreaterThan(
      rows[1].loggedAt.getTime(),
    );

    await undo(used.cardId);
    const left = (await logs()).filter((l) => !l.scanned_items.discardedAt);
    expect(left).toHaveLength(1);
  });

  it("refuses entries that are gone or someone else's", async () => {
    const rows = await logged();
    await tx
      .update(schema.dailyLogs)
      .set({ userId: other.id })
      .where(eq(schema.dailyLogs.userId, user.id));
    await expect(
      tap(await reply([again(rows.map((r) => r.id))])),
    ).rejects.toThrow(WriteCardEditError);
    expect(await logs()).toEqual([]);
  });
});

describe("the ingredients for another number of people", () => {
  it("are judged against the pantry again, with the button's new words", async () => {
    const message = await reply([groceryButton()], needs(4));
    const at = (people: number, userId?: string) =>
      readNeedsNow(
        { messageId: message.id, blockIndex: 1, people },
        ctx(userId),
      );
    const four = await at(4);
    expect(four.needs.people).toBe(4);
    expect(four.needs.rows[0]).toMatchObject({ name: "beans", state: "have" });
    expect(four.groceries).toEqual({ label: "Add 2 items to groceries" });
    const eight = await at(8);
    expect(eight.needs.rows[0]).toMatchObject({
      name: "beans",
      // As the recipe has it: the app scales the amount.
      quantity: 2,
      state: "need",
    });
    expect(eight.groceries).toEqual({ label: "Add 3 items to groceries" });
    await expect(at(4, other.id)).rejects.toThrow("Button not found");
  });
});

describe("a card read back later", () => {
  it("gives the Coach the date itself, whenever it reads it", async () => {
    const button = planButton();
    const message = await reply([button]);
    await tap(message);
    const target = button.options[0].target as {
      date: string;
      mealType: string;
    };
    const [m] = await withUsedButtons([message], user.id, "America/Phoenix", {
      now: new Date(Date.now() + 5 * 86_400_000),
      exactDates: true,
    });
    const [, card] = (m.metadata as { blocks: { used?: unknown }[] }).blocks;
    expect(card.used).toEqual([
      expect.objectContaining({
        receipt: expect.stringMatching(
          new RegExp(` is planned for ${target.date} ${target.mealType}$`),
        ),
      }),
    ]);
  });

  it("says which buttons were used, and drops one that was undone", async () => {
    const message = await reply([planButton()]);
    const { used } = await tap(message);
    const read = async (at = now, userId = user.id) => {
      const [m] = await withUsedButtons([message], userId, "America/Phoenix", {
        now: at,
      });
      return (m.metadata as { blocks: Record<string, unknown>[] }).blocks;
    };
    const savedAt = new Date();
    expect((await read(savedAt))[1].used).toEqual([
      expect.objectContaining({
        buttonId: "main",
        choice: 0,
        cardId: used.cardId,
        canUndo: true,
      }),
    ]);
    expect((await read(savedAt))[0]).not.toHaveProperty("used");
    const [late] = (await read(new Date(savedAt.getTime() + 61_000)))[1]
      .used as { canUndo: boolean; receipt: string }[];
    expect(late.canUndo).toBe(false);
    expect((await read(savedAt, other.id))[1]).not.toHaveProperty("used");

    await undo(used.cardId);
    expect((await read(savedAt))[1]).not.toHaveProperty("used");
  });
});
