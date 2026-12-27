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

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const {
  createChatConversation,
  createChatMessage,
  createChatMessageWithLimitCheck,
  deleteChatMessage,
  deleteChatConversation,
  getChatMessages,
} = await import("../chat");
const { deleteCoachChat } = await import("../coach-timeline");
const quotaModule = await import("../chat-quota");
const {
  createFinderUserMessage,
  claimRecipeGeneration,
  claimSpoonacularSearch,
} = quotaModule;
const { refundUndeliveredMessage, settleRegenerate } = await import(
  "../chat-undelivered"
);

let tx: NodePgDatabase<typeof schema>;
let testUser: schema.User;

afterAll(async () => {
  await closeTestPool();
});

// Recipe finder quota (spec §6, R2).
describe("chat quota — recipe finder generation quota and Spoonacular cap", () => {
  const FLOW_A = "11111111-1111-4111-8111-111111111111";
  const FLOW_B = "22222222-2222-4222-8222-222222222222";

  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  it("the daily limit resets at midnight in the STORED timezone, not UTC", async () => {
    const { users, chatMessages } = await import("@shared/schema");
    const { eq } = await import("drizzle-orm");
    const { getDayBounds } = await import("../helpers");
    await getTestTx()
      .update(users)
      .set({ timezone: "Pacific/Kiritimati" })
      .where(eq(users.id, testUser.id));
    const { startOfDay } = getDayBounds(new Date(), "Pacific/Kiritimati");
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    // A typed row one minute before local midnight = yesterday there.
    await getTestTx()
      .insert(chatMessages)
      .values({
        conversationId: conv.id,
        role: "user",
        content: "old",
        createdAt: new Date(startOfDay.getTime() - 60 * 1000),
      });
    const first = await createFinderUserMessage(conv.id, testUser.id, "a", {
      coachDailyLimit: 1,
    });
    expect(first.status).toBe("created");
    // CONTROL: that row is today, so the limit now holds.
    const second = await createFinderUserMessage(conv.id, testUser.id, "b", {
      coachDailyLimit: 1,
    });
    expect(second.status).toBe("limit_reached");
  });

  it("finder-step rows in a recipe conversation never count as generations", async () => {
    const conv = await createChatConversation(testUser.id, "Recipe", "recipe");
    for (const text of ["Mediterranean", "None of these", "Under 20 minutes"]) {
      const r = await createFinderUserMessage(conv.id, testUser.id, text);
      expect(r.status).toBe("created");
    }
    // Limit 1: the three finder rows must not have used it up.
    const legacy = await createChatMessageWithLimitCheck(
      conv.id,
      testUser.id,
      "Make pasta",
      1,
      "recipe",
    );
    expect(legacy).not.toBeNull();
  });

  it("Coach: excludeFinderTaps leaves finder tap rows out of the typed daily limit", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    for (const [i, flowId] of [FLOW_A, FLOW_B].entries()) {
      const r = await createFinderUserMessage(
        coach.id,
        testUser.id,
        `tap ${i}`,
        {
          action: { flowId, type: "offer_yes" },
        },
      );
      expect(r.status).toBe("created");
    }
    // Limit 3: two tap rows + two typed rows (limit − 1 typed).
    for (const text of ["hi", "how am I doing?"]) {
      await createChatMessage(coach.id, testUser.id, "user", text);
    }
    // Without the option (flag off) the taps count: 4 ≥ 3 → rejected.
    expect(
      await createChatMessageWithLimitCheck(
        coach.id,
        testUser.id,
        "one more",
        3,
        "coach",
      ),
    ).toBeNull();
    // With it, only the 2 typed rows count → accepted.
    expect(
      await createChatMessageWithLimitCheck(
        coach.id,
        testUser.id,
        "one more",
        3,
        "coach",
        { excludeFinderTaps: true },
      ),
    ).not.toBeNull();
  });

  it("a claimed Generate counts, and shares the limit with the legacy path", async () => {
    const conv = await createChatConversation(testUser.id, "Recipe", "recipe");
    const r1 = await createFinderUserMessage(conv.id, testUser.id, "Generate", {
      action: { flowId: FLOW_A, type: "generate" },
    });
    if (r1.status !== "created") throw new Error("expected created");
    expect(await claimRecipeGeneration(testUser.id, r1.message.id, 1)).toBe(
      true,
    );

    const r2 = await createFinderUserMessage(conv.id, testUser.id, "Generate", {
      action: { flowId: FLOW_B, type: "generate" },
    });
    if (r2.status !== "created") throw new Error("expected created");
    expect(await claimRecipeGeneration(testUser.id, r2.message.id, 1)).toBe(
      false,
    );
    expect(
      await createChatMessageWithLimitCheck(
        conv.id,
        testUser.id,
        "Make pasta",
        1,
        "recipe",
      ),
    ).toBeNull();
  });

  it("a Coach Generate counts against the same 20/day recipe limit", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    const row = await createChatMessage(
      coach.id,
      testUser.id,
      "user",
      "Generate",
    );
    expect(await claimRecipeGeneration(testUser.id, row.id, 1)).toBe(true);
    const recipeConv = await createChatConversation(
      testUser.id,
      "Recipe",
      "recipe",
    );
    expect(
      await createChatMessageWithLimitCheck(
        recipeConv.id,
        testUser.id,
        "Make pasta",
        1,
        "recipe",
      ),
    ).toBeNull();
  });

  it("control: without a claim, a Coach row does not touch the recipe limit", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    await createChatMessage(coach.id, testUser.id, "user", "How am I doing?");
    const recipeConv = await createChatConversation(
      testUser.id,
      "Recipe",
      "recipe",
    );
    expect(
      await createChatMessageWithLimitCheck(
        recipeConv.id,
        testUser.id,
        "Make pasta",
        1,
        "recipe",
      ),
    ).not.toBeNull();
  });

  it("a repeated action on the same flowId is a duplicate (double tap)", async () => {
    const conv = await createChatConversation(testUser.id, "Recipe", "recipe");
    const first = await createFinderUserMessage(
      conv.id,
      testUser.id,
      "Generate",
      {
        action: { flowId: FLOW_A, type: "generate" },
      },
    );
    const second = await createFinderUserMessage(
      conv.id,
      testUser.id,
      "Generate",
      { action: { flowId: FLOW_A, type: "generate" } },
    );
    expect(first.status).toBe("created");
    expect(second).toEqual({ status: "duplicate" });
    const other = await createFinderUserMessage(
      conv.id,
      testUser.id,
      "None of these",
      { action: { flowId: FLOW_B, type: "none_of_these" } },
    );
    expect(other.status).toBe("created");
  });

  it("enforces the Coach Pro message limit for Coach button taps", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    await createChatMessage(coach.id, testUser.id, "user", "hi");
    const r = await createFinderUserMessage(coach.id, testUser.id, "Generate", {
      action: { flowId: FLOW_A, type: "generate" },
      coachDailyLimit: 1,
    });
    expect(r).toEqual({ status: "limit_reached" });
  });

  it("caps Spoonacular searches per user per day", async () => {
    const conv = await createChatConversation(testUser.id, "Recipe", "recipe");
    const claims: boolean[] = [];
    for (const flowId of [
      FLOW_A,
      FLOW_B,
      "33333333-3333-4333-8333-333333333333",
    ]) {
      const r = await createFinderUserMessage(
        conv.id,
        testUser.id,
        "Search Spoonacular",
        { action: { flowId, type: "search_online" } },
      );
      if (r.status !== "created") throw new Error("expected created");
      claims.push(await claimSpoonacularSearch(testUser.id, r.message.id, 2));
    }
    expect(claims).toEqual([true, true, false]);
  });

  it("another user's searches do not count toward this user's cap", async () => {
    const other = await createTestUser(tx);
    const otherConv = await createChatConversation(
      other.id,
      "Recipe",
      "recipe",
    );
    const o = await createFinderUserMessage(
      otherConv.id,
      other.id,
      "Search Spoonacular",
      { action: { flowId: FLOW_A, type: "search_online" } },
    );
    if (o.status !== "created") throw new Error("expected created");
    expect(await claimSpoonacularSearch(other.id, o.message.id, 1)).toBe(true);

    const conv = await createChatConversation(testUser.id, "Recipe", "recipe");
    const r = await createFinderUserMessage(
      conv.id,
      testUser.id,
      "Search Spoonacular",
      { action: { flowId: FLOW_B, type: "search_online" } },
    );
    if (r.status !== "created") throw new Error("expected created");
    expect(await claimSpoonacularSearch(testUser.id, r.message.id, 1)).toBe(
      true,
    );
  });

  it("cannot claim another user's message", async () => {
    const other = await createTestUser(tx);
    const otherConv = await createChatConversation(
      other.id,
      "Recipe",
      "recipe",
    );
    const o = await createFinderUserMessage(otherConv.id, other.id, "Generate");
    if (o.status !== "created") throw new Error("expected created");
    expect(await claimRecipeGeneration(testUser.id, o.message.id, 20)).toBe(
      false,
    );
  });

  // Pre-flip item 4: a claim must outlive the row it was taken on — the user
  // can delete a message, or a whole conversation (which cascades its rows).
  describe("a claim survives the user deleting its row", () => {
    const deletions = {
      "the message": (ids: { conversationId: number; messageId: number }) =>
        deleteChatMessage(ids.messageId, testUser.id),
      "the whole conversation": (ids: {
        conversationId: number;
        messageId: number;
      }) => deleteChatConversation(ids.conversationId, testUser.id),
    };
    const claims = {
      Generate: claimRecipeGeneration,
      "Spoonacular search": claimSpoonacularSearch,
    };

    for (const [what, remove] of Object.entries(deletions)) {
      for (const [kind, claim] of Object.entries(claims)) {
        it(`${kind}: deleting ${what} does not hand the slot back`, async () => {
          const coach = await createChatConversation(
            testUser.id,
            "Coach",
            "coach",
          );
          const row = await createChatMessage(
            coach.id,
            testUser.id,
            "user",
            kind,
          );
          expect(await claim(testUser.id, row.id, 1)).toBe(true);
          expect(
            await remove({ conversationId: coach.id, messageId: row.id }),
          ).toBe(true);

          const next = await createChatConversation(
            testUser.id,
            "Coach",
            "coach",
          );
          const again = await createChatMessage(
            next.id,
            testUser.id,
            "user",
            kind,
          );
          expect(await claim(testUser.id, again.id, 1)).toBe(false);
        });
      }
    }

    it("control: a deleted claim-free row never blocked the next claim", async () => {
      const coach = await createChatConversation(testUser.id, "Coach", "coach");
      const row = await createChatMessage(coach.id, testUser.id, "user", "Hi");
      expect(await deleteChatConversation(coach.id, testUser.id)).toBe(true);
      const next = await createChatConversation(testUser.id, "Coach", "coach");
      const again = await createChatMessage(
        next.id,
        testUser.id,
        "user",
        "Generate",
      );
      expect(row.id).not.toBe(again.id);
      expect(await claimRecipeGeneration(testUser.id, again.id, 1)).toBe(true);
    });
  });

  it("claiming the same row twice counts once", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    const row = await createChatMessage(
      coach.id,
      testUser.id,
      "user",
      "Generate",
    );
    expect(await claimRecipeGeneration(testUser.id, row.id, 2)).toBe(true);
    expect(await claimRecipeGeneration(testUser.id, row.id, 2)).toBe(true);
    const other = await createChatMessage(
      coach.id,
      testUser.id,
      "user",
      "Generate",
    );
    expect(await claimRecipeGeneration(testUser.id, other.id, 2)).toBe(true);
  });

  it("the disconnect refund deletes a claimed row, and the cap still holds (#1151 review)", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const r = await createFinderUserMessage(
      conv.id,
      testUser.id,
      "Search Spoonacular",
      { action: { flowId: FLOW_A, type: "search_online" } },
    );
    if (r.status !== "created") throw new Error("expected created");
    expect(await claimSpoonacularSearch(testUser.id, r.message.id, 1)).toBe(
      true,
    );
    // The refund (a plain delete) removes the row …
    expect(await deleteChatMessage(r.message.id, testUser.id)).toBe(true);
    // … and the cap still holds for the next tap.
    const next = await createFinderUserMessage(
      conv.id,
      testUser.id,
      "Search Spoonacular",
      { action: { flowId: FLOW_B, type: "search_online" } },
    );
    if (next.status !== "created") throw new Error("expected created");
    expect(await claimSpoonacularSearch(testUser.id, next.message.id, 1)).toBe(
      false,
    );
  });

  it("a refunded Generate still counts against the legacy recipe limit", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    const row = await createChatMessage(
      coach.id,
      testUser.id,
      "user",
      "Generate",
    );
    expect(await claimRecipeGeneration(testUser.id, row.id, 1)).toBe(true);
    expect(await deleteChatMessage(row.id, testUser.id)).toBe(true);
    const recipeConv = await createChatConversation(
      testUser.id,
      "Recipe",
      "recipe",
    );
    expect(
      await createChatMessageWithLimitCheck(
        recipeConv.id,
        testUser.id,
        "Make pasta",
        1,
        "recipe",
      ),
    ).toBeNull();
  });

  it("control: the refund never deletes another user's row", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    const row = await createChatMessage(coach.id, testUser.id, "user", "Hi");
    const other = await createTestUser(tx);
    expect(await deleteChatMessage(row.id, other.id)).toBe(false);
    expect(await deleteChatMessage(row.id, testUser.id)).toBe(true);
  });

  it("rejects a conversation the user does not own", async () => {
    const other = await createTestUser(tx);
    const otherConv = await createChatConversation(
      other.id,
      "Recipe",
      "recipe",
    );
    await expect(
      createFinderUserMessage(otherConv.id, testUser.id, "x"),
    ).rejects.toThrow("Conversation not found");
  });
});

