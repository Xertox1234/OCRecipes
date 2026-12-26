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

const { claimNextDayNote, finishDayNote, forgetDayNotes, getDayNotesForCoach } =
  await import("../day-notes");

// Midnight in Phoenix is 07:00 UTC, all year.
const tz = "America/Phoenix";
const NOW = new Date("2026-12-24T18:00:00Z");
const HOUR = 60 * 60_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);

let tx: NodePgDatabase<typeof schema>;
let user: schema.User;
let chatId: number;

const claim = (now = NOW, userId = user.id) =>
  claimNextDayNote(userId, { tz, now });
const claimDay = async (now = NOW) => (await claim(now))?.day ?? null;

async function newChat(userId: string, type: "coach" | "recipe" = "coach") {
  const [row] = await tx
    .insert(chatConversations)
    .values({ userId, title: "Chat", type })
    .returning();
  return row.id;
}
async function say(
  at: string,
  content = "Dinner ideas?",
  role: "user" | "assistant" | "system" = "user",
  conversationId = chatId,
) {
  await tx
    .insert(chatMessages)
    .values({ conversationId, role, content, createdAt: new Date(at) });
}
const setProfile = (values: Partial<typeof userProfiles.$inferInsert>) =>
  tx.update(userProfiles).set(values).where(eq(userProfiles.userId, user.id));
async function row(day: string, userId = user.id) {
  const [found] = await tx
    .select({ state: chatDaySummaries.state, text: chatDaySummaries.text })
    .from(chatDaySummaries)
    .where(
      and(eq(chatDaySummaries.userId, userId), eq(chatDaySummaries.day, day)),
    );
  return found;
}

beforeEach(async () => {
  tx = await setupTestTransaction();
  user = await createTestUser(tx);
  await tx.insert(userProfiles).values({
    userId: user.id,
    healthDataConsentAt: new Date("2026-01-01T00:00:00Z"),
  });
  chatId = await newChat(user.id);
});
afterEach(async () => {
  await rollbackTestTransaction();
});
afterAll(async () => {
  await closeTestPool();
});

describe("claimNextDayNote", () => {
  it("takes the three newest chat days before today, one at a time", async () => {
    for (const day of ["18", "19", "21", "23", "24"]) {
      await say(`2026-12-${day}T17:00:00Z`);
    }
    expect(await claimDay()).toBe("2026-12-23");
    expect(await row("2026-12-23")).toEqual({ state: "writing", text: null });
    expect(await claimDay()).toBe("2026-12-21");
    expect(await claimDay()).toBe("2026-12-19");
    // Older history is never filled in, a day at a time.
    expect(await claimDay()).toBeNull();
  });

  it("reads one day of the user's own time zone, oldest first", async () => {
    await say("2026-12-23T06:59:00Z", "the day before");
    await say("2026-12-23T07:00:00Z", "first");
    await say("2026-12-24T06:59:00Z", "last", "assistant");
    await say("2026-12-24T07:00:00Z", "today");
    expect(await claim()).toEqual({
      day: "2026-12-23",
      messages: [
        { conversationId: chatId, role: "user", content: "first" },
        { conversationId: chatId, role: "assistant", content: "last" },
      ],
    });
  });

  it("reads the user's own Coach chat only", async () => {
    const other = await createTestUser(tx);
    await say(
      "2026-12-22T17:00:00Z",
      "theirs",
      "user",
      await newChat(other.id),
    );
    await say(
      "2026-12-22T17:00:00Z",
      "recipe chat",
      "user",
      await newChat(user.id, "recipe"),
    );
    await say("2026-12-22T17:00:00Z", "a note to itself", "system");
    await say("2026-12-22T17:00:00Z", "only the Coach", "assistant");
    expect(await claim()).toBeNull();
  });

  it("leaves chat from more than thirty days ago alone", async () => {
    await say("2026-11-23T17:00:00Z");
    expect(await claim()).toBeNull();
    await say("2026-11-24T17:00:00Z");
    expect(await claimDay()).toBe("2026-11-24");
  });

  it.each([
    ["without the health-data consent", { healthDataConsentAt: null }],
    ["with the notes switched off", { dayNotesEnabled: false }],
  ])("claims nothing %s", async (_, values) => {
    await say("2026-12-23T17:00:00Z");
    await setProfile(values);
    expect(await claim()).toBeNull();
    expect(await row("2026-12-23")).toBeUndefined();
  });

  // These days had no row to mark as forgotten.
  it.each(["notebookClearedAt", "healthDataConsentAt"] as const)(
    "reads nothing from before %s, also on that day",
    async (stamp) => {
      await say("2026-12-22T17:00:00Z", "forgotten day");
      await say("2026-12-23T17:00:00Z", "forgotten hour");
      await say("2026-12-23T21:00:00Z", "after");
      await setProfile({ [stamp]: new Date("2026-12-23T20:00:00Z") });
      const claimed = await claim();
      expect(claimed?.day).toBe("2026-12-23");
      expect(claimed?.messages.map((m) => m.content)).toEqual(["after"]);
      expect(await claim()).toBeNull();
    },
  );

  it("takes a stale claim over once", async () => {
    await say("2026-12-23T17:00:00Z");
    expect(await claimDay()).toBe("2026-12-23");
    expect(await claimDay(later(HOUR - 1))).toBeNull();
    expect(await claimDay(later(HOUR + 1))).toBe("2026-12-23");
    expect(await claimDay(later(3 * HOUR))).toBeNull();
  });

  it("never takes a settled or forgotten day again", async () => {
    await say("2026-12-22T17:00:00Z");
    await say("2026-12-23T17:00:00Z");
    await claim();
    await finishDayNote(user.id, "2026-12-23", null);
    await claim();
    await forgetDayNotes(user.id);
    expect(await claimDay(later(3 * HOUR))).toBeNull();
  });
});

