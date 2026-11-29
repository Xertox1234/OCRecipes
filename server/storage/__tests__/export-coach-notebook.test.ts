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
import { coachNotebook } from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { getUserDataExport } = await import("../export");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;

describe("data export — coach notebook", () => {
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

  // dedupeKey is an internal fingerprint of the turn, like a chat message's
  // turnKey: not the user's data.
  it("exports the user's notes without the internal dedupeKey", async () => {
    await tx.insert(coachNotebook).values({
      userId: user.id,
      type: "preference",
      content: "Prefers savoury breakfasts",
      dedupeKey: "a".repeat(64),
    });

    const exp = await getUserDataExport(user.id);
    expect(exp.coachNotebook).toHaveLength(1);
    expect(exp.coachNotebook[0]).toMatchObject({
      type: "preference",
      content: "Prefers savoury breakfasts",
    });
    expect(exp.coachNotebook[0]).not.toHaveProperty("dedupeKey");
  });
});
