import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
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
} from "@shared/schema";

const { reader } = vi.hoisted(() => ({
  reader: { broken: null as (() => unknown[]) | null },
}));
vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));
vi.mock("../../lib/chat-search-lines", async (original) => {
  const real = await original<typeof import("../../lib/chat-search-lines")>();
  return {
    searchLinesOf: (metadata: unknown) =>
      reader.broken ? reader.broken() : real.searchLinesOf(metadata),
  };
});

const { createChatMessage, createConversationWithAssistantMessage } =
  await import("../chat");
const { backfillChatSearchLines } = await import("../chat-search-lines");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

const groceries = {
  blocks: [
    {
      type: "grocery_list",
      listId: 1,
      snapshot: { title: "Party", openCount: 0, boughtCount: 0, items: [] },
    },
  ],
};
const recipe = {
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
};

async function chat(type: "coach" | "recipe") {
  const [c] = await tx
    .insert(chatConversations)
    .values({ userId: user.id, title: "c", type })
    .returning();
  return c.id;
}
const reply = async (chatId: number, metadata: Record<string, unknown>) =>
  createChatMessage(chatId, user.id, "assistant", "Here you go", metadata);

const linesOf = (messageId: number) =>
  tx
    .select({
      kind: chatSearchLines.kind,
      text: chatSearchLines.text,
      cardId: chatSearchLines.cardId,
      cardRow: chatSearchLines.cardRow,
      cardOption: chatSearchLines.cardOption,
      forFamily: chatSearchLines.forFamily,
    })
    .from(chatSearchLines)
    .where(eq(chatSearchLines.messageId, messageId))
    .orderBy(asc(chatSearchLines.id));

describe("a saved chat message's search lines", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
  });
  afterEach(async () => {
    reader.broken = null;
    await rollbackTestTransaction();
  });
  afterAll(closeTestPool);

  it("are saved with it, the same as the script would write", async () => {
    const m = await reply(await chat("coach"), groceries);
    const saved = await linesOf(m.id);
    expect(saved).toMatchObject([{ kind: "plans", text: "Party" }]);
    await backfillChatSearchLines({ after: m.id - 1 });
    expect(await linesOf(m.id)).toEqual(saved);
  });

  it("are saved with a message the server starts a chat with", async () => {
    const { id } = await createConversationWithAssistantMessage(
      user.id,
      "Week",
      "Your week",
      groceries,
    );
    const [m] = await tx
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(eq(chatMessages.conversationId, id));
    expect(await linesOf(m.id)).toHaveLength(1);
  });

  it("are for Coach chats only", async () => {
    const coach = await reply(await chat("coach"), recipe);
    const other = await reply(await chat("recipe"), recipe);
    expect(await linesOf(coach.id)).toHaveLength(1);
    expect(await linesOf(other.id)).toEqual([]);
  });

  it.each([
    [
      "the database refuses a line",
      () => [{ kind: "nonsense", text: "x", cardId: null }],
    ],
    [
      "a card can't be read",
      () => {
        throw new Error("unreadable");
      },
    ],
  ])("never cost the message itself: %s", async (_, broken) => {
    const chatId = await chat("coach");
    reader.broken = broken;
    const m = await reply(chatId, groceries);
    const kept = await tx
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(eq(chatMessages.id, m.id));
    expect(kept).toHaveLength(1);
    expect(await linesOf(m.id)).toEqual([]);
  });

  it("can't be forgotten: messages are inserted in one place", () => {
    const root = join(__dirname, "../..");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !f.includes("__tests__"))
      .filter((f) =>
        /insert\(\s*chatMessages\s*\)|insert\s+into\s+"?chat_messages\b/i.test(
          readFileSync(join(root, f), "utf8"),
        ),
      );
    expect(files).toEqual([join("storage", "chat-search-lines.ts")]);
  });
});
