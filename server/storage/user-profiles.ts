import {
  type Allergy,
  type UserProfile,
  type InsertUserProfile,
  users,
  userProfiles,
} from "@shared/schema";
import type { ReminderMutes } from "@shared/types/reminders";
import { db } from "../db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { clearFamilyHealthData } from "./family-profiles";
import { expireAllergyCards } from "./coach-write-cards";
import { clearAdjustCardHealthData } from "./chat";
import { forgetDayNotesIn } from "./day-notes";
import {
  coachNotebook,
  coachResponseCache,
  mealSuggestionCache,
  pendingReminders,
} from "@shared/schema";
import {
  HEALTH_CONSENT_VERSION,
  type HealthConsentEvent,
  type ProfileHealthField,
  type UserHealthField,
} from "@shared/lib/health-consent";

/** A one-entry jsonb array to append to `health_data_consent_history`. */
function historyEntry(event: HealthConsentEvent) {
  return sql`${JSON.stringify([event])}::jsonb`;
}

function grantedEvent(at: Date): HealthConsentEvent {
  return {
    event: "granted",
    at: at.toISOString(),
    version: HEALTH_CONSENT_VERSION,
  };
}

// User profile storage, split out of users.ts (pure move). users.ts
// re-exports these, so the storage facade and existing imports are unchanged.

export async function getUserProfile(
  userId: string,
): Promise<UserProfile | undefined> {
  const [profile] = await db
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId));
  return profile || undefined;
}

type AllergiesExecutor = Pick<typeof db, "select" | "update">;

/**
 * The profile's allergies and whether the health-data consent is on record;
 * undefined with no profile row. Pass a transaction to read inside it;
 * `forUpdate` then locks the row until that transaction ends.
 */
export async function getProfileAllergies(
  userId: string,
  executor: AllergiesExecutor = db,
  opts: { forUpdate?: boolean } = {},
): Promise<{ allergies: Allergy[]; hasHealthConsent: boolean } | undefined> {
  const query = executor
    .select({
      allergies: userProfiles.allergies,
      consentAt: userProfiles.healthDataConsentAt,
    })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId));
  const [row] = await (opts.forUpdate ? query.for("update") : query);
  if (!row) return undefined;
  return { allergies: row.allergies, hasHealthConsent: row.consentAt != null };
}

/** Replaces the allergies. Pass a transaction to write inside it. The caller
 *  has checked the health-data consent (routes/_health-consent.ts). */
export async function setProfileAllergies(
  userId: string,
  allergies: Allergy[],
  executor: AllergiesExecutor = db,
): Promise<void> {
  await executor
    .update(userProfiles)
    .set({ allergies, updatedAt: new Date() })
    .where(eq(userProfiles.userId, userId));
}

export async function createUserProfile(
  profile: InsertUserProfile,
): Promise<UserProfile> {
  const [newProfile] = await db
    .insert(userProfiles)
    .values(profile)
    .returning();
  return newProfile;
}

/** Whitelist of fields callers may update on a user profile.
 *  `userId` is excluded — it's a foreign key and immutable after creation.
 *  `healthDataConsentAt` is excluded — it's a legally significant timestamp
 *  generated internally; callers signal intent via the `recordConsent` flag. */
type UpdatableProfileFields = Pick<
  InsertUserProfile,
  | "allergies"
  | "healthConditions"
  | "dietType"
  | "foodDislikes"
  | "primaryGoal"
  | "activityLevel"
  | "householdSize"
  | "cuisinePreferences"
  | "cookingSkillLevel"
  | "cookingTimeAvailable"
  | "glp1Mode"
  | "glp1Medication"
  | "glp1StartDate"
  | "reminderMutes"
>;

