/**
 * Multi-connection test: two phones can open the Coach at the same moment.
 * This does NOT mock `../../db`: the savepoint harness forces one connection,
 * which cannot race. Rows are committed and removed in `afterAll` (they cascade
 * from the user).
 */
import crypto from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  chatConversations,
  chatMessages,
  userProfiles,
  users,
} from "@shared/schema";
import { db, pool } from "../../db";
import { claimNextDayNote } from "../day-notes";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) {
    await db.delete(users).where(eq(users.id, id));
  }
  await pool.end();
});

describe("claimNextDayNote: concurrent multi-connection safety", () => {
  it("gives one day to one writer", async () => {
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

    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimNextDayNote(user.id, {
          tz: "America/Phoenix",
          now: new Date("2026-12-24T18:00:00Z"),
        }),
      ),
    );
    expect(claims.filter(Boolean).map((c) => c?.day)).toEqual(["2026-12-23"]);
  });
});
