/**
 * Cached Coach answers to predefined questions. Moved from `./chat`, which
 * re-exports both functions.
 */
import { coachResponseCache } from "@shared/schema";
import { db } from "../db";
import { eq, and, gte, sql } from "drizzle-orm";
import { fireAndForget } from "../lib/fire-and-forget";

// ============================================================================
// COACH RESPONSE CACHE
// ============================================================================

/**
 * Get a cached coach response by user + question hash.
 * Returns null if not found or expired. Increments hit count on cache hit.
 */
export async function getCoachCachedResponse(
  userId: string,
  questionHash: string,
): Promise<string | null> {
  const [cached] = await db
    .select({
      id: coachResponseCache.id,
      response: coachResponseCache.response,
    })
    .from(coachResponseCache)
    .where(
      and(
        eq(coachResponseCache.userId, userId),
        eq(coachResponseCache.questionHash, questionHash),
        gte(coachResponseCache.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!cached) return null;

  fireAndForget(
    "coach-cache-hit-count",
    db
      .update(coachResponseCache)
      .set({ hitCount: sql`${coachResponseCache.hitCount} + 1` })
      .where(eq(coachResponseCache.id, cached.id)),
  );

  return cached.response;
}

/**
 * Cache a coach response for a predefined question.
 * Uses upsert to handle concurrent first-asks.
 */
export async function setCoachCachedResponse(
  userId: string,
  questionHash: string,
  question: string,
  response: string,
  ttlDays = 7,
): Promise<void> {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + ttlDays);

  await db
    .insert(coachResponseCache)
    .values({ userId, questionHash, question, response, expiresAt })
    .onConflictDoUpdate({
      target: [coachResponseCache.userId, coachResponseCache.questionHash],
      set: { response, expiresAt, hitCount: 0 },
    });
}
