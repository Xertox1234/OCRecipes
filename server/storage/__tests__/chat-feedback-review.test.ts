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
    const down = await say("assistant", "three");
    await setChatMessageFeedback(down.id, user.id, { rating: "down" });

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
});