// Coach chat audit 2026-11-24 (H4, M48): the daily message and generation
// limits were counts of live rows, so deleting a message or its conversation
// handed the slot back. Each quota-checked message now records a claim, as
// the finder's Generate already did.
describe("chat quota — a deleted message does not hand its slot back", () => {
  const { REMIX_REFINEMENTS_PER_GENERATION } = quotaModule;

  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  const send = (
    conversationId: number,
    type: "coach" | "recipe" | "remix",
    limit = 1,
  ) =>
    createChatMessageWithLimitCheck(
      conversationId,
      testUser.id,
      "hello",
      limit,
      type,
    );

  const deletions = {
    "the message": (ids: { conversationId: number; messageId: number }) =>
      deleteChatMessage(ids.messageId, testUser.id),
    "the whole conversation": (ids: {
      conversationId: number;
      messageId: number;
    }) => deleteChatConversation(ids.conversationId, testUser.id),
  };

  it("deleting the whole Coach chat does not hand the slot back", async () => {
    const conv = await createChatConversation(testUser.id, "A", "coach");
    expect(await send(conv.id, "coach")).not.toBeNull();
    await deleteCoachChat(testUser.id);
    const next = await createChatConversation(testUser.id, "B", "coach");
    expect(await send(next.id, "coach")).toBeNull();
  });

  for (const type of ["coach", "recipe", "remix"] as const) {
    for (const [what, remove] of Object.entries(deletions)) {
      it(`${type}: deleting ${what} does not hand the slot back`, async () => {
        const conv = await createChatConversation(testUser.id, "A", type);
        const first = await send(conv.id, type);
        expect(first).not.toBeNull();
        expect(
          await remove({ conversationId: conv.id, messageId: first!.id }),
        ).toBe(true);

        const next = await createChatConversation(testUser.id, "B", type);
        expect(await send(next.id, type)).toBeNull();
      });
    }

    it(`${type}: control — the limit holds without any delete`, async () => {
      const conv = await createChatConversation(testUser.id, "A", type);
      expect(await send(conv.id, type)).not.toBeNull();
      const next = await createChatConversation(testUser.id, "B", type);
      expect(await send(next.id, type)).toBeNull();
    });
  }

  it("the disconnect refund hands the slot back, and removes the row", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const first = await send(conv.id, "coach");
    expect(await refundUndeliveredMessage(first!.id, testUser.id)).toBe(true);
    expect(await send(conv.id, "coach")).not.toBeNull();
  });

  it("the refund never touches another user's row", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const first = await send(conv.id, "coach");
    const other = await createTestUser(tx);
    expect(await refundUndeliveredMessage(first!.id, other.id)).toBe(false);
    // Still counted for its owner.
    expect(await send(conv.id, "coach")).toBeNull();
  });

  it("the refund keeps a Generate claim on the row (#1151)", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const first = await send(conv.id, "coach", 5);
    expect(await claimRecipeGeneration(testUser.id, first!.id, 1)).toBe(true);
    expect(await refundUndeliveredMessage(first!.id, testUser.id)).toBe(true);
    const again = await send(conv.id, "coach", 5);
    expect(await claimRecipeGeneration(testUser.id, again!.id, 1)).toBe(false);
  });

  it("a remix conversation created on an earlier day still counts on the day of its first message (M48)", async () => {
    const { chatConversations } = await import("@shared/schema");
    const { eq } = await import("drizzle-orm");
    const old = await createChatConversation(testUser.id, "Old", "remix");
    await getTestTx()
      .update(chatConversations)
      .set({ createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) })
      .where(eq(chatConversations.id, old.id));
    expect(await send(old.id, "remix")).not.toBeNull();

    const fresh = await createChatConversation(testUser.id, "New", "remix");
    expect(await send(fresh.id, "remix")).toBeNull();
  });

  it("remix refinements are free up to a daily bound, then refused (M48)", async () => {
    const conv = await createChatConversation(testUser.id, "Remix", "remix");
    expect(await send(conv.id, "remix")).not.toBeNull();
    for (let i = 0; i < REMIX_REFINEMENTS_PER_GENERATION; i++) {
      expect(
        await send(conv.id, "remix"),
        `refinement ${i + 1}`,
      ).not.toBeNull();
    }
    expect(await send(conv.id, "remix")).toBeNull();
  });
});

