import {
  coachNotebook,
  userProfiles,
  type CoachNotebookEntry,
  type InsertCoachNotebookEntry,
} from "@shared/schema";
import type {
  NotebookEntryStatus,
  NotebookEntryType,
} from "@shared/schemas/coach-notebook";
import { db } from "../db";
import { logger } from "../lib/logger";
import { holdUser } from "./helpers";
import { deleteCommitmentReminders } from "./reminders";
import {
  eq,
  and,
  asc,
  desc,
  gt,
  lte,
  sql,
  inArray,
  isNull,
  ne,
  notInArray,
  or,
} from "drizzle-orm";
import { createHash } from "crypto";
import { insightKey, sameTip } from "@shared/lib/coach-stats";
import { coachNotesPaused } from "@shared/lib/health-consent";
import { SPEAKABLE_NOTEBOOK_TYPES } from "@shared/lib/notebook-speakable";

/**
 * SQL form of `coachNotesPaused` (shared/lib/health-consent.ts): true for a
 * note whose owner has no health-data consent on record (withdrawn, never
 * given, or no profile row). The reads Coach and the reminder job use leave
 * those notes out; the reads behind the user's own "What Coach knows" screen
 * do not. Written as EXISTS-with-consent so a missing profile row reads as
 * paused, the same as the JS form.
 */
const ownerNotPaused = sql`EXISTS (
  SELECT 1 FROM ${userProfiles}
  WHERE ${userProfiles.userId} = ${coachNotebook.userId}
    AND ${userProfiles.healthDataConsentAt} IS NOT NULL
)`;

/** Whether Coach must leave this user's notes alone (see `coachNotesPaused`). */
export async function areCoachNotesPaused(userId: string): Promise<boolean> {
  const [profile] = await db
    .select({ healthDataConsentAt: userProfiles.healthDataConsentAt })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId));
  return coachNotesPaused(profile);
}

export async function getActiveNotebookEntries(
  userId: string,
  types?: NotebookEntryType[],
): Promise<CoachNotebookEntry[]> {
  const conditions = [
    eq(coachNotebook.userId, userId),
    eq(coachNotebook.status, "active"),
    ownerNotPaused,
  ];
  if (types && types.length > 0) {
    conditions.push(inArray(coachNotebook.type, types));
  }
  return (
    db
      .select()
      .from(coachNotebook)
      .where(and(...conditions))
      // What the user confirmed (goals, preferences, commitments) first, then
      // the rest by recency. By recency alone, the newer background notes the
      // Coach writes on most turns pushed an old confirmed preference past the
      // cut, and the prompt's own priority sort only runs on what this returns
      // (coach chat audit 2026-11-24, M51).
      .orderBy(
        sql`CASE WHEN ${coachNotebook.confirmedAt} IS NOT NULL
        AND ${inArray(coachNotebook.type, [...SPEAKABLE_NOTEBOOK_TYPES])}
        THEN 0 ELSE 1 END`,
        desc(coachNotebook.updatedAt),
      )
      .limit(100)
  );
}

export async function createNotebookEntry(
  entry: InsertCoachNotebookEntry,
): Promise<CoachNotebookEntry> {
  const [created] = await db.insert(coachNotebook).values(entry).returning();
  return created;
}

const MAX_ENTRY_CONTENT_LENGTH = 500;
const MAX_ENTRIES_PER_BATCH = 10;

/** The pool or a transaction client. */
type Executor = Pick<typeof db, "select" | "insert" | "update">;

/**
 * `turnStart`: for notes taken from a chat turn, when that turn began. The
 * extraction runs after the reply and takes seconds; if the user cleared the
 * notebook in between ("Clear everything Coach knows"), nothing is written
 * (coach chat audit 2026-11-24, L108). The profile row is locked for the
 * check and the insert, and the clear writes that row first, so the two
 * cannot interleave.
 */
export async function createNotebookEntries(
  entries: InsertCoachNotebookEntry[],
  opts: { turnStart?: Date } = {},
): Promise<CoachNotebookEntry[]> {
  if (entries.length === 0) return [];
  const { turnStart } = opts;
  if (!turnStart) return insertNotebookEntries(db, entries);
  return db.transaction(async (tx) => {
    const userIds: string[] = [];
    for (const id of new Set(entries.map((e) => e.userId))) {
      // An account deleted since the turn has no notes to write.
      if (await holdUser(tx, id)) userIds.push(id);
    }
    if (userIds.length === 0) return [];
    const profiles = await tx
      .select({
        userId: userProfiles.userId,
        notebookClearedAt: userProfiles.notebookClearedAt,
      })
      .from(userProfiles)
      .where(inArray(userProfiles.userId, userIds))
      .for("update");
    const cleared = new Set(
      profiles
        .filter(
          (p) =>
            p.notebookClearedAt !== null &&
            p.notebookClearedAt.getTime() >= turnStart.getTime(),
        )
        .map((p) => p.userId),
    );
    return insertNotebookEntries(
      tx,
      entries.filter(
        (e) => userIds.includes(e.userId) && !cleared.has(e.userId),
      ),
    );
  });
}

