import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  sql,
} from "drizzle-orm";
import {
  chatConversations,
  chatDaySummaries,
  chatMessages,
  userProfiles,
  users,
} from "@shared/schema";
import { db } from "../db";
import {
  addCivilDays,
  civilDateString,
  civilDateToInstant,
} from "../lib/civil-date";

/**
 * Deletes the words of every day note, also of one being written now. The
 * rows stay, so those days aren't written again from the chat.
 */
export async function forgetDayNotes(
  userId: string,
  executor: Pick<typeof db, "update"> = db,
): Promise<void> {
  await executor
    .update(chatDaySummaries)
    .set({ state: "deleted", text: null, updatedAt: new Date() })
    .where(eq(chatDaySummaries.userId, userId));
}

/** How many notes the Coach gets with a message. */
const DAY_NOTES_IN_PROMPT = 7;

/**
 * The newest written notes, newest first, for the Coach's prompt. None without
 * the health-data consent or with the notes switched off. The user's own
 * "What Coach knows" screen must not read through this.
 */
export async function getDayNotesForCoach(
  userId: string,
): Promise<{ day: string; text: string }[]> {
  const rows = await db
    .select({ day: chatDaySummaries.day, text: chatDaySummaries.text })
    .from(chatDaySummaries)
    .innerJoin(userProfiles, eq(userProfiles.userId, chatDaySummaries.userId))
    .where(
      and(
        eq(chatDaySummaries.userId, userId),
        eq(chatDaySummaries.state, "ready"),
        eq(userProfiles.dayNotesEnabled, true),
        isNotNull(userProfiles.healthDataConsentAt),
      ),
    )
    .orderBy(desc(chatDaySummaries.day))
    .limit(DAY_NOTES_IN_PROMPT);
  return rows.flatMap(({ day, text }) => (text ? [{ day, text }] : []));
}

/** A note is written for one of the newest chat days only, never all history. */
export const DAY_NOTE_DAYS = 3;
/** Chat older than this many days gets no note. */
const LOOK_BACK_DAYS = 30;
/** A claim this old belongs to a writer that failed or was cut off. */
const CLAIM_STALE_MS = 60 * 60_000;
/** Read before the turns about safety are left out. */
const MESSAGES_READ_MAX = 120;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface DayNoteClaim {
  /** `YYYY-MM-DD` in the user's time zone. */
  day: string;
  /** That day's Coach chat, oldest first. */
  messages: {
    conversationId: number;
    role: "user" | "assistant";
    content: string;
  }[];
}

/**
 * The user's switch and consent, held still until the transaction ends. The
 * users row first, as an account delete takes it: with only the profile held,
 * the two would deadlock.
 */
async function lockProfile(tx: Tx, userId: string) {
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for("key share");
  const [profile] = await tx
    .select({
      enabled: userProfiles.dayNotesEnabled,
      consentAt: userProfiles.healthDataConsentAt,
      clearedAt: userProfiles.notebookClearedAt,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .for("update");
  return profile;
}

/**
 * Takes the newest chat day before today that has no note yet, among the last
 * `DAY_NOTE_DAYS` of them, and returns its chat. Null when there is none, or
 * without the health-data consent, or with the notes switched off.
 *
 * The row is there before the AI is asked, so two phones don't pay for one
 * day, and "Forget" finds it while the note is being written. A stale claim is
 * taken over once; then the day stays without a note.
 *
 * Only messages since the current consent and the last "Clear everything" are
 * read: a day that had no row at that moment isn't written from older ones.
 * The profile row is locked first, as those two do, so neither can slip in
 * between.
 */
export async function claimNextDayNote(
  userId: string,
  { tz, now }: { tz: string; now: Date },
): Promise<DayNoteClaim | null> {
  const today = civilDateString(now, tz);
  // Oldest first, and today's start as the end of the last.
  const dates = Array.from({ length: LOOK_BACK_DAYS + 1 }, (_, i) =>
    addCivilDays(today, i - LOOK_BACK_DAYS),
  );
  const starts = dates.map((date) => civilDateToInstant(date, tz));

  return db.transaction(async (tx) => {
    const profile = await lockProfile(tx, userId);
    if (!profile?.enabled || !profile.consentAt) return null;

    const chat = and(
      eq(chatConversations.userId, userId),
      eq(chatConversations.type, "coach"),
      gt(chatMessages.createdAt, profile.consentAt),
      profile.clearedAt
        ? gt(chatMessages.createdAt, profile.clearedAt)
        : undefined,
    );
    const bounds = sql`${`{${starts.map((s) => s.toISOString()).join(",")}}`}::timestamptz[]`;
    const bucket = sql<number>`width_bucket(${chatMessages.createdAt}, ${bounds})`;
    const chatDays = await tx
      .selectDistinct({ bucket })
      .from(chatMessages)
      .innerJoin(
        chatConversations,
        eq(chatConversations.id, chatMessages.conversationId),
      )
      .where(
        and(
          chat,
          eq(chatMessages.role, "user"),
          gte(chatMessages.createdAt, starts[0]),
          lt(chatMessages.createdAt, starts[LOOK_BACK_DAYS]),
        ),
      )
      .orderBy(sql`1 DESC`)
      .limit(DAY_NOTE_DAYS);

    for (const { bucket: n } of chatDays) {
      const [claimed] = await tx
        .insert(chatDaySummaries)
        .values({
          userId,
          day: dates[n - 1],
          state: "writing",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [chatDaySummaries.userId, chatDaySummaries.day],
          set: { updatedAt: now },
          setWhere: and(
            eq(chatDaySummaries.state, "writing"),
            // Never taken over before.
            eq(chatDaySummaries.updatedAt, chatDaySummaries.createdAt),
            lt(
              chatDaySummaries.updatedAt,
              new Date(now.getTime() - CLAIM_STALE_MS),
            ),
          ),
        })
        .returning({ day: chatDaySummaries.day });
      if (!claimed) continue;

      const newest = await tx
        .select({
          conversationId: chatMessages.conversationId,
          role: chatMessages.role,
          content: chatMessages.content,
        })
        .from(chatMessages)
        .innerJoin(
          chatConversations,
          eq(chatConversations.id, chatMessages.conversationId),
        )
        .where(
          and(
            chat,
            inArray(chatMessages.role, ["user", "assistant"]),
            gte(chatMessages.createdAt, starts[n - 1]),
            lt(chatMessages.createdAt, starts[n]),
          ),
        )
        .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
        .limit(MESSAGES_READ_MAX);
      return {
        day: claimed.day,
        messages: newest.reverse().map((m) => ({
          ...m,
          role: m.role === "user" ? ("user" as const) : ("assistant" as const),
        })),
      };
    }
    return null;
  });
}

/**
 * Ends a claim: with the note, or with none for good. Does nothing when the
 * day was forgotten meanwhile, and keeps no words when the consent was
 * withdrawn or the notes were switched off.
 */
export async function finishDayNote(
  userId: string,
  day: string,
  text: string | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    const profile = await lockProfile(tx, userId);
    const kept = profile?.enabled && profile.consentAt ? text : null;
    await tx
      .update(chatDaySummaries)
      .set({
        state: kept === null ? "none" : "ready",
        text: kept,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(chatDaySummaries.userId, userId),
          eq(chatDaySummaries.day, day),
          eq(chatDaySummaries.state, "writing"),
        ),
      );
  });
}