// Review of d611fbf56: a Coach finder tap is quota-checked too, so it has to
// keep its slot when deleted, like a typed message.
describe("chat quota — a deleted Coach tap does not hand its slot back", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  const tap = (conversationId: number, limit: number) =>
    createFinderUserMessage(conversationId, testUser.id, "tap", {
      coachDailyLimit: limit,
    });
  const typed = (
    conversationId: number,
    limit: number,
    opts?: { excludeFinderTaps?: boolean },
  ) =>
    createChatMessageWithLimitCheck(
      conversationId,
      testUser.id,
      "typed",
      limit,
      "coach",
      opts,
    );

  it("a deleted tap still counts against the next tap", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const first = await tap(conv.id, 1);
    if (first.status !== "created") throw new Error("expected created");
    expect(await deleteChatMessage(first.message.id, testUser.id)).toBe(true);
    expect((await tap(conv.id, 1)).status).toBe("limit_reached");
  });

  it("a deleted tap still counts against a typed message when taps count", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const first = await tap(conv.id, 1);
    if (first.status !== "created") throw new Error("expected created");
    expect(await deleteChatConversation(conv.id, testUser.id)).toBe(true);
    const next = await createChatConversation(testUser.id, "Coach", "coach");
    expect(await typed(next.id, 1)).toBeNull();
  });

  it("control: with taps left out of the typed limit, a tap claim does not count against it", async () => {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    const first = await tap(conv.id, 5);
    if (first.status !== "created") throw new Error("expected created");
    expect(await deleteChatMessage(first.message.id, testUser.id)).toBe(true);
    expect(await typed(conv.id, 1, { excludeFinderTaps: true })).not.toBeNull();
  });
});

