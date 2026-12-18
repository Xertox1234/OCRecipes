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
});