export async function updateUserProfile(
  userId: string,
  updates: Partial<UpdatableProfileFields>,
  recordConsent = false,
): Promise<UserProfile | undefined> {
  // Append-only consent: SQL `COALESCE(existing, new)` keeps the first
  // non-null `healthDataConsentAt` so a re-stamp request cannot overwrite
  // the original consent record. The timestamp is generated here from
  // `new Date()` rather than accepted as a parameter so callers cannot
  // supply (or accidentally forward) a backdated value.
  //
  // Runtime strip: even though `UpdatableProfileFields` excludes the column
  // at compile time, defensively destructure it out of the spread so a
  // caller that bypasses TS (`as any`, JS scripts, malformed objects)
  // cannot smuggle a `Date` into the SET clause.
  // `familyPlanningEnabled` is stripped too: only setFamilyPlanningEnabled
  // (behind the premium gate) may change it.
  const {
    healthDataConsentAt: _strip,
    familyPlanningEnabled: _stripFamily,
    ...safeUpdates
  } = updates as Partial<UpdatableProfileFields> & {
    healthDataConsentAt?: Date | null;
    familyPlanningEnabled?: boolean;
  };
  void _strip;
  void _stripFamily;
  const setClause: Record<string, unknown> = {
    ...safeUpdates,
    updatedAt: new Date(),
  };
  if (recordConsent) {
    const now = new Date();
    // Every right-hand side reads the row as it was before this UPDATE, so
    // the version and the history entry are written only when the timestamp
    // is: a consent already on record keeps its own version and adds nothing.
    setClause.healthDataConsentAt = sql`COALESCE(${userProfiles.healthDataConsentAt}, ${now})`;
    setClause.healthDataConsentVersion = sql`CASE WHEN ${userProfiles.healthDataConsentAt} IS NULL THEN ${HEALTH_CONSENT_VERSION} ELSE ${userProfiles.healthDataConsentVersion} END`;
    setClause.healthDataConsentHistory = sql`CASE WHEN ${userProfiles.healthDataConsentAt} IS NULL THEN ${userProfiles.healthDataConsentHistory} || ${historyEntry(grantedEvent(now))} ELSE ${userProfiles.healthDataConsentHistory} END`;
  }
  const [profile] = await db
    .update(userProfiles)
    .set(setClause)
    .where(eq(userProfiles.userId, userId))
    .returning();
  return profile || undefined;
}

/**
 * What a withdrawal writes into each health field. Typed against the shared
 * field lists (`shared/lib/health-consent.ts`), so a field added there fails
 * to compile here until it is cleared too.
 */
const CLEARED_PROFILE_HEALTH = {
  allergies: [],
  healthConditions: [],
  dietType: null,
  primaryGoal: null,
  activityLevel: null,
  glp1Mode: false,
  glp1Medication: null,
  glp1StartDate: null,
} satisfies Record<ProfileHealthField, unknown>;

const CLEARED_USER_HEALTH = {
  weight: null,
  height: null,
  age: null,
  gender: null,
  goalWeight: null,
} satisfies Record<UserHealthField, null>;

/**
 * Withdraws the health-data consent, in one transaction: clears every health
 * field on the profile and the body metrics on the user row, deletes the
 * cached AI answers that were built from them, and replaces the live consent
 * with a withdrawal time. Taste and cooking preferences and the calorie
 * targets are not health data and stay. Returns the cleared profile, or
 * undefined when the user has no profile.
 *
 * This is the only path that clears `healthDataConsentAt` (a later consent is
 * stamped afresh). The record of what was agreed to survives in
 * `healthDataConsentHistory`, which is only ever appended to.
 */