// Regenerate is free (owner decision 2026-11-30): a free user's redo of their
// last message replaces it without spending a new one. Bound to the turn on
// the server — the user's own, latest, same-text row that holds today's
// Coach claim — so it is never a way to get a fresh message.
describe("chat quota — a free Regenerate", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  const send = (conversationId: number, content: string, limit: number) =>
    createChatMessageWithLimitCheck(
      conversationId,
      testUser.id,
      content,
      limit,
      "coach",
    );
  const regenerate = (
    conversationId: number,
    messageId: number,
    content: string,
    limit: number,
    free = true,
    userId = testUser.id,
  ) =>
    createChatMessageWithLimitCheck(
      conversationId,
      userId,
      content,
      limit,
      "coach",
      { regenerate: { messageId, free } },
    );

  /** A free user's 3-message day used up: the last turn has a reply. */
  async function dayUsedUp() {
    const conv = await createChatConversation(testUser.id, "Coach", "coach");
    for (const text of ["one", "two"]) {
      expect(await send(conv.id, text, 3)).not.toBeNull();
      await createChatMessage(conv.id, testUser.id, "assistant", `re ${text}`);
    }
    const last = await send(conv.id, "three", 3);
    if (!last) throw new Error("expected the third message");
    const reply = await createChatMessage(
      conv.id,
      testUser.id,
      "assistant",
      "re three",
    );
    return { conv, last, reply };
  }

  it("at the limit, regenerating the last message gets a reply slot", async () => {
    const { conv, last } = await dayUsedUp();
    // CONTROL: a fresh message is refused.
    expect(await send(conv.id, "four", 3)).toBeNull();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    expect(redo).not.toBeNull();
    expect(redo!.content).toBe("three");
  });

  const contents = async (conversationId: number) =>
    (await getChatMessages(conversationId, 100, testUser.id)).map(
      (m) => m.content,
    );
  const before = ["one", "re one", "two", "re two"];

  const KEY = "33333333-3333-4333-8333-333333333333";
  const answer = (conversationId: number) =>
    createChatMessage(
      conversationId,
      testUser.id,
      "assistant",
      "re three b",
      null,
      KEY,
    );
  /** Ends the redo of `from`, asked again as `before`. */
  const settle = (
    conversationId: number,
    from: number,
    before: number,
    userId = testUser.id,
  ) => settleRegenerate(userId, conversationId, { from, before }, KEY);

  it("replaces the old exchange once the new answer is saved, not before", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    expect(await contents(conv.id)).toEqual([
      ...before,
      "three",
      "re three",
      "three",
    ]);
    await answer(conv.id);
    await settle(conv.id, last.id, redo!.id);
    expect(await contents(conv.id)).toEqual([...before, "three", "re three b"]);
    // Settled twice: nothing more goes.
    await settle(conv.id, last.id, redo!.id);
    expect(await contents(conv.id)).toEqual([...before, "three", "re three b"]);
    expect(await send(conv.id, "four", 3)).toBeNull();
  });

  it("keeps the old exchange when no answer came, and it can be redone", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    await settle(conv.id, last.id, redo!.id);
    expect(await contents(conv.id)).toEqual([...before, "three", "re three"]);
    expect(await send(conv.id, "four", 3)).toBeNull();
    // Still its one free redo: the first gave them nothing.
    expect(await regenerate(conv.id, last.id, "three", 3)).not.toBeNull();
  });

  // A stopped turn still saves its answer while the next message, or a line
  // of a voice call, is written to the same chat.
  it("finds its own answer behind a message saved before it", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    await createChatMessage(conv.id, testUser.id, "user", "next");
    await answer(conv.id);
    await settle(conv.id, last.id, redo!.id);
    expect(await contents(conv.id)).toEqual([
      ...before,
      "three",
      "next",
      "re three b",
    ]);
  });

  it("does not take another reply for its answer", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    await createChatMessage(conv.id, testUser.id, "assistant", "spoken");
    await settle(conv.id, last.id, redo!.id);
    expect(await contents(conv.id)).toEqual([
      ...before,
      "three",
      "re three",
      "spoken",
    ]);
  });

  it.each([true, false])(
    "leaves another user's chat alone (IDOR, answered: %s)",
    async (answered) => {
      const { conv, last } = await dayUsedUp();
      const redo = await regenerate(conv.id, last.id, "three", 3);
      if (answered) await answer(conv.id);
      const other = await createTestUser(tx);
      const all = await contents(conv.id);
      await settle(conv.id, last.id, redo!.id, other.id);
      expect(await contents(conv.id)).toEqual(all);
    },
  );

  it("the Coach reads the chat without the exchange being replaced", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    const read = await getChatMessages(conv.id, 3, testUser.id, {
      from: last.id,
      before: redo!.id,
    });
    expect(read.map((m) => m.content)).toEqual(["two", "re two", "three"]);
  });

  it("a fourth fresh message is still refused after a free redo", async () => {
    const { conv, last } = await dayUsedUp();
    expect(await regenerate(conv.id, last.id, "three", 3)).not.toBeNull();
    expect(await send(conv.id, "four", 3)).toBeNull();
    const other = await createChatConversation(testUser.id, "B", "coach");
    expect(await send(other.id, "four", 3)).toBeNull();
  });

  it("one free redo per message: redoing the redo at the limit is refused", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    await createChatMessage(conv.id, testUser.id, "assistant", "re three b");
    expect(await regenerate(conv.id, redo!.id, "three", 3)).toBeNull();
    // A refused redo deletes nothing.
    const { chatMessages } = await import("@shared/schema");
    const { eq } = await import("drizzle-orm");
    const kept = await getTestTx()
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(eq(chatMessages.id, redo!.id));
    expect(kept).toHaveLength(1);
  });

  it("a refunded free redo does not hand a slot back", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    expect(await refundUndeliveredMessage(redo!.id, testUser.id)).toBe(true);
    expect(await send(conv.id, "four", 3)).toBeNull();
  });

  it("deleting a free redo does not hand a slot back", async () => {
    const { conv, last } = await dayUsedUp();
    const redo = await regenerate(conv.id, last.id, "three", 3);
    expect(await deleteChatMessage(redo!.id, testUser.id)).toBe(true);
    expect(await send(conv.id, "four", 3)).toBeNull();
  });

  it("a redo that is not free (Pro) takes the normal limit check", async () => {
    const { conv, last } = await dayUsedUp();
    expect(await regenerate(conv.id, last.id, "three", 3, false)).toBeNull();
    // Under the limit it goes through and spends a message, as before.
    const redo = await regenerate(conv.id, last.id, "three", 4, false);
    expect(redo).not.toBeNull();
    expect(await send(conv.id, "four", 4)).toBeNull();
  });

  it("refuses a different question in place of the regenerated one", async () => {
    const { conv, last } = await dayUsedUp();
    const { RegenerateTargetError } = await import("../chat-errors");
    await expect(
      regenerate(conv.id, last.id, "something new", 3),
    ).rejects.toBeInstanceOf(RegenerateTargetError);
  });

  it("refuses a message that is not the conversation's latest question", async () => {
    const { conv } = await dayUsedUp();
    const { chatMessages } = await import("@shared/schema");
    const { eq, and } = await import("drizzle-orm");
    const [first] = await getTestTx()
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.conversationId, conv.id),
          eq(chatMessages.content, "one"),
        ),
      );
    const { RegenerateTargetError } = await import("../chat-errors");
    await expect(
      regenerate(conv.id, first.id, "one", 3),
    ).rejects.toBeInstanceOf(RegenerateTargetError);
  });

  it("refuses another user's message (IDOR)", async () => {
    const { conv, last } = await dayUsedUp();
    const other = await createTestUser(tx);
    const otherConv = await createChatConversation(other.id, "Mine", "coach");
    const { RegenerateTargetError } = await import("../chat-errors");
    // Their own conversation, the victim's message id.
    await expect(
      regenerate(otherConv.id, last.id, "three", 3, true, other.id),
    ).rejects.toBeInstanceOf(RegenerateTargetError);
    // The victim's conversation: not theirs at all.
    expect(
      await regenerate(conv.id, last.id, "three", 3, true, other.id),
    ).toBeNull();
    // CONTROL: the owner's redo still works, so nothing was touched.
    expect(await regenerate(conv.id, last.id, "three", 3)).not.toBeNull();
  });

  it("a message from an earlier day is not a free redo", async () => {
    const { recipeFinderClaims } = await import("@shared/schema");
    const { eq } = await import("drizzle-orm");
    const { conv, last } = await dayUsedUp();
    await getTestTx()
      .update(recipeFinderClaims)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(recipeFinderClaims.messageId, last.id));
    // Two of today's three claims remain, plus three rows today: at the limit.
    expect(await regenerate(conv.id, last.id, "three", 3)).toBeNull();
  });
});