async function insertNotebookEntries(
  exec: Executor,
  entries: InsertCoachNotebookEntry[],
): Promise<CoachNotebookEntry[]> {
  if (entries.length === 0) return [];
  // Defense-in-depth: clamp batch size and content length
  const clamped = entries.slice(0, MAX_ENTRIES_PER_BATCH).map((e) => ({
    ...e,
    content: e.content.slice(0, MAX_ENTRY_CONTENT_LENGTH),
  }));
  // M-4 (defense-in-depth): warn when entries arrive without a dedupeKey.
  // Postgres treats NULLs as distinct in unique indexes, so NULL-keyed rows
  // bypass the `onConflictDoNothing` dedup below — every retry inserts a new
  // duplicate. The full fix is a backfill + NOT NULL migration (deferred,
  // see todo session-2026-04-17 M-4); this warn surfaces leaking call sites
  // until that lands. One log per call (not per entry) keeps signal tight.
  const missingDedupeKey = clamped.filter(
    (e) => e.dedupeKey == null || e.dedupeKey === "",
  ).length;
  if (missingDedupeKey > 0) {
    const rawUserId = clamped.find((e) => e.userId)?.userId;
    // M4: hash the userId before logging to avoid PII in log aggregators.
    const userIdHash = rawUserId
      ? createHash("sha256").update(rawUserId).digest("hex").slice(0, 12)
      : undefined;
    logger.warn(
      {
        reason: "coach_notebook.dedupeKey_missing",
        userIdHash,
        missingDedupeKey,
        totalEntries: clamped.length,
      },
      "createNotebookEntries: missing dedupeKey bypasses unique-index dedup; see todo session-2026-04-17 M-4",
    );
  }
  // `dedupeKey` carries a SHA-256 fingerprint of the conversation turn; the
  // unique index makes this insert idempotent when the SSE stream is retried.
  // Rows without a `dedupeKey` (legacy/manual inserts) still insert normally
  // because Postgres treats NULLs as distinct in a unique index.
  const fresh = await refreshRepeats(exec, clamped);
  if (fresh.length === 0) return [];
  return exec
    .insert(coachNotebook)
    .values(fresh)
    .onConflictDoNothing()
    .returning();
}

/**
 * Active rows `refreshRepeats` compares against, newest first. Bounds that
 * read so it does not grow with a user's whole notebook history; an active
 * fact outside the window can be saved as a second row. Rejected rows are
 * not bounded: see `refreshRepeats`.
 */
export const REPEAT_SCAN_LIMIT = 200;

/**
 * Visible memory (spec 2026-11-08): a fact the model extracts again refreshes
 * the existing entry instead of piling up a duplicate, and a fact the user
 * rejected (Undo / Remove) is never re-saved. Returns the entries still to
 * insert. Matching: same user and type, `sameTip` on normalised text.
 *
 * Every rejected row is read, with no limit, so a rejection holds however
 * many rows came after it. A row is rejected only by the user's own action,
 * so that set stays small. Active rows are read up to `REPEAT_SCAN_LIMIT`.
 */
async function refreshRepeats(
  exec: Executor,
  entries: InsertCoachNotebookEntry[],
): Promise<InsertCoachNotebookEntry[]> {
  const userIds = [...new Set(entries.map((e) => e.userId))];
  const types = [...new Set(entries.map((e) => e.type))];
  const columns = {
    id: coachNotebook.id,
    userId: coachNotebook.userId,
    type: coachNotebook.type,
    content: coachNotebook.content,
    status: coachNotebook.status,
  };
  const scope = [
    inArray(coachNotebook.userId, userIds),
    inArray(coachNotebook.type, types),
  ];
  // One after the other: this can run on a transaction client, which takes
  // one query at a time.
  const rejected = await exec
    .select(columns)
    .from(coachNotebook)
    .where(and(...scope, eq(coachNotebook.status, "rejected")));
  const active = await exec
    .select(columns)
    .from(coachNotebook)
    .where(and(...scope, eq(coachNotebook.status, "active")))
    .orderBy(desc(coachNotebook.updatedAt))
    .limit(REPEAT_SCAN_LIMIT);
  // Rejected first: when a fact matches both, the rejection wins.
  const existing = [...rejected, ...active];
  const toRefresh: number[] = [];
  const redated: { id: number; entry: InsertCoachNotebookEntry }[] = [];
  const fresh: InsertCoachNotebookEntry[] = [];
  for (const entry of entries) {
    const key = insightKey(entry.content);
    const match = existing.find(
      (row) =>
        row.userId === entry.userId &&
        row.type === entry.type &&
        sameTip(insightKey(row.content), key),
    );
    if (!match) fresh.push(entry);
    else if (match.status === "active") {
      toRefresh.push(match.id);
      if (entry.type === "commitment" && entry.followUpDate) {
        redated.push({ id: match.id, entry });
      }
    }
  }
  if (toRefresh.length > 0) {
    await exec
      .update(coachNotebook)
      .set({ updatedAt: new Date() })
      .where(inArray(coachNotebook.id, [...new Set(toRefresh)]));
  }
  // The user committed again with a new check-in day: it replaces the old one
  // (L67). A label already there may be the user's own words, so it stays.
  for (const { id, entry } of redated) {
    await exec
      .update(coachNotebook)
      .set({
        followUpDate: entry.followUpDate,
        label: sql`COALESCE(${coachNotebook.label}, ${entry.label ?? null})`,
      })
      .where(and(eq(coachNotebook.id, id), eq(coachNotebook.status, "active")));
  }
  return fresh;
}