export async function withdrawHealthConsent(
  userId: string,
  opts: { deleteCoachNotes?: boolean } = {},
): Promise<UserProfile | undefined> {
  return db.transaction(async (tx) => {
    const now = new Date();
    // The Coach's allergy cards hold an allergen and the severity chosen.
    // First, before the profile row is touched: a card save locks its card and
    // then the profile, and taking the two in the other order here deadlocks
    // with it.
    await expireAllergyCards(userId, tx);

    // Then the user's row, before the profile row: every transaction that
    // writes both takes `users` first (a goals save does), and the other
    // order deadlocks with it. The same lock strength as the UPDATE below.
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for("no key update");

    const [profile] = await tx
      .update(userProfiles)
      .set({
        ...CLEARED_PROFILE_HEALTH,
        // The inferred mood signal is derived from what the user tells Coach.
        moodScore: 0,
        moodUpdatedAt: null,
        healthDataConsentAt: null,
        healthDataConsentVersion: null,
        healthDataConsentWithdrawnAt: now,
        healthDataConsentHistory: sql`${userProfiles.healthDataConsentHistory} || ${historyEntry({ event: "withdrawn", at: now.toISOString() })}`,
        updatedAt: now,
      })
      .where(eq(userProfiles.userId, userId))
      .returning();
    // Without a profile there is no consent to withdraw and the caller is
    // told so; nothing is deleted.
    if (!profile) return undefined;

    // The user's choice at withdrawal (owner ruling 2026-11-24): delete the
    // notes Coach saved, with the copies of commitment text held in the
    // reminder rows, or keep them. Kept notes are not used while the consent
    // is withdrawn (`coachNotesPaused`). After the profile row, never before:
    // "Clear everything Coach knows" and a note write from a chat turn both
    // take the profile row first and the notes after, and the other order
    // here would deadlock with them.
    if (opts.deleteCoachNotes) {
      await tx.delete(coachNotebook).where(eq(coachNotebook.userId, userId));
      await forgetDayNotesIn(tx, userId);
      await tx
        .delete(pendingReminders)
        .where(
          and(
            eq(pendingReminders.userId, userId),
            eq(pendingReminders.type, "commitment"),
          ),
        );
    }

    await tx.update(users).set(CLEARED_USER_HEALTH).where(eq(users.id, userId));

    // Cached Coach answers and meal ideas were built from the allergies,
    // diet type, goals and body metrics just removed.
    await tx
      .delete(coachResponseCache)
      .where(eq(coachResponseCache.userId, userId));
    await tx
      .delete(mealSuggestionCache)
      .where(eq(mealSuggestionCache.userId, userId));

    // The recipe adjust cards in chat history copied the allergy list and
    // diet type (audit 2026-11-24, L92).
    await clearAdjustCardHealthData(userId, tx);

    // Family profiles' allergies and notes are health data under the same
    // consent; names stay.
    await clearFamilyHealthData(userId, tx);

    return profile;
  });
}

type RemindersExecutor = Pick<typeof db, "select" | "insert">;

/**
 * One user's reminder mutes ({} with no profile row yet). Pass a transaction
 * and `forUpdate` to read them inside a save (the Coach's reminders card), so
 * a change made meanwhile on the settings screen is not written over.
 */
export async function getUserReminderMutes(
  userId: string,
  executor: RemindersExecutor = db,
  opts: { forUpdate?: boolean } = {},
): Promise<ReminderMutes> {
  const query = executor
    .select({ reminderMutes: userProfiles.reminderMutes })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId));
  const [row] = await (opts.forUpdate ? query.for("update") : query);
  return row?.reminderMutes ?? {};
}

/**
 * Merges reminder mutes into the user's profile, creating a bare profile row
 * (every other column defaults) when none exists yet — a plain UPDATE would
 * match nothing for a profile-less account and silently drop the change.
 * Returns the stored mutes after the merge.
 */
export async function saveReminderMutes(
  userId: string,
  mutes: Partial<ReminderMutes>,
  executor: RemindersExecutor = db,
): Promise<ReminderMutes> {
  const [row] = await executor
    .insert(userProfiles)
    .values({ userId, reminderMutes: mutes })
    .onConflictDoUpdate({
      target: userProfiles.userId,
      set: {
        reminderMutes: sql`${userProfiles.reminderMutes} || excluded.reminder_mutes`,
        updatedAt: new Date(),
      },
    })
    .returning({ reminderMutes: userProfiles.reminderMutes });
  return row.reminderMutes;
}

