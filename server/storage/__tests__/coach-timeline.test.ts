import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  afterAll,
  vi,
} from "vitest";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@shared/schema";
import { chatConversations, chatMessages } from "@shared/schema";
import { sql } from "drizzle-orm";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  getOrCreateMainCoachConversation,
  getCoachTimeline,
  isMainCoachConversation,
} = await import("../coach-timeline");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

async function conversation(
  userId: string,
  type: "coach" | "recipe" | "remix" = "coach",
) {
  const [c] = await tx
    .insert(chatConversations)
    .values({ userId, title: "c", type })
    .returning();
  return c;
}

async function message(
  conversationId: number,
  role: string,
  content: string,
  createdAt: string,
) {
  const [m] = await tx
    .insert(chatMessages)
    .values({ conversationId, role, content, createdAt: new Date(createdAt) })
    .returning();
  return m;
}

describe("coach timeline storage", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    user = await createTestUser(tx);
  });
  afterEach(async () => {
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  describe("getOrCreateMainCoachConversation", () => {
    it("creates the main coach conversation once and then returns it", async () => {
      const first = await getOrCreateMainCoachConversation(user.id);
      expect(first.type).toBe("coach");
      expect(isMainCoachConversation(first)).toBe(true);

      const again = await getOrCreateMainCoachConversation(user.id);
      expect(again.id).toBe(first.id);
    });

    it("does not adopt an ordinary coach chat as the main one", async () => {
      const old = await conversation(user.id);
      const main = await getOrCreateMainCoachConversation(user.id);
      expect(main.id).not.toBe(old.id);
      expect(isMainCoachConversation(old)).toBe(false);
    });

    it("is per user", async () => {
      const other = await createTestUser(tx);
      const mine = await getOrCreateMainCoachConversation(user.id);
      const theirs = await getOrCreateMainCoachConversation(other.id);
      expect(theirs.id).not.toBe(mine.id);
    });
  });

  describe("getCoachTimeline", () => {
    it("reads user and Coach messages across coach conversations, newest first", async () => {
      const a = await conversation(user.id);
      const b = await conversation(user.id);
      await message(a.id, "user", "a1", "2026-12-14T10:00:00Z");
      await message(b.id, "assistant", "b1", "2026-12-15T10:00:00Z");
      await message(a.id, "user", "a2", "2026-12-16T10:00:00Z");

      const page = await getCoachTimeline(user.id, { limit: 10 });
      expect(page?.messages.map((m) => m.content)).toEqual(["a2", "b1", "a1"]);
      expect(page?.hasMore).toBe(false);
    });

    it("leaves out recipe chats, system rows and other users' messages", async () => {
      const coach = await conversation(user.id);
      const recipe = await conversation(user.id, "recipe");
      const other = await createTestUser(tx);
      const theirs = await conversation(other.id);
      await message(coach.id, "system", "sys", "2026-12-16T09:00:00Z");
      await message(recipe.id, "user", "recipe q", "2026-12-16T09:30:00Z");
      await message(theirs.id, "user", "not mine", "2026-12-16T09:45:00Z");
      await message(coach.id, "user", "mine", "2026-12-16T10:00:00Z");

      const page = await getCoachTimeline(user.id, { limit: 10 });
      expect(page?.messages.map((m) => m.content)).toEqual(["mine"]);
    });

    it("pages older messages with a cursor, ties broken by id", async () => {
      const c = await conversation(user.id);
      const same = "2026-12-16T10:00:00Z";
      const m1 = await message(c.id, "user", "one", same);
      const m2 = await message(c.id, "assistant", "two", same);
      const m3 = await message(c.id, "user", "three", "2026-12-16T11:00:00Z");

      const first = await getCoachTimeline(user.id, { limit: 2 });
      expect(first?.messages.map((m) => m.id)).toEqual([m3.id, m2.id]);
      expect(first?.hasMore).toBe(true);

      const next = await getCoachTimeline(user.id, {
        before: m2.id,
        limit: 2,
      });
      expect(next?.messages.map((m) => m.id)).toEqual([m1.id]);
      expect(next?.hasMore).toBe(false);
    });

    it("keeps rows that differ from the cursor only by microseconds", async () => {
      const c = await conversation(user.id);
      const [older] = await tx
        .insert(chatMessages)
        .values({
          conversationId: c.id,
          role: "user",
          content: "older",
          createdAt: sql`'2026-12-16T10:00:00.123100Z'::timestamptz`,
        })
        .returning();
      const [newer] = await tx
        .insert(chatMessages)
        .values({
          conversationId: c.id,
          role: "assistant",
          content: "newer",
          createdAt: sql`'2026-12-16T10:00:00.123456Z'::timestamptz`,
        })
        .returning();

      const next = await getCoachTimeline(user.id, {
        before: newer.id,
        limit: 5,
      });
      expect(next?.messages.map((m) => m.id)).toEqual([older.id]);
    });

    it("keeps paging when the cursor's message has been deleted", async () => {
      const c = await conversation(user.id);
      const m1 = await message(c.id, "user", "one", "2026-12-16T09:00:00Z");
      const m2 = await message(
        c.id,
        "assistant",
        "two",
        "2026-12-16T10:00:00Z",
      );
      const m3 = await message(c.id, "user", "three", "2026-12-16T11:00:00Z");
      await tx.delete(chatMessages).where(sql`id = ${m2.id}`);

      // The app still holds m2 as its cursor: older rows come, not an error.
      const next = await getCoachTimeline(user.id, { before: m2.id, limit: 5 });
      expect(next.messages.map((m) => m.id)).toEqual([m1.id]);
      expect(next.messages.map((m) => m.id)).not.toContain(m3.id);
    });

    it("never reads past a cursor that is another user's message", async () => {
      const c = await conversation(user.id);
      const mine = await message(c.id, "user", "mine", "2026-12-16T09:00:00Z");
      const other = await createTestUser(tx);
      const theirs = await conversation(other.id);
      const m = await message(theirs.id, "user", "x", "2026-12-16T10:00:00Z");

      const page = await getCoachTimeline(user.id, { before: m.id, limit: 5 });
      expect(page.messages.map((row) => row.id)).toEqual([mine.id]);
    });
  });
});