export async function getNotebookEntryById(
  id: number,
  userId: string,
): Promise<CoachNotebookEntry | undefined> {
  const [entry] = await db
    .select()
    .from(coachNotebook)
    .where(and(eq(coachNotebook.id, id), eq(coachNotebook.userId, userId)))
    .limit(1);
  return entry;
}

/**
 * Batch form of {@link getNotebookEntryById}; ownership stays in the SQL. Read
 * for the Coach screen's reminder card, so it returns nothing while the
 * owner's notes are paused.
 */
export async function getNotebookEntriesByIds(
  ids: number[],
  userId: string,
): Promise<CoachNotebookEntry[]> {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(coachNotebook)
    .where(
      and(
        inArray(coachNotebook.id, ids),
        eq(coachNotebook.userId, userId),
        ownerNotPaused,
      ),
    );
}

export async function updateNotebookEntryStatus(
  id: number,
  userId: string,
  status: NotebookEntryStatus,
  /**
   * Write only when the row still has this status. A caller that read the row
   * earlier (the reminder job, the Accept route) passes what it saw, so it
   * cannot overwrite a note the user removed in between.
   */
  onlyFrom?: NotebookEntryStatus,
): Promise<CoachNotebookEntry | undefined> {
  const [updated] = await db
    .update(coachNotebook)
    .set({ status, updatedAt: new Date() })
    .where(
      and(
        eq(coachNotebook.id, id),
        eq(coachNotebook.userId, userId),
        onlyFrom ? eq(coachNotebook.status, onlyFrom) : undefined,
      ),
    )
    .returning();
  return updated;
}

/** How many due commitments one Coach turn reads: the most recently due. */
export const DUE_COMMITMENTS_LIMIT = 20;

export async function getCommitmentsWithDueFollowUp(
  userId: string,
  limit: number = DUE_COMMITMENTS_LIMIT,
): Promise<CoachNotebookEntry[]> {
  return db
    .select()
    .from(coachNotebook)
    .where(
      and(
        eq(coachNotebook.userId, userId),
        eq(coachNotebook.type, "commitment"),
        eq(coachNotebook.status, "active"),
        lte(coachNotebook.followUpDate, new Date()),
        ownerNotPaused,
      ),
    )
    .orderBy(desc(coachNotebook.followUpDate))
    .limit(limit);
}

export async function archiveOldEntries(
  userId: string,
  olderThanDays: number,
): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - olderThanDays);

  const result = await db
    .update(coachNotebook)
    .set({ status: "archived", updatedAt: new Date() })
    .where(
      and(
        eq(coachNotebook.userId, userId),
        eq(coachNotebook.status, "active"),
        // Confirmed entries stay until the user removes them (owner 2026-11-08).
        isNull(coachNotebook.confirmedAt),
        lte(coachNotebook.updatedAt, cutoff),
        or(
          ne(coachNotebook.type, "commitment"),
          isNull(coachNotebook.followUpDate),
          // Same plain instant comparison as getCommitmentsWithDueFollowUp
          // (above) and getDueCommitmentsAllUsers (below). Every writer now
          // anchors followUpDate at local midnight in the user's zone: the
          // Coach's extraction (coach-pro-chat.ts) and the notebook routes'
          // POST/PATCH (civilDateToInstant with the x-timezone header). Only
          // rows written before those fixes keep a UTC-midnight anchor; for
          // them an entry may archive a few hours early or late, which is a
          // lower-stakes bar than "does the push fire early".
          lte(coachNotebook.followUpDate, new Date()),
        ),
      ),
    )
    .returning();
  return result.length;
}

