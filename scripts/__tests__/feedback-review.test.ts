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
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// What the server says about itself; each test decides whether it matches a
// data directory on this machine (CI's own Postgres files are not readable).
const identity = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("../../server/storage/chat-feedback-review", async (orig) => ({
  ...(await orig<object>()),
  getDatabaseServerIdentity: identity.get,
}));

vi.mock("../../server/db", () => ({
  get db() {
    return getTestTx();
  },
  pool: { end: vi.fn() },
}));

const { main } = await import("../feedback-review");

const dataDirectory = mkdtempSync(join(tmpdir(), "feedback-review-pg-"));
const PID_FILE = "123\n/data\n1797000000\n5432\n";
writeFileSync(join(dataDirectory, "postmaster.pid"), PID_FILE);
const { chatMessages } = await import("@shared/schema");
const { eq } = await import("drizzle-orm");
const { createChatConversation, createChatMessage, setChatMessageFeedback } =
  await import("../../server/storage/chat");

async function run(argv: string[]) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await main(argv, () => false);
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
    identity.get.mockReset();
    identity.get.mockResolvedValue({ dataDirectory, pidFile: PID_FILE });
  });
  afterEach(async () => {
    process.env.DATABASE_URL = realUrl;
    // Restored here, not at the end of a test, so a failed expect can't
    // leave console mocked or the exit code set for the tests after it.
    vi.restoreAllMocks();
    process.exitCode = undefined;
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    rmSync(dataDirectory, { recursive: true, force: true });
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
    await main([], () => false);
    expect(err.mock.calls[0]?.[0]).toMatch(/Refusing/);
    expect(log).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each([
    [
      "its data directory is not on this machine",
      { dataDirectory: "/nonexistent/pgdata", pidFile: PID_FILE },
    ],
    [
      "another server's files sit at the same path here",
      { dataDirectory, pidFile: "999\n/data\n1700000000\n5432\n" },
    ],
    ["it will not say where it is", null],
  ])(
    "refuses a localhost URL (a port-forward) when %s",
    async (_why, answer) => {
      identity.get.mockResolvedValue(answer);
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await main([], () => false);
      expect(err.mock.calls[0]?.[0]).toMatch(/Refusing/);
      expect(log).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    },
  );

  it("refuses to write the report into a file", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await main(["--allow-prod"], () => true);
    expect(err.mock.calls[0]?.[0]).toMatch(/Refusing/);
    expect(log).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("lists by rating time, newest first, and skips a rating with a bad time", async () => {
    const user = await createTestUser(getTestTx());
    const conv = await createChatConversation(user.id, "Chat");
    const reply = (text: string) =>
      createChatMessage(conv.id, user.id, "assistant", text, null);
    const older = await reply("Older reply, rated just now.");
    const newer = await reply("Newer reply, rated an hour ago.");
    const broken = await reply("Rating with a time that is not a date.");
    const rate = (id: number, at: string) =>
      getTestTx()
        .update(chatMessages)
        .set({ metadata: { feedback: { rating: "down", at } } })
        .where(eq(chatMessages.id, id));
    await rate(older.id, new Date().toISOString());
    await rate(newer.id, new Date(Date.now() - 3_600_000).toISOString());
    await rate(broken.id, "not a date");

    const out = await run(["--days", "1", "--context", "0"]);

    expect(out.rows.map((r) => r.messageId)).toEqual([older.id, newer.id]);
  });
});
