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
import {
  aiSends,
  chatConversations,
  chatDaySummaries,
  chatMessages,
  chatSearchLines,
  coachNotebook,
  coachResponseCache,
} from "@shared/schema";
import { eq, sql } from "drizzle-orm";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  getOrCreateMainCoachConversation,
  deleteCoachChat,
  getCoachTimeline,
  isMainCoachConversation,
} = await import("../coach-timeline");
const { createChatMessage } = await import("../chat");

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

  describe("deleteCoachChat", () => {
    it("deletes every Coach chat of this user, and nothing else", async () => {
      const other = await createTestUser(tx);
      const main = await getOrCreateMainCoachConversation(user.id);
      const old = await conversation(user.id);
      const kept = [
        await conversation(user.id, "recipe"),
        await conversation(user.id, "remix"),
        await conversation(other.id),
      ];
      const day = "2026-12-01T10:00:00Z";
      const said = await message(main.id, "user", "a sore knee", day);
      await message(old.id, "user", "older", day);
      await tx
        .insert(chatSearchLines)
        .values({ messageId: said.id, kind: "meals", text: "Soup" });

      await deleteCoachChat(user.id);

      const left = await tx
        .select({ id: chatConversations.id })
        .from(chatConversations)
        .where(sql`${chatConversations.userId} IN (${user.id}, ${other.id})`);
      expect(left.map((c) => c.id).sort()).toEqual(
        kept.map((c) => c.id).sort(),
      );
      const page = await getCoachTimeline(user.id, { limit: 50 });
      expect(page.messages).toEqual([]);
      const lines = await tx
        .select()
        .from(chatSearchLines)
        .where(eq(chatSearchLines.messageId, said.id));
      expect(lines).toEqual([]);
      // The next visit starts a new one.
      const next = await getOrCreateMainCoachConversation(user.id);
      expect(next.id).not.toBe(main.id);
    });

    it("deletes the kept copies of its answers, only this user's", async () => {
      const other = await createTestUser(tx);
      for (const { id } of [user, other]) {
        await tx.insert(coachResponseCache).values({
          userId: id,
          questionHash: `hash-${id}`,
          question: "How is my protein?",
          response: "Low this week.",
          expiresAt: new Date(Date.now() + 86_400_000),
        });
      }
      await deleteCoachChat(user.id);
      const left = await tx.select().from(coachResponseCache);
      expect(left.some((r) => r.userId === user.id)).toBe(false);
      expect(left.some((r) => r.userId === other.id)).toBe(true);
    });

    it("keeps the notes and the list of what was sent to AI", async () => {
      const main = await getOrCreateMainCoachConversation(user.id);
      const asked = await message(
        main.id,
        "user",
        "hi",
        "2026-12-01T10:00:00Z",
      );
      await tx
        .insert(coachNotebook)
        .values({ userId: user.id, type: "goal", content: "Eat more fish" });
      await tx.insert(chatDaySummaries).values({
        userId: user.id,
        day: "2026-12-01",
        state: "ready",
        text: "Talked about fish.",
      });
      await tx.insert(aiSends).values({
        userId: user.id,
        requestId: "r1",
        occasion: "coach",
        messageId: asked.id,
      });

      await deleteCoachChat(user.id);

      expect(
        await tx
          .select()
          .from(coachNotebook)
          .where(eq(coachNotebook.userId, user.id)),
      ).toHaveLength(1);
      expect(
        await tx
          .select()
          .from(chatDaySummaries)
          .where(eq(chatDaySummaries.userId, user.id)),
      ).toHaveLength(1);
      const sends = await tx
        .select()
        .from(aiSends)
        .where(eq(aiSends.userId, user.id));
      expect(sends.map((s) => s.messageId)).toEqual([null]);
    });

    it("leaves a reply still being written nowhere to be saved", async () => {
      const main = await getOrCreateMainCoachConversation(user.id);
      await deleteCoachChat(user.id);
      await expect(
        createChatMessage(main.id, user.id, "assistant", "Too late"),
      ).rejects.toThrow();
    });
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

    describe("jumping into the past", () => {
      /** Nine hourly messages, by turns in two conversations: m1 to m9. */
      async function hourly() {
        const a = await conversation(user.id);
        const b = await conversation(user.id);
        const all = [];
        for (let h = 1; h <= 9; h++) {
          all.push(
            await message(
              h % 2 ? a.id : b.id,
              h % 2 ? "user" : "assistant",
              `m${h}`,
              `2026-12-16T0${h}:00:00Z`,
            ),
          );
        }
        return all;
      }
      const read = async (
        opts: Omit<Parameters<typeof getCoachTimeline>[1], "limit">,
        limit = 3,
      ) => {
        const page = await getCoachTimeline(user.id, { ...opts, limit });
        return [
          page.messages.map((m) => m.content).join(" "),
          page.hasMore,
          page.hasNewer,
        ];
      };

      it("says whether newer messages wait, also for the pages there were", async () => {
        const all = await hourly();
        expect(await read({})).toEqual(["m9 m8 m7", true, false]);
        expect(await read({ before: all[3].id })).toEqual([
          "m3 m2 m1",
          false,
          true,
        ]);
      });

      it("reads the messages right after one, newest first", async () => {
        const all = await hourly();
        expect(await read({ after: all[2].id })).toEqual([
          "m6 m5 m4",
          true,
          true,
        ]);
        expect(await read({ after: all[5].id })).toEqual([
          "m9 m8 m7",
          true,
          false,
        ]);
        expect(await read({ after: all[8].id })).toEqual(["", true, false]);
      });

      it("opens around a message, with it in the page", async () => {
        const all = await hourly();
        expect(await read({ around: all[4].id }, 4)).toEqual([
          "m7 m6 m5 m4",
          true,
          true,
        ]);
        expect(await read({ around: all[0].id }, 4)).toEqual([
          "m3 m2 m1",
          false,
          true,
        ]);
        expect(await read({ around: all[8].id }, 4)).toEqual([
          "m9 m8",
          true,
          false,
        ]);
        expect(await read({ around: all[4].id }, 1)).toEqual([
          "m5",
          true,
          true,
        ]);
      });

      it("opens at the first message from a moment on", async () => {
        await hourly();
        const from = (at: string) => read({ from: new Date(at) });
        expect(await from("2026-12-16T04:00:00Z")).toEqual([
          "m6 m5 m4",
          true,
          true,
        ]);
        expect(await from("2026-12-16T00:00:00Z")).toEqual([
          "m3 m2 m1",
          false,
          true,
        ]);
        expect(await from("2026-12-17T00:00:00Z")).toEqual(["", true, false]);
      });

      it("keeps rows that differ from the anchor only by microseconds", async () => {
        const c = await conversation(user.id);
        const ids = [];
        for (const n of [1, 2, 3]) {
          const m = await message(c.id, "user", `u${n}`, "2026-12-16T09:00Z");
          await tx.execute(
            sql`UPDATE chat_messages SET created_at = '2026-12-16 09:00:00.00000'::timestamptz + ${n} * interval '1 microsecond' WHERE id = ${m.id}`,
          );
          ids.push(m.id);
        }
        expect((await read({ after: ids[0] }))[0]).toBe("u3 u2");
        expect((await read({ around: ids[1] }, 4))[0]).toBe("u3 u2 u1");
      });

      it("promises nothing beyond a deleted message at either end", async () => {
        const all = await hourly();
        await tx
          .delete(chatMessages)
          .where(sql`id IN (${all[0].id}, ${all[8].id})`);
        expect(await read({ before: all[8].id })).toEqual([
          "m8 m7 m6",
          true,
          false,
        ]);
        expect(await read({ after: all[0].id })).toEqual([
          "m4 m3 m2",
          false,
          true,
        ]);
      });

      it("opens where a deleted message was, and never shows another user's", async () => {
        const all = await hourly();
        await tx.delete(chatMessages).where(sql`id = ${all[4].id}`);
        expect((await read({ around: all[4].id }, 4))[0]).toBe("m7 m6 m4 m3");
        expect((await read({ after: all[4].id }))[0]).toBe("m8 m7 m6");
        expect(await read({ before: all[4].id })).toEqual([
          "m4 m3 m2",
          true,
          true,
        ]);

        const other = await createTestUser(tx);
        const theirs = await conversation(other.id);
        const x = await message(theirs.id, "user", "x", "2026-12-16T05:00:00Z");
        expect(await read({ around: x.id }, 4)).toEqual(["m9 m8", true, false]);
        expect(await read({ after: x.id })).toEqual(["", true, false]);
      });
    });
  });
});
