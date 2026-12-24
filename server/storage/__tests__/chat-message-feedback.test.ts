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
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as schema from "@shared/schema";
import { chatMessages } from "@shared/schema";
import {
  SAFETY_CRISIS_FALLBACK_MESSAGE,
  SAFETY_REFUSAL_FALLBACK_MESSAGE,
  STANDARD_SAFETY_MESSAGE,
} from "@shared/constants/coach-safety-messages";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  createChatConversation,
  createChatMessage,
  setChatMessageFeedback,
  clearChatMessageFeedback,
  clearAdjustCardHealthData,
} = await import("../chat");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

async function replyFor(
  userId: string,
  metadata: Record<string, unknown> | null = null,
  role: "user" | "assistant" = "assistant",
) {
  const conv = await createChatConversation(userId, "Chat");
  return createChatMessage(conv.id, userId, role, "Eat more fibre.", metadata);
}

async function metadataOf(id: number) {
  const [row] = await tx
    .select({ metadata: chatMessages.metadata })
    .from(chatMessages)
    .where(eq(chatMessages.id, id));
  return row.metadata as Record<string, unknown> | null;
}

describe("chat message feedback (Coach v2 step 1)", () => {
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

  it("saves the rating on a reply with no metadata yet", async () => {
    const msg = await replyFor(user.id);

    const saved = await setChatMessageFeedback(msg.id, user.id, {
      rating: "up",
    });

    expect(saved).toMatchObject({ rating: "up", at: expect.any(String) });
    expect(await metadataOf(msg.id)).toEqual({
      feedback: { rating: "up", at: saved!.at },
    });
  });

  it("keeps every other metadata key", async () => {
    const msg = await replyFor(user.id, {
      blocks: [{ type: "text" }],
      ai: { requestId: "r1", calls: [], totalCostUsd: 0 },
    });

    await setChatMessageFeedback(msg.id, user.id, {
      rating: "down",
      reason: "ignored_my_profile",
    });

    expect(await metadataOf(msg.id)).toEqual({
      blocks: [{ type: "text" }],
      ai: { requestId: "r1", calls: [], totalCostUsd: 0 },
      feedback: {
        rating: "down",
        reason: "ignored_my_profile",
        at: expect.any(String),
      },
    });
  });

  it("a new rating replaces the old one, reason and all", async () => {
    const msg = await replyFor(user.id);
    await setChatMessageFeedback(msg.id, user.id, {
      rating: "down",
      reason: "unsafe",
    });

    await setChatMessageFeedback(msg.id, user.id, { rating: "up" });

    expect((await metadataOf(msg.id))?.feedback).toEqual({
      rating: "up",
      at: expect.any(String),
    });
  });

  it("clearing removes only the rating, and leaves null when nothing else was there", async () => {
    const withBlocks = await replyFor(user.id, { blocks: [] });
    const bare = await replyFor(user.id);
    for (const m of [withBlocks, bare])
      await setChatMessageFeedback(m.id, user.id, { rating: "up" });

    expect(await clearChatMessageFeedback(withBlocks.id, user.id)).toBe(true);
    expect(await clearChatMessageFeedback(bare.id, user.id)).toBe(true);

    expect(await metadataOf(withBlocks.id)).toEqual({ blocks: [] });
    expect(await metadataOf(bare.id)).toBeNull();
  });

  it("clearing a reply that has no rating is fine", async () => {
    const msg = await replyFor(user.id, { blocks: [] });
    expect(await clearChatMessageFeedback(msg.id, user.id)).toBe(true);
    expect(await metadataOf(msg.id)).toEqual({ blocks: [] });
  });

  it("refuses a reply in someone else's conversation, and leaves it alone", async () => {
    const other = await createTestUser(tx);
    const msg = await replyFor(other.id, { blocks: [] });

    expect(
      await setChatMessageFeedback(msg.id, user.id, { rating: "up" }),
    ).toBeNull();
    expect(await clearChatMessageFeedback(msg.id, user.id)).toBe(false);
    expect(await metadataOf(msg.id)).toEqual({ blocks: [] });
  });

  it("refuses the person's own message — only AI replies are rated", async () => {
    const msg = await replyFor(user.id, null, "user");

    expect(
      await setChatMessageFeedback(msg.id, user.id, { rating: "up" }),
    ).toBeNull();
    expect(await clearChatMessageFeedback(msg.id, user.id)).toBe(false);
    expect(await metadataOf(msg.id)).toBeNull();
  });

  it("refuses a reply that does not exist", async () => {
    expect(
      await setChatMessageFeedback(999999999, user.id, { rating: "up" }),
    ).toBeNull();
    expect(await clearChatMessageFeedback(999999999, user.id)).toBe(false);
  });

  it("health-data withdrawal keeps a rating saved after its read", async () => {
    const card = {
      type: "recipe_adjust",
      avoiding: ["peanut"],
      noted: { dietType: "vegan", servings: 2 },
    };
    const msg = await replyFor(user.id, {
      blocks: [card],
      finder: card,
      ai: { model: "m" },
    });
    // What the withdrawal reads: the row before the rating.
    const stale = [{ id: msg.id, metadata: await metadataOf(msg.id) }];
    await setChatMessageFeedback(msg.id, user.id, { rating: "down" });
    const staleRead = {
      select: () => ({
        from: () => ({ innerJoin: () => ({ where: async () => stale }) }),
      }),
      update: tx.update.bind(tx),
    } as unknown as Parameters<typeof clearAdjustCardHealthData>[1];

    await clearAdjustCardHealthData(user.id, staleRead);

    const cleaned = {
      type: "recipe_adjust",
      avoiding: [],
      noted: { servings: 2 },
    };
    const meta = await metadataOf(msg.id);
    expect(meta).toMatchObject({
      blocks: [cleaned],
      finder: cleaned,
      ai: { model: "m" },
      feedback: { rating: "down" },
    });
  });

  it("health-data withdrawal adds no finder or blocks key a row lacked", async () => {
    const card = { type: "recipe_adjust", avoiding: ["egg"], noted: {} };
    const msg = await replyFor(user.id, { blocks: [card] });

    await clearAdjustCardHealthData(user.id, tx);

    expect(await metadataOf(msg.id)).toEqual({
      blocks: [{ type: "recipe_adjust", avoiding: [], noted: {} }],
    });
  });

  async function replyIn(type: "coach" | "recipe" | "remix", content: string) {
    const conv = await createChatConversation(user.id, "Chat", type);
    return createChatMessage(conv.id, user.id, "assistant", content, {
      feedback: { rating: "up", at: "2026-01-01T00:00:00.000Z" },
    });
  }

  it.each(["recipe", "remix"] as const)(
    "refuses a new rating on a %s chat reply, but still clears an old one",
    async (type) => {
      const msg = await replyIn(type, "Eat more fibre.");

      expect(
        await setChatMessageFeedback(msg.id, user.id, { rating: "down" }),
      ).toBeNull();
      expect(await metadataOf(msg.id)).toMatchObject({
        feedback: { rating: "up" },
      });
      expect(await clearChatMessageFeedback(msg.id, user.id)).toBe(true);
      expect(await metadataOf(msg.id)).toBeNull();
    },
  );

  it.each([
    STANDARD_SAFETY_MESSAGE,
    SAFETY_REFUSAL_FALLBACK_MESSAGE,
    `\n ${SAFETY_CRISIS_FALLBACK_MESSAGE} \n`,
  ])(
    "refuses a new rating on a safety reply, but still clears an old one",
    async (content) => {
      const msg = await replyIn("coach", content);

      expect(
        await setChatMessageFeedback(msg.id, user.id, { rating: "down" }),
      ).toBeNull();
      expect(await clearChatMessageFeedback(msg.id, user.id)).toBe(true);
      expect(await metadataOf(msg.id)).toBeNull();
    },
  );

  it("still rates a Coach reply that only quotes a safety message", async () => {
    const msg = await replyIn("coach", `${STANDARD_SAFETY_MESSAGE} Try oats.`);

    expect(
      await setChatMessageFeedback(msg.id, user.id, { rating: "down" }),
    ).toMatchObject({ rating: "down" });
  });
});
