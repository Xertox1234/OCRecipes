import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import { asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type * as schema from "@shared/schema";
import {
  chatConversations,
  chatMessages,
  chatSearchLines,
  coachWriteCards,
} from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { backfillChatSearchLines } = await import("../chat-search-lines");

const GONE = "3f1d2c4b-5a69-4788-9a0b-1c2d3e4f5a6b";

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let chatId: number;
/** The newest message before the test's own, so only those are filled in. */
let start: number;

const foodPayload = (name: string) => ({
  items: [
    {
      name,
      unitLabel: "serving",
      perUnit: { calories: 1, protein: 1, carbs: 1, fat: 1 },
      count: 1,
      source: "estimate",
    },
  ],
  mealType: "lunch",
  day: "today",
});

async function foodCard(name: string) {
  const [card] = await tx
    .insert(coachWriteCards)
    .values({
      userId: user.id,
      conversationId: chatId,
      kind: "food",
      payload: foodPayload(name),
      status: "saved",
    })
    .returning();
  return card.id;
}

async function message(name: string, cardId: string, conversationId = chatId) {
  const [m] = await tx
    .insert(chatMessages)
    .values({
      conversationId,
      role: "assistant",
      content: "Here you go",
      metadata: {
        blocks: [
          {
            type: "write_card",
            cardId,
            status: "live",
            kind: "food",
            payload: foodPayload(name),
          },
          {
            type: "grocery_list",
            listId: 1,
            snapshot: { title: name, openCount: 0, boughtCount: 0, items: [] },
          },
        ],
      },
    })
    .returning();
  return m.id;
}

const linesOf = (messageId: number) =>
  tx
    .select({
      kind: chatSearchLines.kind,
      text: chatSearchLines.text,
      cardId: chatSearchLines.cardId,
    })
    .from(chatSearchLines)
    .where(eq(chatSearchLines.messageId, messageId))
    .orderBy(asc(chatSearchLines.id));

describe("backfillChatSearchLines", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
    const [c] = await tx
      .insert(chatConversations)
      .values({ userId: user.id, title: "c", type: "coach" })
      .returning();
    chatId = c.id;
    const [m] = await tx
      .insert(chatMessages)
      .values({ conversationId: chatId, role: "user", content: "hi" })
      .returning();
    start = m.id;
  });
  afterEach(rollbackTestTransaction);
  afterAll(closeTestPool);

  it("fills in every message, over several batches", async () => {
    const card = await foodCard("Eggs");
    const ids = [];
    for (const name of ["Eggs", "Toast", "Jam"]) {
      ids.push(await message(name, card));
    }
    expect(await backfillChatSearchLines({ batch: 2, after: start })).toEqual({
      messages: 3,
      lines: 6,
    });
    expect(await linesOf(ids[2])).toEqual([
      { kind: "meals", text: "Jam", cardId: card },
      { kind: "plans", text: "Jam", cardId: null },
    ]);
  });

  it("can run again without doubling anything", async () => {
    const id = await message("Eggs", await foodCard("Eggs"));
    await backfillChatSearchLines({ after: start });
    await backfillChatSearchLines({ after: start });
    expect(await linesOf(id)).toHaveLength(2);
  });

  it("leaves out a food card whose record is gone, not the rest", async () => {
    const id = await message("Eggs", GONE);
    await backfillChatSearchLines({ after: start });
    expect(await linesOf(id)).toEqual([
      { kind: "plans", text: "Eggs", cardId: null },
    ]);
  });

  it("finds a recipe the Coach wrote, which is on no card", async () => {
    const [m] = await tx
      .insert(chatMessages)
      .values({
        conversationId: chatId,
        role: "assistant",
        content: "Here you go",
        metadata: {
          metadataVersion: 1,
          recipe: {
            title: "Smoky beans",
            description: "",
            difficulty: "easy",
            timeEstimate: "20 min",
            servings: 2,
            ingredients: [],
            instructions: [],
            dietTags: [],
          },
          allergenWarning: null,
          imageUrl: null,
        },
      })
      .returning();
    await backfillChatSearchLines({ after: start });
    expect(await linesOf(m.id)).toEqual([
      { kind: "recipes", text: "Smoky beans", cardId: null },
    ]);
  });

  it("reads Coach chats only", async () => {
    const [recipeChat] = await tx
      .insert(chatConversations)
      .values({ userId: user.id, title: "r", type: "recipe" })
      .returning();
    const id = await message("Eggs", await foodCard("Eggs"), recipeChat.id);
    await backfillChatSearchLines({ after: start });
    expect(await linesOf(id)).toEqual([]);
  });

  it("loses a message's lines with the message", async () => {
    const id = await message("Eggs", await foodCard("Eggs"));
    await backfillChatSearchLines({ after: start });
    await tx.delete(chatMessages).where(eq(chatMessages.id, id));
    expect(await linesOf(id)).toEqual([]);
  });
});