describe("finishDayNote", () => {
  beforeEach(async () => {
    await say("2026-12-23T17:00:00Z");
    await claim();
  });

  it("saves the note, once", async () => {
    await finishDayNote(user.id, "2026-12-23", "You liked soup.");
    await finishDayNote(user.id, "2026-12-23", "Something else.");
    expect(await row("2026-12-23")).toEqual({
      state: "ready",
      text: "You liked soup.",
    });
  });

  it("settles a day without a note", async () => {
    await finishDayNote(user.id, "2026-12-23", null);
    expect(await row("2026-12-23")).toEqual({ state: "none", text: null });
  });

  it("writes nothing on a day forgotten meanwhile", async () => {
    await forgetDayNotes(user.id);
    await finishDayNote(user.id, "2026-12-23", "You liked soup.");
    expect(await row("2026-12-23")).toEqual({ state: "deleted", text: null });
  });

  it.each([
    ["the consent was withdrawn", { healthDataConsentAt: null }],
    ["the notes were switched off", { dayNotesEnabled: false }],
  ])("keeps no words when %s meanwhile", async (_, values) => {
    await setProfile(values);
    await finishDayNote(user.id, "2026-12-23", "You liked soup.");
    expect(await row("2026-12-23")).toEqual({ state: "none", text: null });
  });

  it("leaves another user's day alone", async () => {
    const other = await createTestUser(tx);
    await finishDayNote(other.id, "2026-12-23", "You liked soup.");
    expect(await row("2026-12-23")).toEqual({ state: "writing", text: null });
  });
});

describe("getDayNotesForCoach", () => {
  const save = (day: string, userId = user.id) =>
    tx
      .insert(chatDaySummaries)
      .values({ userId, day, state: "ready", text: `note ${day}` });
  const days = async (userId = user.id) =>
    (await getDayNotesForCoach(userId)).map((n) => n.day);

  it("returns the last seven written notes, newest first", async () => {
    for (let d = 10; d <= 18; d++) await save(`2026-12-${d}`);
    await tx.insert(chatDaySummaries).values([
      { userId: user.id, day: "2026-12-19", state: "none" },
      { userId: user.id, day: "2026-12-20", state: "writing" },
      { userId: user.id, day: "2026-12-21", state: "deleted" },
    ]);
    const notes = await getDayNotesForCoach(user.id);
    expect(notes.map((n) => n.day)).toEqual(
      [18, 17, 16, 15, 14, 13, 12].map((d) => `2026-12-${d}`),
    );
    expect(notes[0]).toEqual({ day: "2026-12-18", text: "note 2026-12-18" });
  });

  it.each([
    ["the health-data consent", { healthDataConsentAt: null }],
    ["the switch", { dayNotesEnabled: false }],
  ])("returns none without %s", async (_, values) => {
    await save("2026-12-18");
    expect(await days()).toEqual(["2026-12-18"]);
    await setProfile(values);
    expect(await days()).toEqual([]);
  });

  it("never returns another user's note", async () => {
    await save("2026-12-18");
    const other = await createTestUser(tx);
    await tx
      .insert(userProfiles)
      .values({ userId: other.id, healthDataConsentAt: NOW });
    expect(await days(other.id)).toEqual([]);
  });
});
