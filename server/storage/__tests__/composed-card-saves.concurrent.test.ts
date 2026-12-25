/**
 * Taps on one button at the same moment save once.
 *
 * Like the other `*.concurrent.test.ts` files, this does NOT mock `../../db`:
 * the savepoint harness has one connection, which cannot race. Without the
 * lock on the message, READ COMMITTED lets every tap look for an earlier save,
 * find none, and save.
 *
 * Rows are committed; the user's delete in `afterAll` takes them all.
 */
import { describe, it, expect, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db, pool } from "../../db";
import {
  chatConversations,
  chatMessages,
  coachWriteCards,
  users,
} from "@shared/schema";
import { saveFromComposedCard } from "../composed-card-saves";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) {
    await db.delete(users).where(eq(users.id, id));
  }
  await pool.end();
});

describe("saveFromComposedCard under simultaneous taps", () => {
  it("runs the save once and gives every tap that one row", async () => {
    const [user] = await db
      .insert(users)
      .values({
        username: `composed_${crypto.randomUUID()}`,
        email: `composed_${crypto.randomUUID()}@test.invalid`,
        password: "hashed_password_placeholder",
      })
      .returning({ id: users.id });
    createdUserIds.push(user.id);
    const [conversation] = await db
      .insert(chatConversations)
      .values({ userId: user.id, title: "Coach", type: "coach" })
      .returning();
    const [message] = await db
      .insert(chatMessages)
      .values({
        conversationId: conversation.id,
        role: "assistant",
        content: "Here.",
      })
      .returning();

    let performed = 0;
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        saveFromComposedCard(
          {
            userId: user.id,
            conversationId: conversation.id,
            kind: "plan",
            payload: {},
            key: {
              messageId: message.id,
              blockIndex: 0,
              buttonId: "main",
              choice: 0,
            },
          },
          async () => {
            performed += 1;
            // Long enough for the other taps to be waiting on this one.
            await new Promise((done) => setTimeout(done, 100));
            return {};
          },
        ),
      ),
    );

    expect(performed).toBe(1);
    expect(results.map((r) => r?.status).sort()).toEqual([
      "already_saved",
      "already_saved",
      "already_saved",
      "already_saved",
      "saved",
    ]);
    expect(new Set(results.map((r) => r?.card.id)).size).toBe(1);
    expect(
      await db
        .select({ id: coachWriteCards.id })
        .from(coachWriteCards)
        .where(eq(coachWriteCards.userId, user.id)),
    ).toHaveLength(1);
  });
});
