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

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { getDownRatedReplies, getMessagesBefore } = await import(
  "../chat-feedback-review"
);
const { createChatConversation, createChatMessage, setChatMessageFeedback } =
  await import("../chat");

describe("chat feedback review reads", () => {
  beforeEach(async () => {
    await setupTestTransaction();
  });
  afterEach(async () => {
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  it("returns thumbs-down replies and the messages before one, newest first", async () => {
    const user = await createTestUser(getTestTx());
    const conv = await createChatConversation(user.id, "Chat");
    const say = (role: "user" | "assistant", text: string) =>
      createChatMessage(conv.id, user.id, role, text, null);
    await say("user", "one");
    await say("assistant", "two");

    // Rows each filter must leave out. The other chat's message is written
    // here so its id falls between "two" and the thumbs-down reply.
    const other = await createChatConversation(user.id, "Other chat");
    await createChatMessage(other.id, user.id, "assistant", "elsewhere", null);
    const down = await say("assistant", "three");
    await setChatMessageFeedback(down.id, user.id, { rating: "down" });
    const up = await say("assistant", "liked");
    await setChatMessageFeedback(up.id, user.id, { rating: "up" });
    const rating = (at: string) => ({ feedback: { rating: "down", at } });
    const sayRated = (role: "user" | "assistant", text: string, at: string) =>
      createChatMessage(conv.id, user.id, role, text, rating(at));
    await sayRated("assistant", "rated long ago", "2000-01-01T00:00:00.000Z");
    await sayRated("user", "not a reply", new Date().toISOString());

    // The read spans every user, so look at this conversation's rows only.
    const rated = await getDownRatedReplies(
      new Date(Date.now() - 60_000),
      1000,
    );
    expect(
      rated.filter((r) => r.conversationId === conv.id).map((r) => r.id),
    ).toEqual([down.id]);

    const before = await getMessagesBefore(conv.id, down.id, 1);
    expect(before.map((m) => m.content)).toEqual(["two"]);
  });

  it("leaves out rated replies from recipe and remix chats", async () => {
    const user = await createTestUser(getTestTx());
    const at = new Date().toISOString();
    const ratedIn = async (type: "coach" | "recipe" | "remix") => {
      const conv = await createChatConversation(user.id, type, type);
      return createChatMessage(conv.id, user.id, "assistant", "reply", {
        feedback: { rating: "down", at },
      });
    };
    const coach = await ratedIn("coach");
    const others = [await ratedIn("recipe"), await ratedIn("remix")];

    const ids = (
      await getDownRatedReplies(new Date(Date.now() - 60_000), 1000)
    ).map((r) => r.id);

    expect(ids).toContain(coach.id);
    for (const other of others) expect(ids).not.toContain(other.id);
  });
});
