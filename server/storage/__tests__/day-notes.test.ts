import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type * as schema from "@shared/schema";
import { chatDaySummaries, userProfiles } from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { clearNotebook } = await import("../coach-notebook-memory");
const { withdrawHealthConsent } = await import("../user-profiles");
const { getUserDataExport } = await import("../export");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let other: schema.User;

const daysOf = (userId: string) =>
  tx
    .select({
      day: chatDaySummaries.day,
      state: chatDaySummaries.state,
      text: chatDaySummaries.text,
    })
    .from(chatDaySummaries)
    .where(eq(chatDaySummaries.userId, userId))
    .orderBy(asc(chatDaySummaries.day));

const NOTES = [
  { day: "2026-12-21", state: "ready", text: "You liked the lemon pasta." },
  { day: "2026-12-22", state: "none", text: null },
  { day: "2026-12-23", state: "writing", text: null },
] as const;
const FORGOTTEN = NOTES.map(({ day }) => ({
  day,
  state: "deleted",
  text: null,
}));

beforeEach(async () => {
  tx = await setupTestTransaction();
  user = await createTestUser(tx);
  other = await createTestUser(tx);
  for (const { id } of [user, other]) {
    await tx
      .insert(userProfiles)
      .values({ userId: id, healthDataConsentAt: new Date() });
    await tx
      .insert(chatDaySummaries)
      .values(NOTES.map((n) => ({ ...n, userId: id })));
  }
});
afterEach(async () => {
  await rollbackTestTransaction();
});
afterAll(async () => {
  await closeTestPool();
});

describe("day notes", () => {
  it("are on for everyone until switched off", async () => {
    const [profile] = await tx
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, user.id));
    expect(profile.dayNotesEnabled).toBe(true);
  });

  // A day whose row were gone would be written again from the chat.
  it("clearing everything Coach knows forgets every day, for this user", async () => {
    await clearNotebook(user.id);
    expect(await daysOf(user.id)).toEqual(FORGOTTEN);
    expect(await daysOf(other.id)).toEqual(NOTES);
  });

  it("withdrawing the consent forgets them when the notes are to go", async () => {
    await withdrawHealthConsent(user.id, { deleteCoachNotes: true });
    expect(await daysOf(user.id)).toEqual(FORGOTTEN);
    expect(await daysOf(other.id)).toEqual(NOTES);
  });

  it("withdrawing the consent keeps them when the notes are to stay", async () => {
    await withdrawHealthConsent(user.id);
    expect(await daysOf(user.id)).toEqual(NOTES);
  });

  it("are in the data export, for this user only", async () => {
    const { coachDayNotes } = await getUserDataExport(user.id);
    expect(coachDayNotes).toHaveLength(NOTES.length);
    expect(coachDayNotes).toContainEqual({
      ...NOTES[0],
      createdAt: expect.any(Date),
    });
  });
});

describe("chat_day_summaries", () => {
  const add = (row: Partial<typeof chatDaySummaries.$inferInsert>) =>
    tx.transaction((sp) =>
      sp.insert(chatDaySummaries).values({
        userId: user.id,
        day: "2026-12-24",
        state: "writing",
        ...row,
      }),
    );

  it.each([
    ["a second row for a day", { day: "2026-12-21" }],
    ["a deleted day with words", { state: "deleted", text: "Pasta." }],
    ["a written day without words", { state: "ready", text: null }],
  ] as const)("refuses %s", async (_, row) => {
    await expect(add(row)).rejects.toThrow();
  });

  it("takes a new day", async () => {
    await add({});
    expect(await daysOf(user.id)).toHaveLength(4);
  });
});
