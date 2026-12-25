/**
 * Multi-connection test: one event's AI requests can leave at the same moment.
 * This does NOT mock `../../db`: the savepoint harness forces one connection,
 * which cannot race. Rows are committed and removed in `afterAll` (they cascade
 * from the user).
 */
import crypto from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { users } from "@shared/schema";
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
