import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import { eq } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@shared/schema";
import { aiSends, chatConversations, chatMessages } from "@shared/schema";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { recordAiSend, listAiSends, AI_SENDS_PAGE_SIZE } = await import(
  "../ai-sends"
);

const DAY_MS = 24 * 60 * 60 * 1000;
let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let other: schema.User;

const send = (over: Partial<Parameters<typeof recordAiSend>[0]> = {}) =>
  recordAiSend({
    userId: user.id,
    requestId: "request-1",
    occasion: "coach",
    sent: ["messages"],
    lookedUp: [],
    companies: ["OpenRouter", "Microsoft Azure"],
    messageId: null,
    ...over,
  });

describe("ai_sends (real DB)", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
    other = await createTestUser(tx);
  });
  afterEach(async () => {
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  it("adds a later request of the same event to its entry", async () => {
    await send();
    await send({
      sent: ["messages", "goals"],
      lookedUp: ["groceries"],
      companies: ["Google"],
    });
    const { sends } = await listAiSends(user.id);
    expect(sends).toHaveLength(1);
    expect([...sends[0].sent].sort()).toEqual(["goals", "messages"]);
    expect(sends[0].lookedUp).toEqual(["groceries"]);
    expect([...sends[0].companies].sort()).toEqual([
      "Google",
      "Microsoft Azure",
      "OpenRouter",
    ]);
  });

  it("links the message when only a later request knows it, and keeps it", async () => {
    const [conversation] = await tx
      .insert(chatConversations)
      .values({ userId: user.id, title: "t", type: "recipe" })
      .returning();
    const [message] = await tx
      .insert(chatMessages)
      .values({ conversationId: conversation.id, role: "user", content: "hi" })
      .returning();
    const linked = async () => (await listAiSends(user.id)).sends[0].messageId;
    await send();
    expect(await linked()).toBeNull();
    await send({ messageId: message.id });
    expect(await linked()).toBe(message.id);
    await send();
    expect(await linked()).toBe(message.id);
  });

  it("keeps two events of one request apart", async () => {
    await send();
    await send({ occasion: "picture" });
    const { sends } = await listAiSends(user.id);
    expect(sends.map((s) => s.occasion)).toEqual(["picture", "coach"]);
  });

  it("never mixes two people, even with one request id", async () => {
    await send();
    await send({ userId: other.id, sent: ["goals"] });
    const { sends } = await listAiSends(user.id);
    expect(sends).toHaveLength(1);
    expect(sends[0].sent).toEqual(["messages"]);
  });

  it("pages from the newest, and says when there is no more", async () => {
    for (let i = 0; i < AI_SENDS_PAGE_SIZE + 1; i++) {
      await send({ requestId: `r${i}` });
    }
    const first = await listAiSends(user.id);
    expect(first.sends).toHaveLength(AI_SENDS_PAGE_SIZE);
    expect(first.nextCursor).toBe(first.sends.at(-1)?.id);
    const second = await listAiSends(user.id, first.nextCursor ?? undefined);
    expect(second.sends).toHaveLength(1);
    expect(second.sends[0].id).toBeLessThan(first.sends.at(-1)?.id ?? 0);
    expect(second.nextCursor).toBeNull();
  });

  it("leaves out what is older than 90 days, cleaned up or not", async () => {
    await send({ requestId: "old" });
    await tx
      .update(aiSends)
      .set({ createdAt: new Date(Date.now() - 91 * DAY_MS) })
      .where(eq(aiSends.requestId, "old"));
    await send({ requestId: "new" });
    const { sends } = await listAiSends(user.id);
    expect(sends).toHaveLength(1);
    await tx
      .update(aiSends)
      .set({ createdAt: new Date(Date.now() - 89 * DAY_MS) })
      .where(eq(aiSends.requestId, "old"));
    expect((await listAiSends(user.id)).sends).toHaveLength(2);
  });

  it("keeps the entry, without its link, when the message is deleted", async () => {
    const [chat] = await tx
      .insert(chatConversations)
      .values({ userId: user.id, title: "Coach", type: "coach" })
      .returning();
    const [message] = await tx
      .insert(chatMessages)
      .values({ conversationId: chat.id, role: "user", content: "hello" })
      .returning();
    await send({ messageId: message.id });
    expect((await listAiSends(user.id)).sends[0].messageId).toBe(message.id);
    await tx.delete(chatMessages).where(eq(chatMessages.id, message.id));
    // A request still running when it went adds to the entry all the same.
    await send({ messageId: message.id, sent: ["goals"] });
    const { sends } = await listAiSends(user.id);
    expect(sends).toHaveLength(1);
    expect(sends[0].messageId).toBeNull();
    expect(sends[0].sent).toHaveLength(2);

    // Nor does it cost a new event its entry.
    await send({ messageId: message.id, occasion: "picture" });
    const [picture] = (await listAiSends(user.id)).sends;
    expect(picture).toMatchObject({ occasion: "picture", messageId: null });
  });

  it("orders its index as the page and the migration do", () => {
    const { indexes } = getTableConfig(aiSends);
    const byUser = indexes.find((i) => i.config.name === "ai_sends_user_idx");
    expect(byUser?.config.columns.at(-1)).toMatchObject({
      name: "id",
      indexConfig: { order: "desc", nulls: "first" },
    });
  });
});
