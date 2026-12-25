/**
 * Multi-connection test: one event's AI requests can leave at the same moment.
 * This does NOT mock `../../db`: the savepoint harness forces one connection,
 * which cannot race. Rows are committed and removed in `afterAll` (they cascade
 * from the user).
 */
import crypto from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { chatConversations, chatMessages, users } from "@shared/schema";
import { db, pool } from "../../db";
import { listAiSends, recordAiSend } from "../ai-sends";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) {
    await db.delete(users).where(eq(users.id, id));
  }
  await pool.end();
});

describe("recordAiSend: concurrent multi-connection safety", () => {
  it("keeps the entry when its message is being deleted at that moment", async () => {
    const tag = crypto.randomUUID();
    const [user] = await db
      .insert(users)
      .values({
        username: `ai_sends_deleted_${tag}`,
        email: `ai_sends_deleted_${tag}@test.invalid`,
        password: "hashed_password_placeholder",
      })
      .returning({ id: users.id });
    createdUserIds.push(user.id);
    const [chat] = await db
      .insert(chatConversations)
      .values({ userId: user.id, title: "t", type: "coach" })
      .returning({ id: chatConversations.id });
    const [message] = await db
      .insert(chatMessages)
      .values({ conversationId: chat.id, role: "user", content: "hi" })
      .returning({ id: chatMessages.id });

    const deleting = await pool.connect();
    try {
      await deleting.query("BEGIN");
      await deleting.query("DELETE FROM chat_messages WHERE id = $1", [
        message.id,
      ]);
      const recorded = recordAiSend({
        userId: user.id,
        requestId: tag,
        occasion: "coach",
        sent: ["message"],
        lookedUp: [],
        companies: ["OpenRouter"],
        messageId: message.id,
      });
      recorded.catch(() => undefined);
      // Commit only once the insert is waiting for the delete.
      await vi.waitFor(
        async () => {
          const { rows } = await pool.query(
            "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'insert into \"ai_sends\"%'",
          );
          expect(rows.length).toBeGreaterThan(0);
        },
        { timeout: 5_000 },
      );
      await deleting.query("COMMIT");
      await recorded;
    } finally {
      deleting.release();
    }
    const { sends } = await listAiSends(user.id);
    expect(sends).toMatchObject([{ messageId: null, sent: ["message"] }]);
  });

  it("loses nothing when requests of one event arrive together", async () => {
    const tag = crypto.randomUUID();
    const [user] = await db
      .insert(users)
      .values({
        username: `ai_sends_concurrent_${tag}`,
        email: `ai_sends_concurrent_${tag}@test.invalid`,
        password: "hashed_password_placeholder",
      })
      .returning({ id: users.id });
    createdUserIds.push(user.id);
    const kinds = ["a", "b", "c", "d", "e", "f"];
    for (let i = 0; i < 5; i++) {
      await Promise.all(
        kinds.map((kind) =>
          recordAiSend({
            userId: user.id,
            requestId: `request-${i}`,
            occasion: "coach",
            sent: [kind],
            lookedUp: [kind],
            companies: [kind],
            messageId: null,
          }),
        ),
      );
    }
    const { sends } = await listAiSends(user.id);
    expect(sends).toHaveLength(5);
    for (const s of sends) {
      expect([...s.sent].sort()).toEqual(kinds);
      expect([...s.lookedUp].sort()).toEqual(kinds);
      expect([...s.companies].sort()).toEqual(kinds);
    }
  });
});
