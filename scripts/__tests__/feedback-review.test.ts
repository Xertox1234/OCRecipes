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
} from "../../test/db-test-utils";

vi.mock("../../server/db", () => ({
  get db() {
    return getTestTx();
  },
  pool: { end: vi.fn() },
}));

const { main } = await import("../feedback-review");
const { createChatConversation, createChatMessage, setChatMessageFeedback } =
  await import("../../server/storage/chat");

async function run(argv: string[]) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await main(argv);
  const out = JSON.parse(String(log.mock.calls.at(-1)?.[0]));
  log.mockRestore();
  return out as {
    count: number;
    rows: { messageId: number; before: { content: string }[] }[];
  };
}

describe("feedback-review (Coach v2 step 1)", () => {
  const realUrl = process.env.DATABASE_URL;
  beforeEach(async () => {
    await setupTestTransaction();
    process.env.DATABASE_URL = "postgresql://localhost/test";
  });
  afterEach(async () => {
    process.env.DATABASE_URL = realUrl;
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  it("lists only thumbs-down replies, with the messages before them", async () => {
    const user = await createTestUser(getTestTx());
    const conv = await createChatConversation(user.id, "Chat");
    await createChatMessage(conv.id, user.id, "user", "Seafood lunch?", null);
    const down = await createChatMessage(
      conv.id,
      user.id,
      "assistant",
      "Shrimp salad.",
      null,
    );
    const up = await createChatMessage(
      conv.id,
      user.id,
      "assistant",
      "Tofu bowl.",
      null,
    );
    await createChatMessage(conv.id, user.id, "assistant", "Unrated.", null);
    await setChatMessageFeedback(down.id, user.id, {
      rating: "down",
      reason: "ignored_my_profile",
    });
    await setChatMessageFeedback(up.id, user.id, { rating: "up" });

    const out = await run(["--days", "1"]);

    expect(out.rows.map((r) => r.messageId)).toEqual([down.id]);
    expect(out.rows[0].before.map((m) => m.content)).toEqual([
      "Seafood lunch?",
    ]);
  });

  it("refuses a database that is not local without --allow-prod", async () => {
    process.env.DATABASE_URL = "postgresql://u:p@host.rlwy.net:1/railway";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await main([]);
    expect(err.mock.calls[0]?.[0]).toMatch(/Refusing/);
    expect(log).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    err.mockRestore();
    log.mockRestore();
  });
});