/**
 * Turns the user's family-planning switch on or off, creating a bare profile
 * row (every other column defaults) when none exists yet. Touches only this
 * user's row.
 */
export async function setFamilyPlanningEnabled(
  userId: string,
  enabled: boolean,
): Promise<boolean> {
  const [row] = await db
    .insert(userProfiles)
    .values({ userId, familyPlanningEnabled: enabled })
    .onConflictDoUpdate({
      target: userProfiles.userId,
      set: { familyPlanningEnabled: enabled, updatedAt: new Date() },
    })
    .returning({ familyPlanningEnabled: userProfiles.familyPlanningEnabled });
  return row.familyPlanningEnabled;
}

/**
 * Atomically upserts a user profile and marks onboarding as complete.
 * Used by the POST /api/user/dietary-profile onboarding endpoint.
 *
 * `healthDataConsentAt` is omitted from `profileData` because the timestamp
 * is generated internally; callers signal intent via `recordConsent`.
 */
export async function upsertProfileWithOnboarding(
  userId: string,
  profileData: Omit<InsertUserProfile, "userId" | "healthDataConsentAt">,
  recordConsent = false,
): Promise<UserProfile> {
  // Runtime strip: the parameter type excludes `healthDataConsentAt` at
  // compile time, but defensively destructure it out of the spread so a
  // caller that bypasses TS (`as any`, JS scripts, malformed objects)
  // cannot smuggle a `Date` into the upsert.
  const { healthDataConsentAt: _strip, ...safeProfileData } =
    profileData as Omit<InsertUserProfile, "userId" | "healthDataConsentAt"> & {
      healthDataConsentAt?: Date | null;
    };
  void _strip;

  return db.transaction(async (tx) => {
    // The user's row first, before the profile row: every transaction that
    // writes both takes `users` first (a goals save does), and the other
    // order deadlocks with it.
    await tx
      .update(users)
      .set({ onboardingCompleted: true })
      .where(eq(users.id, userId));

    const [existing] = await tx
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId));

    let result: UserProfile;
    if (existing) {
      // Append-only consent: never overwrite a previously recorded
      // `healthDataConsentAt`. Once consent has been captured, replays of
      // this onboarding endpoint preserve the original timestamp as the
      // legally significant record of agreement. The timestamp is generated
      // here from `new Date()` so callers cannot supply a backdated value.
      const now = new Date();
      const stampConsent = recordConsent && !existing.healthDataConsentAt;
      [result] = await tx
        .update(userProfiles)
        .set({
          ...safeProfileData,
          ...(stampConsent && {
            healthDataConsentAt: now,
            healthDataConsentVersion: HEALTH_CONSENT_VERSION,
            healthDataConsentHistory: sql`${userProfiles.healthDataConsentHistory} || ${historyEntry(grantedEvent(now))}`,
          }),
          updatedAt: now,
        })
        .where(eq(userProfiles.userId, userId))
        .returning();
    } else {
      const now = new Date();
      const insertData: Omit<InsertUserProfile, "userId"> = recordConsent
        ? {
            ...safeProfileData,
            healthDataConsentAt: now,
            healthDataConsentVersion: HEALTH_CONSENT_VERSION,
            healthDataConsentHistory: [grantedEvent(now)],
          }
        : safeProfileData;
      [result] = await tx
        .insert(userProfiles)
        .values({ ...insertData, userId })
        .returning();
    }

    return result;
  });
}

/** Reminder mutes for many users in one query; no profile row, no entry. */
export async function getReminderMutes( // idor-safe
  userIds: string[],
): Promise<Map<string, ReminderMutes | null>> {
  // inArray(col, []) generates degenerate SQL — short-circuit empty input.
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({
      userId: userProfiles.userId,
      reminderMutes: userProfiles.reminderMutes,
    })
    .from(userProfiles)
    .where(inArray(userProfiles.userId, userIds));
  return new Map(rows.map((r) => [r.userId, r.reminderMutes]));
}