/**
 * The entries the user holds, of every type, except archived ones: the count
 * MAX_NOTEBOOK_ENTRIES is checked against. Archiving is the Coach's own
 * housekeeping (`archiveOldEntries`), so it frees room.
 */
export async function getNotebookEntryTotal(userId: string): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(coachNotebook)
    .where(
      and(
        eq(coachNotebook.userId, userId),
        ne(coachNotebook.status, "archived"),
      ),
    );
  return result?.count ?? 0;
}

export async function getNotebookEntryCount(
  userId: string,
  type: NotebookEntryType,
): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(coachNotebook)
    .where(
      and(
        eq(coachNotebook.userId, userId),
        eq(coachNotebook.type, type),
        eq(coachNotebook.status, "active"),
      ),
    );
  return result?.count ?? 0;
}

export async function getNotebookEntries(
  userId: string,
  opts?: {
    type?: string;
    status?: string;
    page?: number;
    limit?: number;
  },
): Promise<CoachNotebookEntry[]> {
  const limit = opts?.limit ?? 50;
  const page = opts?.page ?? 1;
  const offset = (page - 1) * limit;
  const conditions = [eq(coachNotebook.userId, userId)];
  if (opts?.type) conditions.push(eq(coachNotebook.type, opts.type));
  if (opts?.status) {
    conditions.push(eq(coachNotebook.status, opts.status));
  } else {
    // Default: exclude archived, and entries the user removed (rejected)
    conditions.push(notInArray(coachNotebook.status, ["archived", "rejected"]));
  }
  return db
    .select()
    .from(coachNotebook)
    .where(and(...conditions))
    .orderBy(
      sql`CASE WHEN ${coachNotebook.status} = 'active' THEN 0 ELSE 1 END`,
      desc(coachNotebook.updatedAt),
    )
    .limit(limit)
    .offset(offset);
}

export async function updateNotebookEntry(
  id: number,
  userId: string,
  updates: {
    content?: string;
    type?: string;
    followUpDate?: Date | null;
    status?: string;
    /** Set alone only when a note becomes a commitment with its text unchanged. */
    label?: string;
  },
): Promise<CoachNotebookEntry | undefined> {
  // Editing the text is the user's own confirmation; a commitment's label
  // becomes their words (visible memory, spec 2026-11-08).
  const now = new Date();
  const confirmEdit =
    updates.content !== undefined
      ? {
          confirmedAt: now,
          shownAt: now,
          ...(updates.type === "commitment" ||
          (updates.type === undefined && (await isCommitment(id, userId)))
            ? { label: updates.content.slice(0, 120) }
            : {}),
        }
      : {};
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(coachNotebook)
      .set({ ...updates, ...confirmEdit, updatedAt: now })
      .where(and(eq(coachNotebook.id, id), eq(coachNotebook.userId, userId)))
      .returning();
    if (updated && updates.status && updates.status !== "active") {
      await deleteCommitmentReminders(tx, userId, [id]);
    }
    return updated || undefined;
  });
}

async function isCommitment(id: number, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ type: coachNotebook.type })
    .from(coachNotebook)
    .where(and(eq(coachNotebook.id, id), eq(coachNotebook.userId, userId)))
    .limit(1);
  return row?.type === "commitment";
}

export async function deleteNotebookEntry(
  id: number,
  userId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const result = await tx
      .delete(coachNotebook)
      .where(and(eq(coachNotebook.id, id), eq(coachNotebook.userId, userId)))
      .returning({ id: coachNotebook.id });
    if (result.length > 0) await deleteCommitmentReminders(tx, userId, [id]);
    return result.length > 0;
  });
}

/**
 * Fetch all active commitment entries whose followUpDate is in the past
 * (across all users). Used by the notification scheduler to send server-driven
 * push reminders.
 *
 * Returns at most `limit` rows per call, ordered by (followUpDate, id). Pass
 * the last row of the previous page as `after` to fetch the next page — the
 * scheduler pages through ALL due rows, so permanently-undeliverable entries
 * at the head of the queue cannot starve newer users' reminders.
 */
export async function getDueCommitmentsAllUsers(
  limit = 500,
  after?: { followUpDate: Date; id: number },
): Promise<CoachNotebookEntry[]> {
  return db
    .select()
    .from(coachNotebook)
    .where(
      and(
        eq(coachNotebook.type, "commitment"),
        eq(coachNotebook.status, "active"),
        lte(coachNotebook.followUpDate, new Date()),
        ownerNotPaused,
        after
          ? or(
              gt(coachNotebook.followUpDate, after.followUpDate),
              and(
                eq(coachNotebook.followUpDate, after.followUpDate),
                gt(coachNotebook.id, after.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(asc(coachNotebook.followUpDate), asc(coachNotebook.id))
    .limit(limit);
}
