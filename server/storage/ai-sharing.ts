import { users } from "@shared/schema";
import { eq, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { AiSharingEvent, AiSharingStatus } from "@shared/lib/ai-sharing";
import { db } from "../db";

/**
 * AI-sharing permission record (privacy audit H3). The live permission is
 * `aiSharingAllowedAt`; `aiSharingHistory` is only ever appended to, so what
 * the user answered, and when, survives a later change.
 */

function historyEntry(event: AiSharingEvent) {
  return sql`${JSON.stringify([event])}::jsonb`;
}

function toStatus(row: {
  aiSharingAllowedAt: Date | null;
  aiSharingVersion: string | null;
  aiSharingHistory: AiSharingEvent[];
}): AiSharingStatus {
  return {
    allowed: row.aiSharingAllowedAt !== null,
    answered: row.aiSharingHistory.length > 0,
    version: row.aiSharingVersion,
  };
}

const STATUS_COLUMNS = {
  aiSharingAllowedAt: users.aiSharingAllowedAt,
  aiSharingVersion: users.aiSharingVersion,
  aiSharingHistory: users.aiSharingHistory,
};

export async function getAiSharingStatus(
  userId: string,
): Promise<AiSharingStatus | undefined> {
  const [row] = await db
    .select(STATUS_COLUMNS)
    .from(users)
    .where(eq(users.id, userId));
  return row ? toStatus(row) : undefined;
}

/** True while the user allows AI sharing. An unknown user is not allowed. */
export async function isAiSharingAllowed(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ aiSharingAllowedAt: users.aiSharingAllowedAt })
    .from(users)
    .where(eq(users.id, userId));
  return row?.aiSharingAllowedAt != null;
}

/**
 * Record the user's answer to the list with this `version`. A repeated "yes"
 * keeps the first record, unless it is to a newer list: then the version moves
 * up and the history says so. A "no"
 * is logged as "withdrawn" after a yes and "declined" the first time
 * otherwise, and a repeated "no" changes nothing. Each CASE
 * reads the row as it was before this update, so the write is one statement.
 */
export async function setAiSharing(
  userId: string,
  allowed: boolean,
  version: string,
): Promise<AiSharingStatus | undefined> {
  const now = new Date();
  const at = now.toISOString();
  const wasAllowed = sql`${users.aiSharingAllowedAt} IS NOT NULL`;
  // Nothing new: already allowed, for this list or a later one. Compared by
  // bytes, as the app does; the database's own order skips punctuation.
  const known = sql`(${wasAllowed} AND COALESCE(${users.aiSharingVersion}, '') COLLATE "C" >= ${version})`;
  const append = (event: AiSharingEvent) =>
    sql`${users.aiSharingHistory} || ${historyEntry(event)}`;

  const set = allowed
    ? {
        aiSharingAllowedAt: sql`COALESCE(${users.aiSharingAllowedAt}, ${now})`,
        aiSharingVersion: sql`CASE WHEN ${known} THEN ${users.aiSharingVersion} ELSE ${version} END`,
        aiSharingHistory: sql`CASE WHEN ${known} THEN ${users.aiSharingHistory} ELSE ${append({ event: "granted", at, version })} END`,
      }
    : {
        aiSharingAllowedAt: null,
        aiSharingVersion: null,
        // A repeated "no" adds nothing: the log records a change of answer,
        // and must not grow each time the request is repeated.
        aiSharingHistory: sql`CASE WHEN ${wasAllowed} THEN ${append({ event: "withdrawn", at })} WHEN jsonb_array_length(${users.aiSharingHistory}) = 0 THEN ${append({ event: "declined", at })} ELSE ${users.aiSharingHistory} END`,
      };

  const [row] = await db
    .update(users)
    .set(set)
    .where(eq(users.id, userId))
    .returning(STATUS_COLUMNS);
  return row ? toStatus(row) : undefined;
}

/**
 * SQL condition for work that runs outside a signed-in request (scheduled
 * jobs, backfill scripts), where `aiChat`'s own gate sees no user: true when
 * the row's owner allows AI sharing. A row with no owner is platform content
 * (seeded recipes; deleting an account deletes its recipes rather than
 * orphaning them), so it passes. Privacy audit M13.
 */
export function ownerAllowsAiSharing(ownerId: AnyPgColumn): SQL {
  return sql`(${ownerId} IS NULL OR EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${ownerId} AND ${users.aiSharingAllowedAt} IS NOT NULL))`;
}
