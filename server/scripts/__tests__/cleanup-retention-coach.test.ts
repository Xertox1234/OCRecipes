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
import { aiSends, coachWeeklyReports, pendingReminders } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  createMockWeeklyFacts,
  createMockWeeklyReportContent,
} from "../../__tests__/factories";

vi.mock("../../db", () => ({
  get db() {
    return getTestTx();
  },
}));

const { purgeCoachRows } = await import("../cleanup-retention");
const {
  COACH_WEEKLY_REPORTS_RETENTION_DAYS,
  ACKNOWLEDGED_REMINDERS_RETENTION_DAYS,
  AI_SENDS_RETENTION_DAYS,
} = await import("../../lib/retention-policy");

const DAY_MS = 24 * 60 * 60 * 1000;
let tx: NodePgDatabase<typeof schema>;

// Coach chat audit 2026-11-24, closed 2026-11-29 (owner ruling): weekly
// reports go after 2 years like the daily logs they are built from, and a
// reminder the user has seen or acted on goes 90 days after that.
describe("purgeCoachRows (real DB)", () => {
  beforeEach(async () => {
    tx = await setupTestTransaction();
  });
  afterEach(async () => {
    await rollbackTestTransaction();
  });
  afterAll(async () => {
    await closeTestPool();
  });

  it("uses the windows the owner chose", () => {
    expect(COACH_WEEKLY_REPORTS_RETENTION_DAYS).toBe(730);
    expect(ACKNOWLEDGED_REMINDERS_RETENTION_DAYS).toBe(90);
    expect(AI_SENDS_RETENTION_DAYS).toBe(90);
  });

  it("drops what was sent to AI after 90 days, for active users too", async () => {
    const active = await createTestUser(tx);
    const now = new Date();
    const row = (requestId: string, days: number) => ({
      userId: active.id,
      requestId,
      occasion: "coach" as const,
      createdAt: new Date(now.getTime() - days * DAY_MS),
    });
    await tx.insert(aiSends).values([row("old", 91), row("recent", 89)]);

    await purgeCoachRows(tx, now, [active.id], 1);

    const left = await tx
      .select({ requestId: aiSends.requestId })
      .from(aiSends)
      .where(eq(aiSends.userId, active.id));
    expect(left).toEqual([{ requestId: "recent" }]);
  });

  it("drops weekly reports older than 2 years, sparing active users", async () => {
    const stale = await createTestUser(tx);
    const active = await createTestUser(tx);
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * DAY_MS);
    const report = (userId: string, weekStart: string, createdAt: Date) => ({
      userId,
      weekStart,
      weekEnd: weekStart,
      facts: createMockWeeklyFacts({ daysActive: 3 }),
      content: createMockWeeklyReportContent({ headline: weekStart }),
      source: "template" as const,
      createdAt,
    });
    await tx
      .insert(coachWeeklyReports)
      .values([
        report(stale.id, "2023-01-01", daysAgo(800)),
        report(stale.id, "2025-01-05", daysAgo(400)),
        report(active.id, "2023-01-01", daysAgo(800)),
      ]);

    await purgeCoachRows(tx, now, [active.id], 1);

    const weeksOf = async (userId: string) =>
      (
        await tx
          .select({ w: coachWeeklyReports.weekStart })
          .from(coachWeeklyReports)
          .where(eq(coachWeeklyReports.userId, userId))
      )
        .map((r) => r.w)
        .sort();
    expect(await weeksOf(stale.id)).toEqual(["2025-01-05"]);
    expect(await weeksOf(active.id)).toEqual(["2023-01-01"]);
  });

  it("drops reminders acknowledged over 90 days ago, keeps unacknowledged ones", async () => {
    const a = await createTestUser(tx);
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * DAY_MS);
    const reminder = (tag: string, acknowledgedAt: Date | null) => ({
      userId: a.id,
      type: "commitment" as const,
      context: { tag },
      scheduledFor: daysAgo(200),
      acknowledgedAt,
    });
    await tx
      .insert(pendingReminders)
      .values([
        reminder("seen-120-days", daysAgo(120)),
        reminder("seen-30-days", daysAgo(30)),
        reminder("never-seen", null),
      ]);

    // Active users get no exemption: an acknowledged reminder is spent.
    await purgeCoachRows(tx, now, [a.id], 1);

    const tags = (
      await tx
        .select({ context: pendingReminders.context })
        .from(pendingReminders)
        .where(eq(pendingReminders.userId, a.id))
    )
      .map((r) => String(r.context.tag))
      .sort();
    expect(tags).toEqual(["never-seen", "seen-30-days"]);
  });
});
