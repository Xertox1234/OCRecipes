/**
 * Multi-connection test: two phones can open the Coach at the same moment.
 * This does NOT mock `../../db`: the savepoint harness forces one connection,
 * which cannot race. Rows are committed and removed in `afterAll` (they cascade
 * from the user).
 */
import crypto from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  chatConversations,
  chatDaySummaries,
  chatMessages,
  userProfiles,
  users,
} from "@shared/schema";
import { db, pool } from "../../db";
import { claimNextDayNote, forgetDayNotes } from "../day-notes";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) {
    await db.delete(users).where(eq(users.id, id));
  }
  await pool.end();
});

async function userWithChat(): Promise<string> {
  const tag = crypto.randomUUID();
  const [user] = await db
    .insert(users)
    .values({
      username: `day_notes_${tag}`,
      email: `day_notes_${tag}@test.invalid`,
      password: "hashed_password_placeholder",
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  await db.insert(userProfiles).values({
    userId: user.id,
    healthDataConsentAt: new Date("2026-01-01T00:00:00Z"),
  });
  const [chat] = await db
    .insert(chatConversations)
    .values({ userId: user.id, title: "t", type: "coach" })
    .returning({ id: chatConversations.id });
  await db.insert(chatMessages).values({
    conversationId: chat.id,
    role: "user",
    content: "Dinner ideas?",
    createdAt: new Date("2026-12-23T17:00:00Z"),
  });
  return user.id;
}
const claim = (userId: string) =>
  claimNextDayNote(userId, {
    tz: "America/Phoenix",
    now: new Date("2026-12-24T18:00:00Z"),
  });

describe("claimNextDayNote: concurrent multi-connection safety", () => {
  // An account delete takes the users row, then the rows that hang on it. A
  // claim that held the profile and then needed the users row would deadlock.
  it("waits for an account being deleted before it locks anything", async () => {
    const userId = await userWithChat();
    const deleting = await pool.connect();
    try {
      await deleting.query("BEGIN");
      await deleting.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [
        userId,
      ]);
      const { rows: self } = await deleting.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid",
      );
      const claimed = claim(userId);
      claimed.catch(() => undefined);
      await vi.waitFor(
        async () => {
          const { rows } = await pool.query(
            "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
            [self[0].pid],
          );
          expect(rows.length).toBeGreaterThan(0);
        },
        { timeout: 5_000 },
      );
      // Fails at once if the waiting claim holds the profile.
      await deleting.query(
        "SELECT 1 FROM user_profiles WHERE user_id = $1 FOR UPDATE NOWAIT",
        [userId],
      );
      await deleting.query("DELETE FROM users WHERE id = $1", [userId]);
      await deleting.query("COMMIT");
      expect(await claimed).toBeNull();
    } finally {
      deleting.release();
    }
  });

  it("gives one day to one writer", async () => {
    const userId = await userWithChat();
    const claims = await Promise.all(
      Array.from({ length: 5 }, () => claim(userId)),
    );
    expect(claims.filter(Boolean).map((c) => c?.day)).toEqual(["2026-12-23"]);
  });
});

describe("forgetDayNotes: concurrent multi-connection safety", () => {
  // The row of a claim that hasn't committed can't be seen by an update that
  // doesn't wait for it, and its note would be saved after "Forget all".
  it("waits for a note being claimed, and forgets it too", async () => {
    const userId = await userWithChat();
    const claiming = await pool.connect();
    try {
      await claiming.query("BEGIN");
      await claiming.query(
        "SELECT 1 FROM user_profiles WHERE user_id = $1 FOR UPDATE",
        [userId],
      );
      await claiming.query(
        "INSERT INTO chat_day_summaries (user_id, day, state) VALUES ($1, '2026-12-23', 'writing')",
        [userId],
      );
      const forgotten = forgetDayNotes(userId);
      forgotten.catch(() => undefined);
      // Long enough for a forget that doesn't wait to be done.
      await Promise.race([
        forgotten,
        new Promise((resolve) => setTimeout(resolve, 300)),
      ]);
      await claiming.query("COMMIT");
      await forgotten;
      const rows = await db
        .select({ state: chatDaySummaries.state })
        .from(chatDaySummaries)
        .where(eq(chatDaySummaries.userId, userId));
      expect(rows).toEqual([{ state: "deleted" }]);
    } finally {
      claiming.release();
    }
  });
});
