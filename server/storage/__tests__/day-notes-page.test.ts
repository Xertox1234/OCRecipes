import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  setupTestTransaction,
  rollbackTestTransaction,
  closeTestPool,
  createTestUser,
  getTestTx,
} from "../../../test/db-test-utils";
import type * as schema from "@shared/schema";
import {
  chatConversations,
  chatDaySummaries,
  chatMessages,
  userProfiles,
} from "@shared/schema";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { claimNextDayNote, forgetDayNote, getDayNotes, setDayNotesEnabled } =
  await import("../day-notes");

const tz = "America/Phoenix";
// 11:00 in Phoenix.
const NOW = new Date("2026-12-24T18:00:00Z");
const TOMORROW = new Date("2026-12-25T18:00:00Z");

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let chatId: number;

beforeEach(async () => {
  tx = await setupTestTransaction();
  user = await createTestUser(tx);
  await tx.insert(userProfiles).values({
    userId: user.id,
    healthDataConsentAt: new Date("2026-01-01T00:00:00Z"),
  });
  const [chat] = await tx
    .insert(chatConversations)
    .values({ userId: user.id, title: "Chat", type: "coach" })
    .returning();
  chatId = chat.id;
});
afterEach(async () => {
  await rollbackTestTransaction();
});
afterAll(async () => {
  await closeTestPool();
});

const save = (day: string, userId = user.id) =>
  tx
    .insert(chatDaySummaries)
    .values({ userId, day, state: "ready", text: `note ${day}` });
const say = (at: string) =>
  tx.insert(chatMessages).values({
    conversationId: chatId,
    role: "user",
    content: "Dinner ideas?",
    createdAt: new Date(at),
  });
const days = async (userId = user.id) =>
  (await getDayNotes(userId)).notes.map((n) => n.day);
const claimDay = async (now: Date) =>
  (await claimNextDayNote(user.id, { tz, now }))?.day ?? null;
const turn = (enabled: boolean, now = NOW) =>
  setDayNotesEnabled(user.id, enabled, now);

describe("getDayNotes", () => {
  it("returns every written note, newest first, and the switch", async () => {
    for (let d = 10; d <= 18; d++) await save(`2026-12-${d}`);
    await tx.insert(chatDaySummaries).values([
      { userId: user.id, day: "2026-12-19", state: "none" },
      { userId: user.id, day: "2026-12-20", state: "writing" },
      { userId: user.id, day: "2026-12-21", state: "deleted" },
    ]);
    const { enabled, notes } = await getDayNotes(user.id);
    expect(enabled).toBe(true);
    expect(notes).toHaveLength(9);
    expect(notes[0]).toEqual({ day: "2026-12-18", text: "note 2026-12-18" });
  });

  // Unlike the Coach, the user always gets to see and delete what is kept.
  it("needs neither the consent nor the switch", async () => {
    await save("2026-12-18");
    await tx
      .update(userProfiles)
      .set({ healthDataConsentAt: null, dayNotesEnabled: false })
      .where(eq(userProfiles.userId, user.id));
    expect(await getDayNotes(user.id)).toEqual({
      enabled: false,
      notes: [{ day: "2026-12-18", text: "note 2026-12-18" }],
    });
  });

  it("never returns another user's notes", async () => {
    await save("2026-12-18");
    const other = await createTestUser(tx);
    expect(await getDayNotes(other.id)).toEqual({ enabled: true, notes: [] });
  });
});

describe("forgetDayNote", () => {
  it("deletes the words of one day, and the day isn't written again", async () => {
    await say("2026-12-23T17:00:00Z");
    await save("2026-12-22");
    await save("2026-12-23");
    expect(await forgetDayNote(user.id, "2026-12-23")).toBe(true);
    expect(await days()).toEqual(["2026-12-22"]);
    expect(await claimDay(NOW)).toBeNull();
  });

  it("is false for a day without a note", async () => {
    expect(await forgetDayNote(user.id, "2026-12-23")).toBe(false);
  });

  it("leaves another user's day alone", async () => {
    await save("2026-12-23");
    const other = await createTestUser(tx);
    expect(await forgetDayNote(other.id, "2026-12-23")).toBe(false);
    expect(await days()).toEqual(["2026-12-23"]);
  });
});

describe("setDayNotesEnabled", () => {
  it("turns the notes off and keeps the saved ones", async () => {
    await say("2026-12-23T17:00:00Z");
    await save("2026-12-22");
    expect(await turn(false)).toBe(true);
    expect(await getDayNotes(user.id)).toMatchObject({
      enabled: false,
      notes: [{ day: "2026-12-22" }],
    });
    expect(await claimDay(NOW)).toBeNull();
  });

  it("writes nothing about days chatted before it was turned on again", async () => {
    await turn(false);
    await save("2026-12-20");
    await say("2026-12-22T17:00:00Z");
    // The morning of the day it goes on: the notes were still off.
    await say("2026-12-24T15:00:00Z");
    await turn(true);
    expect(await claimDay(NOW)).toBeNull();
    expect(await claimDay(TOMORROW)).toBeNull();
    // The 25th had already begun in Kiritimati. The 26th counts.
    await say("2026-12-26T17:00:00Z");
    expect(await claimDay(new Date("2026-12-27T18:00:00Z"))).toBe("2026-12-26");
    expect(await days()).toEqual(["2026-12-20"]);
  });

  // Said while it was off, on the evening of the 24th in Los Angeles: in New
  // York or Auckland that is the 25th.
  it.each(["America/New_York", "Pacific/Auckland", "Pacific/Kiritimati"])(
    "writes nothing said while it was off after a flight to %s",
    async (there) => {
      await turn(false);
      await say("2026-12-25T05:30:00Z");
      await turn(true, new Date("2026-12-25T06:00:00Z"));
      for (const day of [26, 27, 28]) {
        const now = new Date(`2026-12-${day}T18:00:00Z`);
        expect(await claimNextDayNote(user.id, { tz: there, now })).toBeNull();
      }
    },
  );

  // A write that failed before the switch went off may be tried once more. Then
  // the day would be read by the new time zone, over what was said meanwhile.
  it("ends a write left unfinished, also after a flight west", async () => {
    const early = new Date("2026-12-24T10:30:00Z");
    await say("2026-12-23T12:00:00Z");
    const first = await claimNextDayNote(user.id, {
      tz: "Pacific/Kiritimati",
      now: early,
    });
    expect(first?.day).toBe("2026-12-24");
    await turn(false, new Date("2026-12-24T10:40:00Z"));
    await say("2026-12-24T20:00:00Z");
    await turn(true, new Date("2026-12-24T21:00:00Z"));
    expect(
      await claimNextDayNote(user.id, {
        tz: "Pacific/Honolulu",
        now: new Date("2026-12-25T20:00:00Z"),
      }),
    ).toBeNull();
  });

  it("changes nothing when it was on already", async () => {
    await say("2026-12-23T17:00:00Z");
    expect(await turn(true)).toBe(true);
    expect(await claimDay(NOW)).toBe("2026-12-23");
  });

  it("is false without a profile, and touches no other user", async () => {
    const other = await createTestUser(tx);
    expect(await setDayNotesEnabled(other.id, false, NOW)).toBe(false);
    const rows = await tx
      .select()
      .from(userProfiles)
      .where(
        and(
          eq(userProfiles.userId, user.id),
          eq(userProfiles.dayNotesEnabled, true),
        ),
      );
    expect(rows).toHaveLength(1);
  });
});