// L137: one count for the Coach daily limit, used by both the typed path
// (createChatMessageWithLimitCheck) and the tap path (createFinderUserMessage).
describe("countCoachMessagesToday", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
    testUser = await createTestUser(tx);
  });

  afterEach(async () => {
    await rollbackTestTransaction();
  });

  // The helper runs inside the caller's locked transaction; here, a savepoint.
  const count = (excludeFinderTaps: boolean) =>
    tx.transaction((t) =>
      quotaModule.countCoachMessagesToday(t, testUser.id, {
        excludeFinderTaps,
      }),
    );

  it("counts today's user rows in Coach chats only, taps included unless left out", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    const recipe = await createChatConversation(testUser.id, "Chef", "recipe");
    await createChatMessage(coach.id, testUser.id, "user", "typed");
    await createChatMessage(coach.id, testUser.id, "assistant", "reply");
    await createChatMessage(recipe.id, testUser.id, "user", "other chat");
    const t = await createFinderUserMessage(coach.id, testUser.id, "tap", {});
    if (t.status !== "created") throw new Error("expected created");
    expect(await count(false)).toBe(2);
    expect(await count(true)).toBe(1);
  });

  it("never counts below today's claims", async () => {
    const coach = await createChatConversation(testUser.id, "Coach", "coach");
    const sent = await createChatMessageWithLimitCheck(
      coach.id,
      testUser.id,
      "typed",
      5,
      "coach",
    );
    if (!sent) throw new Error("expected a message");
    expect(await deleteChatMessage(sent.id, testUser.id)).toBe(true);
    expect(await count(true)).toBe(1);
  });
});
