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
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  AI_SHARING_VERSION,
  UNVERSIONED_AI_SHARING_VERSION,
} from "@shared/lib/ai-sharing";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { getAiSharingStatus, isAiSharingAllowed, setAiSharing } = await import(
  "../ai-sharing"
);

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

async function row() {
  const [r] = await tx.select().from(users).where(eq(users.id, user.id));
  return r;
}

// Privacy audit H3 — the record behind "ask first, no AI call on Not now".
describe("AI-sharing permission storage", () => {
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

  it("a new account has not been asked and is not allowed", async () => {
    expect(await getAiSharingStatus(user.id)).toEqual({
      allowed: false,
      answered: false,
      version: null,
    });
    expect(await isAiSharingAllowed(user.id)).toBe(false);
  });

  it("allowing stamps the time and the disclosure version", async () => {
    const status = await setAiSharing(user.id, true, AI_SHARING_VERSION);

    expect(status).toEqual({
      allowed: true,
      answered: true,
      version: AI_SHARING_VERSION,
    });
    expect(await isAiSharingAllowed(user.id)).toBe(true);
    const r = await row();
    expect(r.aiSharingAllowedAt).toBeInstanceOf(Date);
    expect(r.aiSharingVersion).toBe(AI_SHARING_VERSION);
    expect(r.aiSharingHistory).toEqual([
      { event: "granted", at: expect.any(String), version: AI_SHARING_VERSION },
    ]);
  });

  it("a repeated no does not grow the history", async () => {
    await setAiSharing(user.id, false, AI_SHARING_VERSION);
    await setAiSharing(user.id, false, AI_SHARING_VERSION);
    await setAiSharing(user.id, true, AI_SHARING_VERSION);
    await setAiSharing(user.id, false, AI_SHARING_VERSION);
    await setAiSharing(user.id, false, AI_SHARING_VERSION);

    expect((await row()).aiSharingHistory.map((e) => e.event)).toEqual([
      "declined",
      "granted",
      "withdrawn",
    ]);
  });

  it("allowing twice keeps the first record", async () => {
    await setAiSharing(user.id, true, AI_SHARING_VERSION);
    const first = await row();
    await setAiSharing(user.id, true, AI_SHARING_VERSION);
    const second = await row();

    expect(second.aiSharingAllowedAt).toEqual(first.aiSharingAllowedAt);
    expect(second.aiSharingHistory).toHaveLength(1);
  });

  it('"Not now" before any yes is recorded as declined', async () => {
    const status = await setAiSharing(user.id, false, AI_SHARING_VERSION);

    expect(status).toEqual({
      allowed: false,
      answered: true,
      version: null,
    });
    expect((await row()).aiSharingHistory).toEqual([
      { event: "declined", at: expect.any(String) },
    ]);
  });

  it("turning it off clears the permission and keeps the history", async () => {
    await setAiSharing(user.id, true, AI_SHARING_VERSION);
    const status = await setAiSharing(user.id, false, AI_SHARING_VERSION);

    expect(status).toEqual({
      allowed: false,
      answered: true,
      version: null,
    });
    const r = await row();
    expect(r.aiSharingAllowedAt).toBeNull();
    expect(r.aiSharingVersion).toBeNull();
    expect(r.aiSharingHistory.map((e) => e.event)).toEqual([
      "granted",
      "withdrawn",
    ]);
  });

  it("a yes to a newer list is recorded beside the first one", async () => {
    await setAiSharing(user.id, true, "2026-11-10");
    const first = await row();
    const status = await setAiSharing(user.id, true, AI_SHARING_VERSION);

    expect(status?.version).toBe(AI_SHARING_VERSION);
    const second = await row();
    expect(second.aiSharingAllowedAt).toEqual(first.aiSharingAllowedAt);
    expect(second.aiSharingHistory).toEqual([
      { event: "granted", at: expect.any(String), version: "2026-11-10" },
      { event: "granted", at: expect.any(String), version: AI_SHARING_VERSION },
    ]);
  });

  it("a second list on the same day counts as newer", async () => {
    await setAiSharing(user.id, true, "2026-12-06");
    const status = await setAiSharing(user.id, true, "2026-12-06.2");
    expect(status?.version).toBe("2026-12-06.2");
  });

  it("a yes from an app with an older list never lowers the version", async () => {
    await setAiSharing(user.id, true, AI_SHARING_VERSION);
    const status = await setAiSharing(
      user.id,
      true,
      UNVERSIONED_AI_SHARING_VERSION,
    );

    expect(status?.version).toBe(AI_SHARING_VERSION);
    expect((await row()).aiSharingHistory).toHaveLength(1);
  });

  it("an unknown user is not allowed", async () => {
    const missing = "00000000-0000-0000-0000-000000000000";
    expect(await isAiSharingAllowed(missing)).toBe(false);
    expect(
      await setAiSharing(missing, true, AI_SHARING_VERSION),
    ).toBeUndefined();
  });
});
