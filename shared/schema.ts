import { sql, relations } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  serial,
  integer,
  timestamp,
  decimal,
  real,
  boolean,
  jsonb,
  index,
  uniqueIndex,
  unique,
  check,
  foreignKey,
  date,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { ChatSearchKind } from "./constants/chat-search";
import { DEFAULT_NUTRITION_GOALS } from "./constants/nutrition";
import {
  ALLERGY_NAME_MAX_LENGTH,
  allergySeverities,
  type DerivedRecipeAllergen,
} from "./constants/allergens";
import type { DietConflictId } from "./constants/diet-conflicts";
import type { MealAudience } from "./types/family";
import type { ChatMessageReportReason } from "./constants/chat-message-report";
import type { RecipeReportReason } from "./constants/recipe-report";
import type { SpiceLevel } from "./constants/spice-level";
import type { MealSuggestion } from "./types/meal-suggestions";
import type {
  ReminderMutes,
  ReminderType,
  NotificationPrefs,
} from "./types/reminders";
import type { AiSendOccasion } from "./lib/ai-sends";
import type { MeasurementUnit } from "./lib/units";
import type { HealthConsentEvent } from "./lib/health-consent";
import type { AiSharingEvent } from "./lib/ai-sharing";
import type {
  WeeklyFacts,
  WeeklyReportContent,
} from "./schemas/coach-weekly-report";
import type {
  ConsensusNutritionData,
  VerificationNutrition,
} from "./types/verification";
import type { FrontLabelData } from "./types/front-label";

export const users = pgTable(
  "users",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    username: text("username").notNull().unique(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    /**
     * Staged new email awaiting verification (account email-change flow). NULL
     * when no change is pending. Set by `stagePendingEmail`; swapped into
     * `email` (and cleared) by `applyEmailVerification` once the new address
     * proves control via its verification link. The current `email` is NOT
     * touched until then, so a typo can never point the login gate at an
     * address the user does not control, and `/api/auth/me` reveals nothing
     * about a target address's existence before verification.
     *
     * Intentionally has NO unique constraint: a unique index here would let a
     * stage attempt fail when the target is already taken, re-introducing the
     * exact enumeration oracle this design closes. Uniqueness is enforced only
     * on `email` at commit time (users_email_unique / users_email_lower_unique
     * are the TOCTOU-safe arbiter) — see P3-2026-06-24-change-email-staging.
     */
    pendingEmail: text("pending_email"),
    /**
     * bcrypt hash, or NULL for an account created through Google/Apple that has
     * never set a password. Password login treats NULL as a wrong password (same
     * 401 + dummy bcrypt compare). A password reset sets one.
     */
    password: text("password"),
    displayName: text("display_name"),
    avatarUrl: text("avatar_url"),
    dailyCalorieGoal: integer("daily_calorie_goal").default(
      DEFAULT_NUTRITION_GOALS.calories,
    ),
    dailyProteinGoal: integer("daily_protein_goal"),
    dailyCarbsGoal: integer("daily_carbs_goal"),
    dailyFatGoal: integer("daily_fat_goal"),
    weight: decimal("weight", { precision: 5, scale: 2 }),
    height: decimal("height", { precision: 5, scale: 2 }),
    age: integer("age"),
    gender: text("gender"),
    goalWeight: decimal("goal_weight", { precision: 6, scale: 2 }),
    goalsCalculatedAt: timestamp("goals_calculated_at", { withTimezone: true }),
    onboardingCompleted: boolean("onboarding_completed").default(false),
    measurementUnit: text("measurement_unit")
      .$type<MeasurementUnit>()
      .default("metric")
      .notNull(),
    tokenVersion: integer("token_version").default(0).notNull(),
    /**
     * When two-step verification (an emailed code) was turned on; NULL = off.
     */
    mfaEnabledAt: timestamp("mfa_enabled_at", { withTimezone: true }),
    /**
     * Password reset (emailed 6-digit code). HMAC-SHA256 hex of `userId:code`
     * keyed from JWT_SECRET (server/lib/password-reset-code.ts); NULL = no live
     * code. One live code per account: issuing overwrites, a reset or a
     * committed email change clears. NEVER returned by SafeUser.
     */
    resetCodeHash: text("reset_code_hash"),
    /** Written as now() + 15 min IN SQL — compared against now() in SQL only. */
    resetCodeExpiresAt: timestamp("reset_code_expires_at", {
      withTimezone: true,
    }),
    /** Guesses (failed + in-flight) against the current code; cap 5. */
    resetCodeAttempts: integer("reset_code_attempts").default(0).notNull(),
    /** Codes issued in the current 24 h window — the durable issuance cap. */
    resetIssueCount: integer("reset_issue_count").default(0).notNull(),
    /** Start of that window; NULL = no window open. */
    resetIssueWindowStart: timestamp("reset_issue_window_start", {
      withTimezone: true,
    }),
    subscriptionTier: text("subscription_tier").default("free"),
    subscriptionExpiresAt: timestamp("subscription_expires_at", {
      withTimezone: true,
    }),
    /** IANA timezone string e.g. "America/Los_Angeles". NULL = not yet captured (treated as UTC). */
    timezone: text("timezone"),
    /**
     * Last authenticated use of the app, written at most once an hour (in SQL,
     * against now()) by requireAuth. Retention cleanup treats a user seen in
     * the last 30 days as active. NULL = not seen since this column shipped.
     */
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
    /**
     * AI-sharing permission (privacy audit H3). Set while the user allows
     * their data to go to the AI companies named in `shared/lib/ai-sharing.ts`;
     * NULL = not allowed, and the server makes no AI call for them. Written
     * only by `server/storage/ai-sharing.ts`.
     */
    aiSharingAllowedAt: timestamp("ai_sharing_allowed_at", {
      withTimezone: true,
    }),
    /** The disclosure version the current permission was given against. */
    aiSharingVersion: text("ai_sharing_version"),
    /** Append-only log of every answer; empty = never asked. */
    aiSharingHistory: jsonb("ai_sharing_history")
      .$type<AiSharingEvent[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => ({
    // DB-enforced case-insensitive email uniqueness. The column-level
    // `.unique()` above (users_email_unique) is byte-exact and only holds
    // case-insensitivity by convention (every write path lowercases first). This
    // functional index makes the invariant the database's job, so a future write
    // path that forgets to normalize can't create foo@x / Foo@x duplicates. The
    // plain unique is intentionally KEPT — it backs the `WHERE email = $1`
    // equality lookup in getUserByEmail/register; a lower(email) index can't
    // serve that query shape.
    emailLowerUnique: uniqueIndex("users_email_lower_unique").on(
      sql`lower(${table.email})`,
    ),
    dailyCalorieGoalNonNeg: check(
      "users_daily_calorie_goal_gte0",
      sql`${table.dailyCalorieGoal} >= 0`,
    ),
    dailyProteinGoalNonNeg: check(
      "users_daily_protein_goal_gte0",
      sql`${table.dailyProteinGoal} >= 0`,
    ),
    dailyCarbsGoalNonNeg: check(
      "users_daily_carbs_goal_gte0",
      sql`${table.dailyCarbsGoal} >= 0`,
    ),
    dailyFatGoalNonNeg: check(
      "users_daily_fat_goal_gte0",
      sql`${table.dailyFatGoal} >= 0`,
    ),
  }),
);

/**
 * One row per linked Google/Apple login. Matched ONLY on (provider,
 * provider_subject) — never on email (emails change; Apple's may be a relay).
 * See docs/superpowers/specs/2026-10-04-sign-in-with-google-and-apple-design.md §3.2.
 */
export const userIdentities = pgTable(
  "user_identities",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    provider: text("provider").notNull(),
    providerSubject: text("provider_subject").notNull(),
    /** Display only — never used for matching. */
    email: text("email"),
    isPrivateRelay: boolean("is_private_relay").default(false).notNull(),
    /** AES-256-GCM ciphertext (server/lib/social-identity/token-crypto.ts). Apple only. */
    appleRefreshTokenEnc: text("apple_refresh_token_enc"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => ({
    providerSubjectUnique: uniqueIndex(
      "user_identities_provider_subject_unique",
    ).on(table.provider, table.providerSubject),
    userProviderUnique: uniqueIndex("user_identities_user_provider_unique").on(
      table.userId,
      table.provider,
    ),
    userIdIdx: index("user_identities_user_id_idx").on(table.userId),
    providerCheck: check(
      "user_identities_provider_check",
      sql`${table.provider} in ('google', 'apple')`,
    ),
  }),
);

/** One-use sign-in nonces. Only the SHA-256 hex of the raw nonce is stored. */
export const authNonces = pgTable(
  "auth_nonces",
  {
    nonceHash: text("nonce_hash").primaryKey(),
    purpose: text("purpose").notNull(),
    /** NULL for public nonces; the signed-in user for bound ones (checked at consume). */
    userId: varchar("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    purposeCheck: check(
      "auth_nonces_purpose_check",
      sql`${table.purpose} in ('sign_in', 'link', 'reauth')`,
    ),
    expiresIdx: index("auth_nonces_expires_at_idx").on(table.expiresAt),
  }),
);

/**
 * A verified provider identity waiting on ChooseUsername or the Connect prompt.
 * The client holds only the raw ticket; we store its SHA-256 hex.
 */
export const pendingSocialSignIns = pgTable(
  "pending_social_sign_ins",
  {
    ticketHash: text("ticket_hash").primaryKey(),
    kind: text("kind").notNull(),
    provider: text("provider").notNull(),
    providerSubject: text("provider_subject").notNull(),
    email: text("email").notNull(),
    isPrivateRelay: boolean("is_private_relay").default(false).notNull(),
    /** isAuthoritative(claims) at verification time (linking-policy.ts). */
    providerAuthoritative: boolean("provider_authoritative").notNull(),
    /** The provider's email_verified claim; the new account's emailVerified (sign-up). */
    emailVerified: boolean("email_verified").notNull(),
    displayName: text("display_name"),
    appleRefreshTokenEnc: text("apple_refresh_token_enc"),
    targetUserId: varchar("target_user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    /** Wrong-password attempts on the Connect prompt; capped at 5. */
    attempts: integer("attempts").default(0).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    kindCheck: check(
      "pending_social_sign_ins_kind_check",
      sql`${table.kind} in ('sign_up', 'link')`,
    ),
    expiresIdx: index("pending_social_sign_ins_expires_at_idx").on(
      table.expiresAt,
    ),
  }),
);

/**
 * Failed password guesses through POST /api/auth/social/link, per TARGET
 * account, in a fixed 15-minute window from the first guess (spec §4.4,
 * auth audit 2026-10-10 L15). In Postgres so a deploy never resets the cap.
 * Its own table, not columns on users: a deploy that ever beats the migration
 * breaks only this branch, never every users read.
 */
export const socialLinkGuesses = pgTable("social_link_guesses", {
  userId: varchar("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  count: integer("count").default(0).notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});

/**
 * Code emailed for a signed-in password change (change-password spec §4.2).
 * Its own table — not the Forgot password columns on users — so a stranger
 * who knows only the email can neither use up its limit nor overwrite the
 * code. One row per user; the issue window survives a password change.
 */
export const passwordChangeCodes = pgTable("password_change_codes", {
  userId: varchar("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** HMAC of the live code (hashChangeCode); NULL when none. */
  codeHash: text("code_hash"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  /** Guesses (failed + in-flight) against the live code; a right one counts too. */
  attempts: integer("attempts").default(0).notNull(),
  /** Codes issued in the current window. */
  issueCount: integer("issue_count").default(0).notNull(),
  /** Start of the fixed 24 h issue window. */
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});

/**
 * Code emailed for two-step sign-in (and its setup). Its own table, so it
 * never shares a limit with Forgot password or the change-password code. One
 * row per user.
 */
export const mfaEmailCodes = pgTable("mfa_email_codes", {
  userId: varchar("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** HMAC of the live code (hashSignInCode); NULL when none. */
  codeHash: text("code_hash"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  /** Guesses against the live code; a right one counts too. */
  attempts: integer("attempts").default(0).notNull(),
  /** Codes issued in the current window. */
  issueCount: integer("issue_count").default(0).notNull(),
  /** Start of the fixed 24 h issue window. */
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  /** When the last code was sent — the resend cooldown. */
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }).notNull(),
});

/** One row per account with two-step on (an emailed code). Never serialized. */
export const userMfa = pgTable("user_mfa", {
  userId: varchar("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Consecutive failed second-factor checks (any success resets). */
  failedAttempts: integer("failed_attempts").default(0).notNull(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

/** A password check passed; the second factor has not. Single use. */
export const mfaChallenges = pgTable(
  "mfa_challenges",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** users.token_version at creation — a reset or sign-out kills it. */
    tokenVersion: integer("token_version").notNull(),
    purpose: text("purpose").notNull(), // "login" | "link"
    /** purpose=link: sha256 of the pending link ticket, completed only after verify. */
    linkTicketHash: text("link_ticket_hash"),
    linkMarkEmailVerified: boolean("link_mark_email_verified")
      .default(false)
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (t) => [
    index("mfa_challenges_user_id_idx").on(t.userId),
    check(
      "mfa_challenges_purpose_check",
      sql`${t.purpose} IN ('login', 'link')`,
    ),
    check(
      "mfa_challenges_link_ticket_check",
      sql`(${t.purpose} = 'link') = (${t.linkTicketHash} IS NOT NULL)`,
    ),
  ],
);

/** "Trust this phone": skips the code on password sign-in until expiry (D5). */
export const mfaTrustedDevices = pgTable(
  "mfa_trusted_devices",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** sha256(`mfa-trust:${key}`); the raw key lives only in the phone's Keychain. */
    keyHash: text("key_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (t) => [
    uniqueIndex("mfa_trusted_devices_key_hash_unique").on(t.keyHash),
    index("mfa_trusted_devices_user_id_idx").on(t.userId),
  ],
);

// One severity list and name limit, shared with parseUserAllergies
// (shared/constants/allergens.ts), which checks stored allergies without zod.
export const allergySchema = z.object({
  name: z.string().max(ALLERGY_NAME_MAX_LENGTH),
  severity: z.enum(allergySeverities),
});

export type Allergy = z.infer<typeof allergySchema>;

export const userProfiles = pgTable("user_profiles", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  allergies: jsonb("allergies").$type<Allergy[]>().default([]).notNull(),
  /** Coach mood score −2…+2, decayed on read (shared/lib/mood.ts). Never shown. */
  moodScore: real("mood_score").default(0).notNull(),
  moodUpdatedAt: timestamp("mood_updated_at", { withTimezone: true }),
  /**
   * When the user last cleared everything Coach knows. A note extraction that
   * started before this writes nothing (migration 0051).
   */
  notebookClearedAt: timestamp("notebook_cleared_at", { withTimezone: true }),
  healthConditions: jsonb("health_conditions")
    .$type<string[]>()
    .default([])
    .notNull(),
  dietType: text("diet_type"),
  foodDislikes: jsonb("food_dislikes").$type<string[]>().default([]).notNull(),
  primaryGoal: text("primary_goal"),
  activityLevel: text("activity_level"),
  householdSize: integer("household_size").default(1),
  cuisinePreferences: jsonb("cuisine_preferences")
    .$type<string[]>()
    .default([])
    .notNull(),
  cookingSkillLevel: text("cooking_skill_level"),
  cookingTimeAvailable: text("cooking_time_available"),
  // GLP-1 user profile fields — INTENTIONALLY RETAINED (product decision
  // 2026-06-20, todo P3-2026-06-06): keep the app's GLP-1 awareness rather than
  // strip it post-#384. The live coach GLP-1 behavior is the `medication_glp1`
  // SAFETY pattern in server/services/coach-intent-classifier.ts (routes GLP-1 /
  // metabolic-med questions to safety_refusal). These columns are currently
  // write-only (the profile update whitelist) — not read to tailor coaching — so
  // do NOT auto-drop them in a future dead-column sweep without revisiting this.
  glp1Mode: boolean("glp1_mode").default(false),
  glp1Medication: text("glp1_medication"),
  glp1StartDate: timestamp("glp1_start_date", { withTimezone: true }),
  healthDataConsentAt: timestamp("health_data_consent_at", {
    withTimezone: true,
  }),
  /** Privacy-policy version the current consent was given against. */
  healthDataConsentVersion: text("health_data_consent_version"),
  /** When the user last withdrew the health-data consent (health fields are cleared then). */
  healthDataConsentWithdrawnAt: timestamp("health_data_consent_withdrawn_at", {
    withTimezone: true,
  }),
  /** Append-only log of every consent and withdrawal; written only by storage. */
  healthDataConsentHistory: jsonb("health_data_consent_history")
    .$type<HealthConsentEvent[]>()
    .default(sql`'[]'::jsonb`)
    .notNull(),
  /** The user's own switch for planning meals for family profiles (needs the `familyProfiles` premium flag too). */
  familyPlanningEnabled: boolean("family_planning_enabled")
    .default(false)
    .notNull(),
  /** The user's own switch for the Coach's notes about past days (Pro). */
  dayNotesEnabled: boolean("day_notes_enabled").default(true).notNull(),
  reminderMutes: jsonb("reminder_mutes")
    .$type<ReminderMutes>()
    .default(sql`'{}'::jsonb`)
    .notNull(),
  notificationPrefs: jsonb("notification_prefs")
    .$type<NotificationPrefs>()
    .default(sql`'{}'::jsonb`)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
});

export const pendingReminders = pgTable(
  "pending_reminders",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    type: text("type").$type<ReminderType>().notNull(),
    context: jsonb("context")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("pending_reminders_user_pending_idx").on(
      table.userId,
      table.acknowledgedAt,
    ),
    // Partial index mirrors hasPendingReminderToday() semantics: one unacknowledged reminder per user+type per calendar day.
    uniqueIndex("pending_reminders_user_type_day_idx")
      .on(
        table.userId,
        table.type,
        sql`DATE(${table.scheduledFor} AT TIME ZONE 'UTC')`,
      )
      .where(sql`${table.acknowledgedAt} IS NULL`),
  ],
);

export type PendingReminder = typeof pendingReminders.$inferSelect;
export type InsertPendingReminder = typeof pendingReminders.$inferInsert;

export const scannedItems = pgTable(
  "scanned_items",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, {
        onDelete: "cascade",
      })
      .notNull(),
    barcode: text("barcode"),
    productName: text("product_name").notNull(),
    brandName: text("brand_name"),
    servingSize: text("serving_size"),
    calories: decimal("calories", { precision: 10, scale: 2 }),
    protein: decimal("protein", { precision: 10, scale: 2 }),
    carbs: decimal("carbs", { precision: 10, scale: 2 }),
    fat: decimal("fat", { precision: 10, scale: 2 }),
    fiber: decimal("fiber", { precision: 10, scale: 2 }),
    sugar: decimal("sugar", { precision: 10, scale: 2 }),
    sodium: decimal("sodium", { precision: 10, scale: 2 }),
    imageUrl: text("image_url"),
    sourceType: text("source_type").notNull().default("barcode"),
    photoUrl: text("photo_url"),
    aiConfidence: decimal("ai_confidence", { precision: 3, scale: 2 }),
    preparationMethods: jsonb("preparation_methods").$type<
      { name: string; method: string }[]
    >(),
    analysisIntent: text("analysis_intent"),
    scannedAt: timestamp("scanned_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    idempotencyKey: text("idempotency_key"),
  },
  (table) => [
    index("scanned_items_user_active_idx")
      .on(table.userId, table.scannedAt)
      .where(sql`discarded_at IS NULL`),
    index("scanned_items_scanned_at_idx").on(table.scannedAt),
    check("scanned_items_calories_gte0", sql`${table.calories} >= 0`),
    check("scanned_items_protein_gte0", sql`${table.protein} >= 0`),
    check("scanned_items_carbs_gte0", sql`${table.carbs} >= 0`),
    check("scanned_items_fat_gte0", sql`${table.fat} >= 0`),
    check("scanned_items_fiber_gte0", sql`${table.fiber} >= 0`),
    check("scanned_items_sugar_gte0", sql`${table.sugar} >= 0`),
    check("scanned_items_sodium_gte0", sql`${table.sodium} >= 0`),
    uniqueIndex("scanned_items_idempotency_key_idx")
      .on(table.userId, table.idempotencyKey)
      .where(sql`idempotency_key IS NOT NULL`),
  ],
);

export const dailyLogs = pgTable(
  "daily_logs",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, {
        onDelete: "cascade",
      })
      .notNull(),
    scannedItemId: integer("scanned_item_id").references(
      () => scannedItems.id,
      { onDelete: "cascade" },
    ),
    recipeId: integer("recipe_id").references(() => mealPlanRecipes.id, {
      onDelete: "cascade",
    }),
    mealPlanItemId: integer("meal_plan_item_id").references(
      () => mealPlanItems.id,
      { onDelete: "set null" },
    ),
    source: text("source").notNull().default("scan"),
    servings: decimal("servings", { precision: 5, scale: 2 }).default("1"),
    mealType: text("meal_type"),
    // Recipe logs only: the recipe's per-serving nutrition copied at log time
    // (UNSCALED — readers multiply by `servings`), so editing the recipe later
    // never rewrites past days. Written by `createDailyLog`, never by callers.
    // Null = not snapshotted: a scan log, or a row from before migration 0033.
    calories: decimal("calories", { precision: 10, scale: 2 }),
    protein: decimal("protein", { precision: 10, scale: 2 }),
    carbs: decimal("carbs", { precision: 10, scale: 2 }),
    fat: decimal("fat", { precision: 10, scale: 2 }),
    loggedAt: timestamp("logged_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("daily_logs_user_logged_at_idx").on(table.userId, table.loggedAt),
    index("daily_logs_logged_at_idx").on(table.loggedAt),
    index("daily_logs_meal_plan_item_id_idx").on(table.mealPlanItemId),
    // Prevent duplicate meal plan confirmations
    uniqueIndex("daily_logs_unique_meal_plan_confirm")
      .on(table.userId, table.mealPlanItemId)
      .where(sql`meal_plan_item_id IS NOT NULL`),
    // Prevent ghost rows with no nutrition source
    check(
      "daily_logs_has_source",
      sql`scanned_item_id IS NOT NULL OR recipe_id IS NOT NULL`,
    ),
    check("daily_logs_servings_gt0", sql`${table.servings} > 0`),
    check("daily_logs_calories_gte0", sql`${table.calories} >= 0`),
    check("daily_logs_protein_gte0", sql`${table.protein} >= 0`),
    check("daily_logs_carbs_gte0", sql`${table.carbs} >= 0`),
    check("daily_logs_fat_gte0", sql`${table.fat} >= 0`),
  ],
);

export const nutritionCache = pgTable(
  "nutrition_cache",
  {
    id: serial("id").primaryKey(),
    queryKey: varchar("query_key", { length: 255 }).notNull().unique(),
    normalizedName: varchar("normalized_name", { length: 255 }).notNull(),
    source: varchar("source", { length: 50 }).notNull(),
    data: jsonb("data").notNull(),
    hitCount: integer("hit_count").default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("nutrition_cache_query_key_idx").on(table.queryKey),
    index("nutrition_cache_expires_at_idx").on(table.expiresAt),
  ],
);

export const micronutrientCache = pgTable(
  "micronutrient_cache",
  {
    id: serial("id").primaryKey(),
    queryKey: varchar("query_key", { length: 255 }).notNull().unique(),
    data: jsonb("data").notNull(),
    hitCount: integer("hit_count").default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("micronutrient_cache_query_key_idx").on(table.queryKey),
    index("micronutrient_cache_expires_at_idx").on(table.expiresAt),
  ],
);

// Type for suggestions JSONB
export interface SuggestionData {
  type: "recipe" | "craft" | "pairing";
  title: string;
  description: string;
  difficulty?: string;
  timeEstimate?: string;
}

// Suggestion cache - stores the 4 suggestions per item per user
export const suggestionCache = pgTable(
  "suggestion_cache",
  {
    id: serial("id").primaryKey(),
    scannedItemId: integer("scanned_item_id")
      .references(() => scannedItems.id, { onDelete: "cascade" })
      .notNull(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    profileHash: varchar("profile_hash", { length: 64 }).notNull(),
    suggestions: jsonb("suggestions").$type<SuggestionData[]>().notNull(),
    hitCount: integer("hit_count").default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("suggestion_cache_item_user_profile_idx").on(
      table.scannedItemId,
      table.userId,
      table.profileHash,
    ),
    index("suggestion_cache_expires_at_idx").on(table.expiresAt),
  ],
);

// Instruction cache - stores individual instruction per suggestion
export const instructionCache = pgTable(
  "instruction_cache",
  {
    id: serial("id").primaryKey(),
    suggestionCacheId: integer("suggestion_cache_id")
      .references(() => suggestionCache.id, { onDelete: "cascade" })
      .notNull(),
    suggestionIndex: integer("suggestion_index").notNull(),
    suggestionTitle: text("suggestion_title").notNull(),
    suggestionType: text("suggestion_type").notNull(),
    instructions: text("instructions").notNull(),
    hitCount: integer("hit_count").default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("instruction_cache_suggestion_idx").on(
      table.suggestionCacheId,
      table.suggestionIndex,
    ),
  ],
);

// Saved items types (recipes and activities from suggestions)
export const savedItemTypes = ["recipe", "activity"] as const;
export type SavedItemType = (typeof savedItemTypes)[number];

export const savedItems = pgTable(
  "saved_items",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    // Content type - text with Zod validation (matches existing patterns)
    type: text("type").notNull(),

    // Saved content (frozen at save time - GPT output is non-deterministic)
    title: text("title").notNull(),
    description: text("description"),
    difficulty: text("difficulty"),
    timeEstimate: text("time_estimate"),
    instructions: text("instructions"),

    // Source reference
    sourceItemId: integer("source_item_id").references(() => scannedItems.id, {
      onDelete: "set null",
    }),
    sourceProductName: text("source_product_name"),

    // Link to a real recipe the user saved (catalog or chat Save). Server-set
    // only; both null on a snapshot item. Polymorphic like favourite_recipes,
    // so no FK: the recipe delete paths remove the linked row.
    recipeId: integer("recipe_id"),
    recipeType: text("recipe_type"), // "mealPlan" | "community"

    // Metadata
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("saved_items_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    uniqueIndex("saved_items_user_recipe_unique")
      .on(table.userId, table.recipeType, table.recipeId)
      .where(sql`${table.recipeId} IS NOT NULL`),
    check(
      "saved_items_recipe_link_both_or_neither",
      sql`(${table.recipeId} IS NULL) = (${table.recipeType} IS NULL)`,
    ),
  ],
);

export const usersRelations = relations(users, ({ one, many }) => ({
  scannedItems: many(scannedItems),
  dailyLogs: many(dailyLogs),
  savedItems: many(savedItems),
  favouriteScannedItems: many(favouriteScannedItems),
  favouriteRecipes: many(favouriteRecipes),
  mealPlanRecipes: many(mealPlanRecipes),
  mealPlanItems: many(mealPlanItems),
  transactions: many(transactions),
  groceryLists: many(groceryLists),
  pantryItems: many(pantryItems),
  chatConversations: many(chatConversations),
  profile: one(userProfiles, {
    fields: [users.id],
    references: [userProfiles.userId],
  }),
}));

export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
  user: one(users, {
    fields: [userProfiles.userId],
    references: [users.id],
  }),
}));

export const scannedItemsRelations = relations(
  scannedItems,
  ({ one, many }) => ({
    user: one(users, {
      fields: [scannedItems.userId],
      references: [users.id],
    }),
    dailyLogs: many(dailyLogs),
    savedItems: many(savedItems),
    favourites: many(favouriteScannedItems),
  }),
);

export const dailyLogsRelations = relations(dailyLogs, ({ one }) => ({
  user: one(users, {
    fields: [dailyLogs.userId],
    references: [users.id],
  }),
  scannedItem: one(scannedItems, {
    fields: [dailyLogs.scannedItemId],
    references: [scannedItems.id],
  }),
  recipe: one(mealPlanRecipes, {
    fields: [dailyLogs.recipeId],
    references: [mealPlanRecipes.id],
  }),
  mealPlanItem: one(mealPlanItems, {
    fields: [dailyLogs.mealPlanItemId],
    references: [mealPlanItems.id],
  }),
}));

export const savedItemsRelations = relations(savedItems, ({ one }) => ({
  user: one(users, {
    fields: [savedItems.userId],
    references: [users.id],
  }),
  sourceItem: one(scannedItems, {
    fields: [savedItems.sourceItemId],
    references: [scannedItems.id],
  }),
}));

// Favourite scanned items - bookmarked foods for quick access
export const favouriteScannedItems = pgTable(
  "favourite_scanned_items",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    scannedItemId: integer("scanned_item_id")
      .references(() => scannedItems.id, { onDelete: "cascade" })
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    unique().on(table.userId, table.scannedItemId),
    index("favourite_scanned_items_user_id_idx").on(table.userId),
    index("favourite_scanned_items_scanned_item_id_idx").on(
      table.scannedItemId,
    ),
  ],
);

export const favouriteScannedItemsRelations = relations(
  favouriteScannedItems,
  ({ one }) => ({
    user: one(users, {
      fields: [favouriteScannedItems.userId],
      references: [users.id],
    }),
    scannedItem: one(scannedItems, {
      fields: [favouriteScannedItems.scannedItemId],
      references: [scannedItems.id],
    }),
  }),
);

export const favouriteRecipes = pgTable(
  "favourite_recipes",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recipeId: integer("recipe_id").notNull(),
    recipeType: text("recipe_type").notNull(), // "mealPlan" | "community"
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    unique().on(table.userId, table.recipeId, table.recipeType),
    index("favourite_recipes_user_id_idx").on(table.userId),
    index("favourite_recipes_recipe_idx").on(table.recipeId, table.recipeType),
  ],
);

export const favouriteRecipesRelations = relations(
  favouriteRecipes,
  ({ one }) => ({
    user: one(users, {
      fields: [favouriteRecipes.userId],
      references: [users.id],
    }),
  }),
);

// Community recipes - shared recipes created by premium users
export const communityRecipes = pgTable(
  "community_recipes",
  {
    id: serial("id").primaryKey(),
    authorId: varchar("author_id", { length: 255 }).references(() => users.id, {
      onDelete: "set null",
    }),
    barcode: text("barcode"),
    normalizedProductName: text("normalized_product_name").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    difficulty: text("difficulty"),
    timeEstimate: text("time_estimate"),
    servings: integer("servings").default(2),
    dietTags: jsonb("diet_tags").$type<string[]>().default([]).notNull(),
    mealTypes: jsonb("meal_types").$type<string[]>().default([]).notNull(),
    // Denormalized allergen cache derived from ingredient names via
    // `deriveRecipeAllergens` (shared/constants/allergens.ts). Type-only import
    // — erased at compile time, so no schema↔allergens runtime import cycle.
    // Nullable: `null` means "not yet derived" and is conservatively treated as
    // unsafe by `isRecipeSafeForAllergies`; `[]` means "derived, genuinely no
    // allergens" = safe. Write paths always store a concrete array — `null`
    // only ever appears for rows predating the backfill.
    allergens: jsonb("allergens").$type<DerivedRecipeAllergen[] | null>(),
    // Derived diet-conflict cache (`deriveRecipeDietConflicts`). `null` =
    // "not checked" — diet icons stay hidden. Never coerce with `?? []`.
    dietConflicts: jsonb("diet_conflicts").$type<DietConflictId[] | null>(),
    // AI-set heat level (mild / medium / hot), written when OUR AI writes the
    // recipe. `null` = not worked out (imports, manual entry, no heat) — no icon.
    spiceLevel: text("spice_level").$type<SpiceLevel | null>(),
    instructions: jsonb("instructions").$type<string[]>().notNull(),
    ingredients: jsonb("ingredients")
      .$type<{ name: string; quantity: string; unit: string }[]>()
      .default([])
      .notNull(),
    caloriesPerServing: decimal("calories_per_serving", {
      precision: 10,
      scale: 2,
    }),
    proteinPerServing: decimal("protein_per_serving", {
      precision: 10,
      scale: 2,
    }),
    carbsPerServing: decimal("carbs_per_serving", { precision: 10, scale: 2 }),
    fatPerServing: decimal("fat_per_serving", { precision: 10, scale: 2 }),
    imageUrl: text("image_url"),
    isPublic: boolean("is_public").default(true),
    // Set while we have taken a reported recipe down; its author can't share it
    // again until it is put back. Written only by storage/recipe-takedown.ts.
    takenDownAt: timestamp("taken_down_at", { withTimezone: true }),
    // Set with takenDownAt: whether putting it back shares it again.
    sharedWhenTakenDown: boolean("shared_when_taken_down"),
    remixedFromId: integer("remixed_from_id").references(
      (): AnyPgColumn => communityRecipes.id,
      { onDelete: "set null" },
    ),
    remixedFromTitle: text("remixed_from_title"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    sourceMessageId: integer("source_message_id"),

    // Popularity tracking
    popularityFavorites: integer("popularity_favorites").default(0).notNull(),
    popularityMealPlans: integer("popularity_meal_plans").default(0).notNull(),
    popularityCookSessions: integer("popularity_cook_sessions")
      .default(0)
      .notNull(),
    popularityScore: integer("popularity_score").default(0).notNull(),

    // Promotion state
    isCanonical: boolean("is_canonical").default(false).notNull(),
    canonicalizedAt: timestamp("canonicalized_at", { withTimezone: true }),
    canonicalEnrichedAt: timestamp("canonical_enriched_at", {
      withTimezone: true,
    }),

    // Canonical content (only populated after enrichment)
    canonicalImages: jsonb("canonical_images")
      .$type<string[]>()
      .default([])
      .notNull(),
    instructionDetails: jsonb("instruction_details")
      .$type<(string | null)[]>()
      .default([])
      .notNull(),
    toolsRequired: jsonb("tools_required")
      .$type<{ name: string; affiliateUrl?: string }[]>()
      .default([])
      .notNull(),
    chefTips: jsonb("chef_tips").$type<string[]>().default([]).notNull(),
    cuisineOrigin: text("cuisine_origin"),
    videoUrl: text("video_url"),
  },
  (table) => [
    index("community_recipes_barcode_idx").on(table.barcode),
    index("community_recipes_normalized_name_trgm_idx").using(
      "gin",
      table.normalizedProductName.op("gin_trgm_ops"),
    ),
    index("community_recipes_title_trgm_idx").using(
      "gin",
      table.title.op("gin_trgm_ops"),
    ),
    index("community_recipes_description_trgm_idx").using(
      "gin",
      table.description.op("gin_trgm_ops"),
    ),
    index("community_recipes_author_idx").on(table.authorId),
    index("community_recipes_remixed_from_idx").on(table.remixedFromId),
    index("community_recipes_diet_tags_gin_idx").using("gin", table.dietTags),
    index("community_recipes_meal_types_gin_idx").using("gin", table.mealTypes),
    index("community_recipes_is_public_created_at_idx").on(
      table.isPublic,
      table.createdAt,
    ),
    check("cr_calories_gte0", sql`${table.caloriesPerServing} >= 0`),
    check("cr_protein_gte0", sql`${table.proteinPerServing} >= 0`),
    check("cr_carbs_gte0", sql`${table.carbsPerServing} >= 0`),
    check("cr_fat_gte0", sql`${table.fatPerServing} >= 0`),
    uniqueIndex("community_recipes_source_msg_idx")
      .on(table.sourceMessageId)
      .where(sql`${table.sourceMessageId} IS NOT NULL`),
    index("community_recipes_is_canonical_idx").on(table.isCanonical),
    index("community_recipes_popularity_score_idx").on(table.popularityScore),
  ],
);

// "I tried it" — one row per user per public community recipe. Counts are
// computed from these rows on read; createdAt supports time-windowed
// rankings later (a createdAt-led index is added with that feature).
export const recipeTries = pgTable(
  "recipe_tries",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recipeId: integer("recipe_id")
      .references(() => communityRecipes.id, { onDelete: "cascade" })
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    unique("recipe_tries_user_recipe_uniq").on(table.userId, table.recipeId),
    index("recipe_tries_recipe_created_idx").on(
      table.recipeId,
      table.createdAt,
    ),
  ],
);

export type RecipeTry = typeof recipeTries.$inferSelect;
export type InsertRecipeTry = typeof recipeTries.$inferInsert;

/**
 * A person's report on a shared recipe: the recipe, a reason from a fixed list
 * and who reported. Both FKs cascade, so a report goes with its recipe or with
 * the reporter's account.
 */
export const recipeReports = pgTable(
  "recipe_reports",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recipeId: integer("recipe_id")
      .references(() => communityRecipes.id, { onDelete: "cascade" })
      .notNull(),
    reason: text("reason").notNull().$type<RecipeReportReason>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    // When an email to us covered this report; null = the summary still owes it.
    alertedAt: timestamp("alerted_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "recipe_reports_reason_check",
      sql`${table.reason} IN ('unsafe', 'inaccurate', 'offensive', 'copied', 'other')`,
    ),
    // One report per person per recipe: a second tap changes nothing.
    uniqueIndex("recipe_reports_user_recipe_idx").on(
      table.userId,
      table.recipeId,
    ),
    // The FK's own index: deleting a recipe looks its reports up by this.
    index("recipe_reports_recipe_idx").on(table.recipeId),
  ],
);

// Recipe generation log - tracks daily generation limits
export const recipeGenerationLog = pgTable(
  "recipe_generation_log",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 255 })
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recipeId: integer("recipe_id").references(() => communityRecipes.id, {
      onDelete: "set null",
    }),
    /**
     * Which daily quota this row counts against. "recipe" is the recipe
     * generation quota; every other value is a paid-AI-call cap (see
     * `AI_DAILY_CAPS` in shared/types/premium.ts). Kinds never share a bucket.
     */
    kind: text("kind").default("recipe").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("recipe_gen_log_user_date_idx").on(table.userId, table.generatedAt),
  ],
);

export const communityRecipesRelations = relations(
  communityRecipes,
  ({ one }) => ({
    author: one(users, {
      fields: [communityRecipes.authorId],
      references: [users.id],
    }),
  }),
);

// Preference elicitation picks — recipe-level taste signal
export const tastePicks = pgTable(
  "taste_picks",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => communityRecipes.id, { onDelete: "cascade" }),
    pickedAt: timestamp("picked_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    unique("taste_picks_user_recipe_uniq").on(table.userId, table.recipeId),
    index("taste_picks_user_idx").on(table.userId),
  ],
);

export type TastePick = typeof tastePicks.$inferSelect;
export type InsertTastePick = typeof tastePicks.$inferInsert;

export const tastePicksRelations = relations(tastePicks, ({ one }) => ({
  user: one(users, {
    fields: [tastePicks.userId],
    references: [users.id],
  }),
  recipe: one(communityRecipes, {
    fields: [tastePicks.recipeId],
    references: [communityRecipes.id],
  }),
}));

export const recipeGenerationLogRelations = relations(
  recipeGenerationLog,
  ({ one }) => ({
    user: one(users, {
      fields: [recipeGenerationLog.userId],
      references: [users.id],
    }),
    recipe: one(communityRecipes, {
      fields: [recipeGenerationLog.recipeId],
      references: [communityRecipes.id],
    }),
  }),
);

// ============================================================================
// MEAL PLANNING TABLES
// ============================================================================

export const mealPlanRecipes = pgTable(
  "meal_plan_recipes",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
      }),
    title: text("title").notNull(),
    description: text("description"),
    sourceType: text("source_type").notNull().default("user_created"),
    sourceUrl: text("source_url"),
    externalId: text("external_id"),
    cuisine: text("cuisine"),
    difficulty: text("difficulty"),
    servings: integer("servings").default(2),
    prepTimeMinutes: integer("prep_time_minutes"),
    cookTimeMinutes: integer("cook_time_minutes"),
    imageUrl: text("image_url"),
    instructions: jsonb("instructions")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    dietTags: jsonb("diet_tags").$type<string[]>().default([]).notNull(),
    mealTypes: jsonb("meal_types").$type<string[]>().default([]).notNull(),
    // Denormalized allergen cache derived from ingredient names via
    // `deriveRecipeAllergens` (shared/constants/allergens.ts). Type-only import
    // — erased at compile time, so no schema↔allergens runtime import cycle.
    // Nullable: `null` means "not yet derived" and is conservatively treated as
    // unsafe by `isRecipeSafeForAllergies`; `[]` means "derived, genuinely no
    // allergens" = safe. Write paths always store a concrete array — `null`
    // only ever appears for rows predating the backfill.
    allergens: jsonb("allergens").$type<DerivedRecipeAllergen[] | null>(),
    // Derived diet-conflict cache (`deriveRecipeDietConflicts`). `null` =
    // "not checked" — diet icons stay hidden. Never coerce with `?? []`.
    dietConflicts: jsonb("diet_conflicts").$type<DietConflictId[] | null>(),
    // AI-set heat level (mild / medium / hot), written when OUR AI writes the
    // recipe. `null` = not worked out (imports, manual entry, no heat) — no icon.
    spiceLevel: text("spice_level").$type<SpiceLevel | null>(),
    caloriesPerServing: decimal("calories_per_serving", {
      precision: 10,
      scale: 2,
    }),
    proteinPerServing: decimal("protein_per_serving", {
      precision: 10,
      scale: 2,
    }),
    carbsPerServing: decimal("carbs_per_serving", {
      precision: 10,
      scale: 2,
    }),
    fatPerServing: decimal("fat_per_serving", { precision: 10, scale: 2 }),
    fiberPerServing: decimal("fiber_per_serving", {
      precision: 10,
      scale: 2,
    }),
    sugarPerServing: decimal("sugar_per_serving", {
      precision: 10,
      scale: 2,
    }),
    sodiumPerServing: decimal("sodium_per_serving", {
      precision: 10,
      scale: 2,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    // Soft delete. `null` = live. Deleting a recipe stamps this instead of
    // removing the row, because daily_logs.recipe_id points here and a hard
    // delete cascaded the user's logged history away. Every user-facing read
    // filters `deleted_at IS NULL`; nutrition-history reads (getDailySummary)
    // deliberately do not.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("meal_plan_recipes_user_id_idx").on(table.userId),
    // Partial: a deleted recipe must not block saving the same catalog
    // recipe again.
    uniqueIndex("meal_plan_recipes_user_external_id_idx")
      .on(table.userId, table.externalId)
      .where(sql`deleted_at IS NULL`),
    index("meal_plan_recipes_title_trgm_idx").using(
      "gin",
      table.title.op("gin_trgm_ops"),
    ),
    index("meal_plan_recipes_description_trgm_idx").using(
      "gin",
      table.description.op("gin_trgm_ops"),
    ),
    check("mpr_calories_gte0", sql`${table.caloriesPerServing} >= 0`),
    check("mpr_protein_gte0", sql`${table.proteinPerServing} >= 0`),
    check("mpr_carbs_gte0", sql`${table.carbsPerServing} >= 0`),
    check("mpr_fat_gte0", sql`${table.fatPerServing} >= 0`),
    check("mpr_fiber_gte0", sql`${table.fiberPerServing} >= 0`),
    check("mpr_sugar_gte0", sql`${table.sugarPerServing} >= 0`),
    check("mpr_sodium_gte0", sql`${table.sodiumPerServing} >= 0`),
    check("mpr_servings_gt0", sql`${table.servings} > 0`),
    index("meal_plan_recipes_diet_tags_gin_idx").using("gin", table.dietTags),
    index("meal_plan_recipes_meal_types_gin_idx").using("gin", table.mealTypes),
  ],
);

// One generated picture per dish name, shared by everyone's quick entries.
// `nameHash` is `dishImageKey(title)` (server/lib/dish-image-key.ts): a hash,
// so typed text never sits in a table that outlives the account that typed it.
// Only pictures the server generated are recorded here — never a supplied one.
// No user column on purpose: a row is a reference that keeps the stored image
// alive after its first entry or account is deleted (account-images.ts).
export const dishImages = pgTable("dish_images", {
  nameHash: text("name_hash").primaryKey(),
  imageUrl: text("image_url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const recipeIngredients = pgTable(
  "recipe_ingredients",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .references(() => mealPlanRecipes.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    quantity: decimal("quantity", { precision: 10, scale: 2 }),
    unit: text("unit"),
    category: text("category").default("other"),
    displayOrder: integer("display_order").default(0),
  },
  (table) => [
    index("recipe_ingredients_recipe_id_idx").on(table.recipeId),
    check("recipe_ingredients_quantity_gte0", sql`${table.quantity} >= 0`),
  ],
);

/**
 * Other people the user plans meals for (health data, some of them children).
 * Never sent to an AI provider. `unique (id, user_id)` backs the composite
 * foreign key from `meal_plan_items`, which ties a meal's profile to the same
 * user in the database.
 */
export const familyProfiles = pgTable(
  "family_profiles",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    allergies: jsonb("allergies").$type<Allergy[]>().default([]).notNull(),
    note: text("note"),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    check(
      "family_profiles_name_check",
      sql`char_length(btrim(${table.name})) BETWEEN 1 AND 50`,
    ),
    check(
      "family_profiles_note_check",
      sql`${table.note} IS NULL OR char_length(${table.note}) <= 200`,
    ),
    unique("family_profiles_id_user_id_unique").on(table.id, table.userId),
    index("family_profiles_user_sort_idx").on(table.userId, table.sortOrder),
  ],
);

export type FamilyProfile = typeof familyProfiles.$inferSelect;
export type InsertFamilyProfile = typeof familyProfiles.$inferInsert;

export const mealPlanItems = pgTable(
  "meal_plan_items",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recipeId: integer("recipe_id").references(() => mealPlanRecipes.id, {
      onDelete: "cascade",
    }),
    scannedItemId: integer("scanned_item_id").references(
      () => scannedItems.id,
      { onDelete: "cascade" },
    ),
    plannedDate: date("planned_date").notNull(),
    mealType: text("meal_type").notNull(),
    servings: decimal("servings", { precision: 5, scale: 2 }).default("1"),
    sortOrder: integer("sort_order").default(0),
    /** Who the meal is for: 'self', 'shared' (the household) or 'profile' (one family profile). */
    audience: text("audience").$type<MealAudience>().default("self").notNull(),
    familyProfileId: integer("family_profile_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("meal_plan_items_user_date_idx").on(table.userId, table.plannedDate),
    index("meal_plan_items_meal_type_created_idx").on(
      table.mealType,
      table.createdAt,
    ),
    // Exactly one nutrition source — recipe XOR scanned item
    check(
      "meal_plan_items_source_xor",
      sql`num_nonnulls(recipe_id, scanned_item_id) = 1`,
    ),
    check("meal_plan_items_servings_gt0", sql`${table.servings} > 0`),
    check(
      "meal_plan_items_audience_check",
      sql`${table.audience} IN ('self', 'shared', 'profile')`,
    ),
    // A profile id exactly when the audience is a profile
    check(
      "meal_plan_items_audience_profile_check",
      sql`(${table.audience} = 'profile') = (${table.familyProfileId} IS NOT NULL)`,
    ),
    // The profile must belong to the same user as the meal
    foreignKey({
      name: "meal_plan_items_family_profile_user_fk",
      columns: [table.familyProfileId, table.userId],
      foreignColumns: [familyProfiles.id, familyProfiles.userId],
    }).onDelete("cascade"),
    index("meal_plan_items_family_profile_idx").on(table.familyProfileId),
  ],
);

// Meal planning relations
export const mealPlanRecipesRelations = relations(
  mealPlanRecipes,
  ({ one, many }) => ({
    user: one(users, {
      fields: [mealPlanRecipes.userId],
      references: [users.id],
    }),
    ingredients: many(recipeIngredients),
    mealPlanItems: many(mealPlanItems),
  }),
);

export const recipeIngredientsRelations = relations(
  recipeIngredients,
  ({ one }) => ({
    recipe: one(mealPlanRecipes, {
      fields: [recipeIngredients.recipeId],
      references: [mealPlanRecipes.id],
    }),
  }),
);

export const mealPlanItemsRelations = relations(mealPlanItems, ({ one }) => ({
  user: one(users, {
    fields: [mealPlanItems.userId],
    references: [users.id],
  }),
  recipe: one(mealPlanRecipes, {
    fields: [mealPlanItems.recipeId],
    references: [mealPlanRecipes.id],
  }),
  scannedItem: one(scannedItems, {
    fields: [mealPlanItems.scannedItemId],
    references: [scannedItems.id],
  }),
}));

// ============================================================================
// CHAT CONVERSATIONS
// ============================================================================

export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    title: text("title").notNull(),
    type: text("type").notNull().default("coach"), // 'coach' | 'recipe' | 'remix'
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    isPinned: boolean("is_pinned").default(false).notNull(),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("chat_conversations_user_id_idx").on(table.userId),
    index("chat_conversations_user_type_idx").on(table.userId, table.type),
    // M14 (2026-04-18): getChatConversations filters by userId and sorts by
    // updatedAt DESC — composite index eliminates the sort+filter scan.
    index("chat_conversations_user_updated_at_idx").on(
      table.userId,
      table.updatedAt,
    ),
    index("chat_conversations_title_trgm_idx").using(
      "gin",
      table.title.op("gin_trgm_ops"),
    ),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .references(() => chatConversations.id, { onDelete: "cascade" })
      .notNull(),
    role: text("role").notNull(), // "user" | "assistant" | "system"
    content: text("content").notNull(),
    metadata: jsonb("metadata"),
    turnKey: text("turn_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    // Kept alongside the composite index below: getChatMessageCount is the
    // only other query that filters on conversationId alone, and while the
    // composite index's leading column can serve it too, this table is
    // still small pre-launch scale — see the EXPLAIN evidence in this
    // todo's Updates section (todos/ or todos/archive/, by the time it's
    // read — P3-2026-09-24-chat-messages-newest-first-order-index.md).
    index("chat_messages_conversation_id_idx").on(table.conversationId),
    index("chat_messages_conv_role_created_idx").on(
      table.conversationId,
      table.role,
      table.createdAt,
    ),
    // Covers getChatMessages' `ORDER BY created_at DESC, id DESC LIMIT n`
    // per-conversation — without this, Postgres sorts (or scans) every
    // message in the conversation to return the newest N.
    // `.nullsFirst()` is load-bearing: Drizzle's index builder defaults every
    // column to NULLS LAST, but the query's `desc()` helper emits a bare
    // `DESC`, which Postgres reads as NULLS FIRST. The planner matches NULLS
    // placement syntactically (NOT NULL columns don't relax it), so a NULLS
    // LAST index still leaves a Sort node on this query.
    index("chat_messages_conv_created_id_idx").on(
      table.conversationId,
      table.createdAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    uniqueIndex("chat_messages_turn_key_idx")
      .on(table.conversationId, table.turnKey)
      .where(sql`${table.turnKey} IS NOT NULL`),
  ],
);

/**
 * Coach write cards (spec docs/superpowers/specs/2026-11-09-coach-write-cards-design.md).
 * SERVER-BUILT from a write tool call: `payload` holds the numbers the server
 * resolved, `edits` the user's counts/ticks/choices, `saved_refs` the rows a
 * save wrote (so Undo removes exactly those). At most one LIVE card per
 * conversation — the partial unique index enforces it.
 */
export const coachWriteCards = pgTable(
  "coach_write_cards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    conversationId: integer("conversation_id")
      .references(() => chatConversations.id, { onDelete: "cascade" })
      .notNull(),
    kind: text("kind")
      .notNull()
      .$type<
        | "food"
        | "grocery"
        | "plan"
        | "pantry"
        | "goals"
        | "allergy"
        | "reminders"
        | "family"
      >(),
    payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),
    edits: jsonb("edits")
      .notNull()
      .default(sql`'{}'::jsonb`)
      .$type<Record<string, unknown>>(),
    status: text("status")
      .notNull()
      .default("live")
      .$type<"live" | "saved" | "replaced" | "expired">(),
    savedRefs: jsonb("saved_refs").$type<CoachWriteCardSavedRefs>(),
    savedAt: timestamp("saved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    check(
      "coach_write_cards_kind_check",
      // Migration 0050 widened the production constraint for 'goals' and
      // 'allergy' together, 0052 for 'reminders' and 0053 for 'family'.
      sql`${table.kind} IN ('food', 'grocery', 'plan', 'pantry', 'goals', 'allergy', 'reminders', 'family')`,
    ),
    check(
      "coach_write_cards_status_check",
      sql`${table.status} IN ('live', 'saved', 'replaced', 'expired')`,
    ),
    uniqueIndex("coach_write_cards_one_live")
      .on(table.conversationId)
      .where(sql`${table.status} = 'live'`),
    index("coach_write_cards_conv_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
  ],
);

/**
 * What the Coach chat's search reads on cards (Coach v2 Phase 5): one row per
 * name a person can see on a card. Cards are saved as JSON, and searching that
 * as text would also find field names. A message's own words are not copied
 * here. Lines go when their message goes.
 */
export const chatSearchLines = pgTable(
  "chat_search_lines",
  {
    id: serial("id").primaryKey(),
    messageId: integer("message_id")
      .references(() => chatMessages.id, { onDelete: "cascade" })
      .notNull(),
    /**
     * The food or plan save card it is on, its row there, and a dish's place
     * among the row's alternatives (null: the one suggested first). The names
     * are the card's as offered: a search checks the card's status and edits.
     */
    cardId: uuid("card_id").references(() => coachWriteCards.id, {
      onDelete: "cascade",
    }),
    cardRow: integer("card_row"),
    cardOption: integer("card_option"),
    kind: text("kind").notNull().$type<ChatSearchKind>(),
    text: text("text").notNull(),
    /** One family member's planned meal: never sent to an AI model. */
    forFamily: boolean("for_family").notNull().default(false),
  },
  (table) => [
    check(
      "chat_search_lines_kind_check",
      sql`${table.kind} IN ('meals', 'recipes', 'plans', 'photos')`,
    ),
    index("chat_search_lines_message_idx").on(table.messageId),
    // For the cascade: a card that is deleted takes its lines with it.
    index("chat_search_lines_card_idx")
      .on(table.cardId)
      .where(sql`${table.cardId} IS NOT NULL`),
  ],
);

/** The rows a write-card save wrote — Undo removes exactly these. */
export interface CoachWriteCardSavedRefs {
  /** Applied at once by the Coach, not by a tap (T2): the longer Undo. */
  loggedAtOnce?: true;
  /** A log applied at once that was undone: kept after the undo, so the
   *  reply's "it's logged" stays gone. False once it was added again. */
  takenBack?: boolean;
  /** Saved by the user's spoken yes on a Coach voice call (V3), not a tap. */
  savedBy?: "voice";
  /** Saved by a button on a card the Coach put together (Coach v2 Phase 5):
   *  which one, so a second tap finds it. Undo closes such a row for good. */
  composed?: {
    messageId: number;
    blockIndex: number;
    buttonId: string;
    choice: number;
  };
  scannedItemIds?: number[];
  groceryItemIds?: number[];
  createdListId?: number;
  /** The list the grocery items went to (receipt + undo). */
  listId?: number;
  /** Grocery and plan cards: items the list had no room for. */
  groceryListFull?: number;
  mealPlanItemIds?: number[];
  copiedRecipeIds?: number[];
  /** Goals card: each goal the save changed, as it was before and after.
   *  Undo restores a goal only while it still holds `after`. */
  goalsRestore?: {
    key: "calories" | "protein" | "carbs" | "fat";
    before: number | null;
    after: number;
  }[];
  /** Allergy card: the allergy the save added. Undo removes it only while
   *  the profile still holds it with this severity. */
  allergyAdded?: { name: string; severity: "mild" | "moderate" | "severe" };
  /** Family card: the profile the save created, as saved. Undo deletes it
   *  only while it is unchanged and has no planned meals. */
  familyAdded?: {
    id: number;
    name: string;
    allergies: { name: string; severity: "mild" | "moderate" | "severe" }[];
  };
  /** Family add-an-allergy card (A4): the allergies the save appended to an
   *  existing profile. Undo removes each only while it is still as saved. */
  familyAllergiesAdded?: {
    id: number;
    name: string;
    allergies: { name: string; severity: "mild" | "moderate" | "severe" }[];
  };
  /** Reminders card: each reminder type the save switched, as mutes before
   *  and after. Undo restores a type only while it still holds `after`. */
  remindersRestore?: {
    key: "meal-log" | "commitment" | "daily-checkin" | "pantry-expiring";
    before: boolean;
    after: boolean;
  }[];
  /** Pantry card: the rows this save inserted (Undo deletes them). */
  pantryAddedIds?: number[];
  /** Pantry card: each row the save changed or deleted, as it was before. */
  pantryRestore?: PantryRowCopy[];
  /** Pantry card: what the save did, for the receipt. */
  pantryCounts?: {
    added: number;
    used: number;
    removed: number;
    /** Rows that had changed since the card was built, or did not fit. */
    skipped: number;
  };
}

/**
 * A pantry row as it was before a pantry card changed it. Stored as JSON, so
 * the expiry date is ISO text. `after` is the quantity the save wrote (null when
 * the save deleted the row): Undo restores only a row that still holds it.
 */
export interface PantryRowCopy {
  id: number;
  name: string;
  quantity: string | null;
  unit: string | null;
  category: string | null;
  expiresAt: string | null;
  deleted: boolean;
  after: string | null;
}

/**
 * Paid recipe-finder claims (spec 2026-09-28 §6, D9). Append-only and kept
 * apart from chat rows: a user may delete a message or a whole conversation
 * (which cascades its rows), and neither may hand a claimed slot back. No
 * conversation FK for that reason; messageId only records which row the
 * claim was taken on, and goes null when that row is deleted.
 */
export const recipeFinderClaims = pgTable(
  "recipe_finder_claims",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    kind: text("kind").notNull(), // 'recipe_generation' | 'spoonacular_search'
    messageId: integer("message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    // The daily count: one user, one kind, today's UTC bounds.
    index("recipe_finder_claims_user_kind_created_idx").on(
      table.userId,
      table.kind,
      table.createdAt,
    ),
    // One claim per row and kind, so a repeated claim on a row counts once.
    // NULLs are distinct, so claims whose row was deleted never collide.
    uniqueIndex("recipe_finder_claims_message_kind_idx").on(
      table.messageId,
      table.kind,
    ),
  ],
);

/**
 * A person's report on an AI reply (privacy audit 2026-11-10, G7). Holds the
 * reply's id, a reason from a fixed list and who reported — never the text
 * (owner ruling 2026-11-11). Both FKs cascade: a report means nothing once its
 * reply is gone, so deleting a chat, the retention purge and account deletion
 * all remove it with no code of their own.
 */
export const chatMessageReports = pgTable(
  "chat_message_reports",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    messageId: integer("message_id")
      .references(() => chatMessages.id, { onDelete: "cascade" })
      .notNull(),
    reason: text("reason").notNull().$type<ChatMessageReportReason>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    check(
      "chat_message_reports_reason_check",
      sql`${table.reason} IN ('inaccurate', 'harmful', 'offensive', 'other')`,
    ),
    // One report per person per reply: a second tap changes nothing.
    uniqueIndex("chat_message_reports_user_message_idx").on(
      table.userId,
      table.messageId,
    ),
    // The FK's own index: deleting a reply looks its reports up by this.
    index("chat_message_reports_message_idx").on(table.messageId),
  ],
);

/**
 * AI-written recipe ideas (inspired-recipes spec 2026-10-12). Spoonacular
 * titles may have inspired them, but nothing from Spoonacular is stored here.
 * Rows expire after 24 h; `madeRecipeId` marks the one the user made. Cards
 * are text-only: `imageUrl` is no longer written (rows from before that change
 * may still hold a photo, which the expiry purge deletes with the row).
 */
export const inspiredSuggestions = pgTable(
  "inspired_suggestions",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    totalMinutes: integer("total_minutes").notNull(),
    tags: jsonb("tags").$type<string[]>().default([]).notNull(),
    imageUrl: text("image_url"),
    /** Set before generation starts so a second tap can't start a second one. */
    makingStartedAt: timestamp("making_started_at", { withTimezone: true }),
    madeRecipeId: integer("made_recipe_id").references(
      () => communityRecipes.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("inspired_suggestions_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("inspired_suggestions_expires_idx").on(table.expiresAt),
  ],
);
export type InspiredSuggestionRow = typeof inspiredSuggestions.$inferSelect;

export const chatConversationsRelations = relations(
  chatConversations,
  ({ one, many }) => ({
    user: one(users, {
      fields: [chatConversations.userId],
      references: [users.id],
    }),
    messages: many(chatMessages),
  }),
);

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  conversation: one(chatConversations, {
    fields: [chatMessages.conversationId],
    references: [chatConversations.id],
  }),
}));

// ============================================================================
// MENU SCANS
// ============================================================================

export const menuScans = pgTable(
  "menu_scans",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    restaurantName: text("restaurant_name"),
    cuisine: text("cuisine"),
    menuItems: jsonb("menu_items")
      .$type<
        {
          name: string;
          description?: string;
          price?: string;
          calories?: number;
          protein?: number;
          carbs?: number;
          fat?: number;
        }[]
      >()
      .default([])
      .notNull(),
    imageUrl: text("image_url"),
    scannedAt: timestamp("scanned_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("menu_scans_user_scanned_at_idx").on(table.userId, table.scannedAt),
  ],
);

export const menuScansRelations = relations(menuScans, ({ one }) => ({
  user: one(users, {
    fields: [menuScans.userId],
    references: [users.id],
  }),
}));

export type MenuScan = typeof menuScans.$inferSelect;
export type InsertMenuScan = typeof menuScans.$inferInsert;

// ============================================================================
// RECEIPT SCANS (Receipt Scanner for Pantry)
// ============================================================================

export const receiptScans = pgTable(
  "receipt_scans",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    itemCount: integer("item_count").default(0),
    photoCount: integer("photo_count").default(1),
    status: text("status").notNull().default("completed"),
    scannedAt: timestamp("scanned_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("receipt_scans_user_id_idx").on(table.userId),
    index("receipt_scans_scanned_at_idx").on(table.scannedAt),
  ],
);

export const receiptScansRelations = relations(receiptScans, ({ one }) => ({
  user: one(users, {
    fields: [receiptScans.userId],
    references: [users.id],
  }),
}));

export type ReceiptScan = typeof receiptScans.$inferSelect;
export type InsertReceiptScan = typeof receiptScans.$inferInsert;

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  email: true,
  password: true,
});

export const insertScannedItemSchema = createInsertSchema(scannedItems).omit({
  id: true,
  scannedAt: true,
});

export const insertDailyLogSchema = createInsertSchema(dailyLogs).omit({
  id: true,
  loggedAt: true,
  // The recipe snapshot is copied by `createDailyLog`, never supplied.
  calories: true,
  protein: true,
  carbs: true,
  fat: true,
});

export const insertUserProfileSchema = createInsertSchema(userProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type UserIdentity = typeof userIdentities.$inferSelect;
export type InsertUserIdentity = typeof userIdentities.$inferInsert;
export type AuthNonce = typeof authNonces.$inferSelect;
export type PendingSocialSignIn = typeof pendingSocialSignIns.$inferSelect;
export type UserMfa = typeof userMfa.$inferSelect;
export type MfaChallenge = typeof mfaChallenges.$inferSelect;
export type InsertScannedItem = z.infer<typeof insertScannedItemSchema>;
export type ScannedItem = typeof scannedItems.$inferSelect;
export type InsertDailyLog = z.infer<typeof insertDailyLogSchema>;
export type DailyLog = typeof dailyLogs.$inferSelect;
export type InsertUserProfile = z.infer<typeof insertUserProfileSchema>;
export type UserProfile = typeof userProfiles.$inferSelect;
export type NutritionCache = typeof nutritionCache.$inferSelect;
export type MicronutrientCache = typeof micronutrientCache.$inferSelect;
export type SuggestionCache = typeof suggestionCache.$inferSelect;
export type InstructionCache = typeof instructionCache.$inferSelect;
export type SavedItem = typeof savedItems.$inferSelect;
export type InsertSavedItem = typeof savedItems.$inferInsert;
export type CommunityRecipe = typeof communityRecipes.$inferSelect;
export type InsertCommunityRecipe = typeof communityRecipes.$inferInsert;
export type RecipeGenerationLog = typeof recipeGenerationLog.$inferSelect;

// ============================================================================
// TRANSACTIONS (subscription purchases)
// ============================================================================

export const transactions = pgTable(
  "transactions",
  {
    id: serial("id").primaryKey(),
    // NULL once the account is deleted: the row outlives it (receipt blanked)
    // so a refunded purchase cannot be replayed on a new account. Migration
    // 0038; see claimTransactionAndUpgrade for how an ownerless row is taken
    // over.
    userId: varchar("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    transactionId: text("transaction_id").notNull().unique(),
    receipt: text("receipt").notNull(),
    platform: text("platform").notNull(),
    productId: text("product_id").notNull(),
    status: text("status").default("pending").notNull(),
    // The STORE's revocation time (Apple revocationDate) of the most recent
    // refund applied to this row, even if later reversed. While the row is
    // `revoked`, a receipt purchased at or before it is refused. Kept when the
    // row is re-activated, so a redelivered copy of that refund is ignored.
    // Null when the row was never refunded.
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("transactions_user_id_idx").on(table.userId),
    index("transactions_status_idx").on(table.status),
  ],
);

export const transactionsRelations = relations(transactions, ({ one }) => ({
  user: one(users, {
    fields: [transactions.userId],
    references: [users.id],
  }),
}));

export type Transaction = typeof transactions.$inferSelect;
export type InsertTransaction = typeof transactions.$inferInsert;

// ============================================================================
// GROCERY LISTS
// ============================================================================

export const groceryLists = pgTable(
  "grocery_lists",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    title: text("title").notNull(),
    dateRangeStart: date("date_range_start").notNull(),
    dateRangeEnd: date("date_range_end").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("grocery_lists_user_date_idx").on(table.userId, table.dateRangeStart),
  ],
);

export const groceryListItems = pgTable(
  "grocery_list_items",
  {
    id: serial("id").primaryKey(),
    groceryListId: integer("grocery_list_id")
      .references(() => groceryLists.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    quantity: decimal("quantity", { precision: 10, scale: 2 }),
    unit: text("unit"),
    category: text("category").default("other"),
    isChecked: boolean("is_checked").default(false),
    isManual: boolean("is_manual").default(false),
    addedToPantry: boolean("added_to_pantry").default(false),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    // Packs of a measured size (L, ml, g, kg, lb, oz): "2 × 500 g" is count 2,
    // quantity 500. 1 for everything else, whose number is in `quantity`.
    // Migration 0055.
    count: integer("count").notNull().default(1),
  },
  (table) => [
    index("grocery_list_items_list_id_idx").on(table.groceryListId),
    check("grocery_list_items_quantity_gte0", sql`${table.quantity} >= 0`),
    check("grocery_list_items_count_gte1", sql`${table.count} >= 1`),
  ],
);

/**
 * The amount a user picked for an item from the grocery list's Amount ▾
 * picker, filled in the next time they add that item with no amount. Written
 * only by the picker (owner ruling E). One row per user and item match key
 * (`matchKey` in shared/lib/grocery-match.ts). Migration 0055.
 */
export const userGroceryDefaults = pgTable(
  "user_grocery_defaults",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    nameKey: text("name_key").notNull(),
    quantity: decimal("quantity", { precision: 10, scale: 2 }).notNull(),
    unit: text("unit"),
    count: integer("count").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("user_grocery_defaults_user_name_idx").on(
      table.userId,
      table.nameKey,
    ),
  ],
);

export type UserGroceryDefault = typeof userGroceryDefaults.$inferSelect;

export const groceryListsRelations = relations(
  groceryLists,
  ({ one, many }) => ({
    user: one(users, {
      fields: [groceryLists.userId],
      references: [users.id],
    }),
    items: many(groceryListItems),
  }),
);

export const groceryListItemsRelations = relations(
  groceryListItems,
  ({ one }) => ({
    groceryList: one(groceryLists, {
      fields: [groceryListItems.groceryListId],
      references: [groceryLists.id],
    }),
  }),
);

// ============================================================================
// PANTRY ITEMS
// ============================================================================

export const pantryItems = pgTable(
  "pantry_items",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    quantity: decimal("quantity", { precision: 10, scale: 2 }),
    unit: text("unit"),
    category: text("category").default("other"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    addedAt: timestamp("added_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("pantry_items_user_id_idx").on(table.userId),
    index("pantry_items_user_expires_idx").on(table.userId, table.expiresAt),
    check("pantry_items_quantity_gte0", sql`${table.quantity} >= 0`),
  ],
);

export const pantryItemsRelations = relations(pantryItems, ({ one }) => ({
  user: one(users, {
    fields: [pantryItems.userId],
    references: [users.id],
  }),
}));

// ============================================================================
// MEAL SUGGESTION CACHE
// ============================================================================

export const mealSuggestionCache = pgTable(
  "meal_suggestion_cache",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    cacheKey: varchar("cache_key", { length: 255 }).notNull().unique(),
    suggestions: jsonb("suggestions").$type<MealSuggestion[]>().notNull(),
    hitCount: integer("hit_count").default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("meal_suggestion_cache_key_idx").on(table.cacheKey),
    index("meal_suggestion_cache_expires_idx").on(table.expiresAt),
    // getDailyMealSuggestionCount (per-user, createdAt range) + user FK cascade
    index("meal_suggestion_cache_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
  ],
);

export const mealSuggestionCacheRelations = relations(
  mealSuggestionCache,
  ({ one }) => ({
    user: one(users, {
      fields: [mealSuggestionCache.userId],
      references: [users.id],
    }),
  }),
);

// Coach response cache — per-user cache for predefined coach questions
// Only used for questions WITHOUT screenContext; keyed by userId + question hash
export const coachResponseCache = pgTable(
  "coach_response_cache",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    questionHash: varchar("question_hash", { length: 64 }).notNull(),
    question: text("question").notNull(),
    response: text("response").notNull(),
    hitCount: integer("hit_count").default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    // Composite unique index matching semantic intent: one cache entry per
    // (user, question). The questionHash already embeds userId (see
    // hashCoachCacheKey), so this makes the DB constraint align with intent.
    uniqueIndex("coach_response_cache_hash_idx").on(
      table.userId,
      table.questionHash,
    ),
    index("coach_response_cache_expires_idx").on(table.expiresAt),
    index("coach_response_cache_user_idx").on(table.userId),
  ],
);

export const coachResponseCacheRelations = relations(
  coachResponseCache,
  ({ one }) => ({
    user: one(users, {
      fields: [coachResponseCache.userId],
      references: [users.id],
    }),
  }),
);

// ============================================================================
// COACH NOTEBOOK
// ============================================================================

export const coachNotebook = pgTable(
  "coach_notebook",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    type: text("type").notNull(), // "insight" | "commitment" | "preference" | "goal" | "motivation" | "emotional_context" | "conversation_summary" | "coaching_strategy"
    content: text("content").notNull(),
    status: text("status").default("active").notNull(), // "active" | "completed" | "expired" | "archived"
    followUpDate: timestamp("follow_up_date", { withTimezone: true }),
    sourceConversationId: integer("source_conversation_id").references(
      () => chatConversations.id,
      { onDelete: "set null" },
    ),
    /**
     * Deduplication fingerprint for a conversation-turn write. SHA-256 hex of
     * `${userId}:${sourceConversationId}:${entry.type}:${entry.content}:${lastUser}:${lastAssistant}`
     * (or a weekly bucket for `coaching_strategy`).
     * Nullable for historical rows. A unique index on this column (when not
     * null) makes `createNotebookEntries` idempotent when the SSE stream is
     * retried.
     *
     * Mapped to the pre-existing `turn_fingerprint` column in Postgres.
     */
    dedupeKey: text("turn_fingerprint"),
    /**
     * Visible memory (spec 2026-11-08): set when the user saw the save and
     * didn't undo it, or confirmed/edited it on the "What Coach knows" page.
     * Only confirmed entries may be spoken by the coach.
     */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    /** Short second-person label for a commitment ("pumpkin seeds on your salad"). */
    label: text("label"),
    /** When the save popup showed this entry; null = not shown yet. */
    shownAt: timestamp("shown_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("coach_notebook_user_type_status_idx").on(
      table.userId,
      table.type,
      table.status,
      table.followUpDate,
    ),
    index("coach_notebook_user_follow_up_idx").on(
      table.userId,
      table.followUpDate,
    ),
    index("coach_notebook_source_conv_idx").on(table.sourceConversationId),
    // M16 (2026-04-18): Partial index — only enforce uniqueness when dedupeKey
    // IS NOT NULL so NULL-keyed rows (old entries) don't block each other and
    // onConflictDoNothing correctly skips duplicate keyed inserts.
    uniqueIndex("coach_notebook_turn_fingerprint_idx")
      .on(table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL`),
    index("coach_notebook_due_commitments_idx")
      .on(table.followUpDate)
      .where(sql`${table.type} = 'commitment' AND ${table.status} = 'active'`),
    index("coach_notebook_user_status_idx").on(table.userId, table.status),
    check(
      "coach_notebook_type_check",
      sql`${table.type} IN ('insight', 'commitment', 'preference', 'goal', 'motivation', 'emotional_context', 'conversation_summary', 'coaching_strategy')`,
    ),
    check(
      "coach_notebook_status_check",
      sql`${table.status} IN ('active', 'completed', 'expired', 'archived', 'rejected')`,
    ),
  ],
);

/**
 * The Coach's short note about a day the user chatted ("the story so far").
 * One row per user and day, made before the AI is asked, so a day is asked
 * about once. `none`: the AI was asked and no note is kept (nothing worth one,
 * or it failed our checks). `deleted`: the user deleted it; the row stays so
 * the day isn't written again.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md.
 */
export const chatDaySummaries = pgTable(
  "chat_day_summaries",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    /** The day in the user's time zone when it was written. */
    day: date("day").notNull(),
    state: text("state")
      .notNull()
      .$type<"writing" | "ready" | "none" | "deleted">(),
    text: text("text"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("chat_day_summaries_user_day_idx").on(table.userId, table.day),
    check(
      "chat_day_summaries_state_check",
      sql`${table.state} IN ('writing', 'ready', 'none', 'deleted')`,
    ),
    // Words only on a written day: a deleted one can't keep them.
    check(
      "chat_day_summaries_text_check",
      sql`(${table.state} = 'ready') = (${table.text} IS NOT NULL)`,
    ),
  ],
);

export type ChatDaySummary = typeof chatDaySummaries.$inferSelect;
export type InsertChatDaySummary = typeof chatDaySummaries.$inferInsert;

export const coachNotebookRelations = relations(coachNotebook, ({ one }) => ({
  user: one(users, {
    fields: [coachNotebook.userId],
    references: [users.id],
  }),
  sourceConversation: one(chatConversations, {
    fields: [coachNotebook.sourceConversationId],
    references: [chatConversations.id],
  }),
}));

// Meal planning types
export const insertGroceryListSchema = createInsertSchema(groceryLists).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertGroceryListItemSchema = createInsertSchema(
  groceryListItems,
).omit({
  id: true,
});

export type GroceryList = typeof groceryLists.$inferSelect;
export type InsertGroceryList = z.infer<typeof insertGroceryListSchema>;
export type GroceryListItem = typeof groceryListItems.$inferSelect;
export type InsertGroceryListItem = z.infer<typeof insertGroceryListItemSchema>;
export type MealSuggestionCacheEntry = typeof mealSuggestionCache.$inferSelect;
export type CoachResponseCacheEntry = typeof coachResponseCache.$inferSelect;

export const insertMealPlanRecipeSchema = createInsertSchema(
  mealPlanRecipes,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertRecipeIngredientSchema = createInsertSchema(
  recipeIngredients,
).omit({
  id: true,
});
export const insertMealPlanItemSchema = createInsertSchema(mealPlanItems).omit({
  id: true,
  createdAt: true,
});

export type MealPlanRecipe = typeof mealPlanRecipes.$inferSelect;
// Use Drizzle's native insert inference (mirrors `InsertCommunityRecipe`) so
// the `.$type<DerivedRecipeAllergen[] | null>()` hint on the nullable
// `allergens` jsonb column is preserved — `createInsertSchema` (drizzle-zod
// 0.7.x) loosens a nullable typed jsonb column to a generic `Json` union.
export type InsertMealPlanRecipe = typeof mealPlanRecipes.$inferInsert;
export type RecipeIngredient = typeof recipeIngredients.$inferSelect;
export type InsertRecipeIngredient = z.infer<
  typeof insertRecipeIngredientSchema
>;
export type MealPlanItem = typeof mealPlanItems.$inferSelect;
// Drizzle's native insert inference, like `InsertMealPlanRecipe` above:
// `createInsertSchema` widens the `.$type<MealAudience>()` text column to
// `string`, which the insert then refuses.
export type InsertMealPlanItem = Omit<
  typeof mealPlanItems.$inferInsert,
  "id" | "createdAt"
>;

export const insertPantryItemSchema = createInsertSchema(pantryItems).omit({
  id: true,
  addedAt: true,
  updatedAt: true,
});

export type PantryItem = typeof pantryItems.$inferSelect;
export type InsertPantryItem = z.infer<typeof insertPantryItemSchema>;

export type FavouriteScannedItem = typeof favouriteScannedItems.$inferSelect;

export type ChatConversation = typeof chatConversations.$inferSelect;
export type InsertChatConversation = typeof chatConversations.$inferInsert;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type CoachWriteCard = typeof coachWriteCards.$inferSelect;
export type InsertChatMessage = typeof chatMessages.$inferInsert;

// ============================================================================
// COOKBOOKS
// ============================================================================

export const cookbooks = pgTable(
  "cookbooks",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    description: text("description"),
    coverImageUrl: text("cover_image_url"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [index("cookbooks_user_id_idx").on(table.userId)],
);

export const cookbookRecipes = pgTable(
  "cookbook_recipes",
  {
    id: serial("id").primaryKey(),
    cookbookId: integer("cookbook_id")
      .references(() => cookbooks.id, { onDelete: "cascade" })
      .notNull(),
    recipeId: integer("recipe_id").notNull(),
    recipeType: text("recipe_type").notNull().default("mealPlan"), // 'mealPlan' | 'community'
    addedAt: timestamp("added_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("cookbook_recipes_unique_idx").on(
      table.cookbookId,
      table.recipeId,
      table.recipeType,
    ),
  ],
);

/**
 * Cover-studio candidates waiting to be picked. Short-lived: a new set
 * replaces the user's old one, attaching deletes the picked row, and the
 * hourly purge deletes expired rows and their stored objects. `image_url` is
 * only ever a URL `saveCookbookCover` minted — never client input.
 */
export const cookbookCoverCandidates = pgTable(
  "cookbook_cover_candidates",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    imageUrl: text("image_url").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("cookbook_cover_candidates_user_id_idx").on(table.userId),
    index("cookbook_cover_candidates_expires_idx").on(table.expiresAt),
  ],
);

/**
 * One row per STORED cover-studio set. Kept apart from the candidates, which
 * are deleted on replace and attach. The daily cap is not counted here: it is
 * a claim made before generation (`cookbookCoverSet` in `AI_DAILY_CAPS`).
 */
export const cookbookCoverGenerationLog = pgTable(
  "cookbook_cover_generation_log",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("cookbook_cover_generation_log_user_created_idx").on(
      table.userId,
      table.createdAt,
    ),
  ],
);

export const cookbooksRelations = relations(cookbooks, ({ one, many }) => ({
  user: one(users, {
    fields: [cookbooks.userId],
    references: [users.id],
  }),
  recipes: many(cookbookRecipes),
}));

export const cookbookRecipesRelations = relations(
  cookbookRecipes,
  ({ one }) => ({
    cookbook: one(cookbooks, {
      fields: [cookbookRecipes.cookbookId],
      references: [cookbooks.id],
    }),
  }),
);

export const insertCookbookSchema = createInsertSchema(cookbooks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type Cookbook = typeof cookbooks.$inferSelect;
export type InsertCookbook = z.infer<typeof insertCookbookSchema>;
export type CookbookRecipe = typeof cookbookRecipes.$inferSelect;
export type InsertCookbookRecipe = typeof cookbookRecipes.$inferInsert;

/** Cookbook with recipe count for list views */
export type CookbookWithCount = Cookbook & { recipeCount: number };

/** Resolved recipe data for cookbook detail — normalized from mealPlanRecipes or communityRecipes */
export interface ResolvedCookbookRecipe {
  recipeId: number;
  recipeType: "mealPlan" | "community";
  title: string;
  description: string | null;
  imageUrl: string | null;
  servings: number | null;
  difficulty: string | null;
  addedAt: string;
  // Threaded straight from the source table's derived-allergen cache — `null`
  // means "not yet derived" (fail-closed), `[]` means "derived, none found".
  // Never coerce with `?? []`; that would silently render a false "safe"
  // signal for un-derived recipes. See
  // docs/solutions/conventions/nullable-not-empty-for-derived-safety-columns-2026-05-17.md.
  allergens: DerivedRecipeAllergen[] | null;
}

export type FavouriteRecipe = typeof favouriteRecipes.$inferSelect;

export interface ResolvedFavouriteRecipe {
  recipeId: number;
  recipeType: "mealPlan" | "community";
  title: string;
  description: string | null;
  imageUrl: string | null;
  servings: number | null;
  difficulty: string | null;
  favouritedAt: string;
  // See ResolvedCookbookRecipe.allergens above — same fail-dangerous contract.
  allergens: DerivedRecipeAllergen[] | null;
  // Facts for the attribute icons (spec 2026-10-17). `dietConflicts` has the
  // same contract as `allergens`: `null` = not checked, never `?? []`.
  dietTags: string[];
  dietConflicts: DietConflictId[] | null;
  /** AI-set heat level; `null` = not worked out, no icon. */
  spiceLevel: SpiceLevel | null;
  /** `toTotalTimeMinutes` of the source recipe; `null` when unknown. */
  totalTimeMinutes: number | null;
  /** Hand-picked "Curated" recipe (community rows only; `false` for mealPlan). */
  isCanonical: boolean;
}

// ============================================================================
// Barcode Verification (Community-Verified Product Data)
// ============================================================================

export const barcodeVerifications = pgTable(
  "barcode_verifications",
  {
    id: serial("id").primaryKey(),
    barcode: text("barcode").notNull().unique(),
    verificationLevel: text("verification_level")
      .default("unverified")
      .notNull(),
    consensusNutritionData: jsonb(
      "consensus_nutrition_data",
    ).$type<ConsensusNutritionData>(),
    verificationCount: integer("verification_count").default(0).notNull(),
    frontLabelData: jsonb("front_label_data").$type<FrontLabelData>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("barcode_verifications_level_idx").on(table.verificationLevel),
    check(
      "barcode_verifications_count_gte0",
      sql`${table.verificationCount} >= 0`,
    ),
  ],
);

export const verificationHistory = pgTable(
  "verification_history",
  {
    id: serial("id").primaryKey(),
    barcode: text("barcode")
      .references(() => barcodeVerifications.barcode, { onDelete: "cascade" })
      .notNull(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    extractedNutrition: jsonb("extracted_nutrition")
      .$type<VerificationNutrition>()
      .notNull(),
    ocrConfidence: decimal("ocr_confidence", {
      precision: 3,
      scale: 2,
    }).notNull(),
    isMatch: boolean("is_match"),
    frontLabelScanned: boolean("front_label_scanned").default(false).notNull(),
    frontLabelScannedAt: timestamp("front_label_scanned_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index("verification_history_barcode_idx").on(table.barcode),
    index("verification_history_user_id_idx").on(table.userId),
    unique("verification_history_user_barcode").on(table.barcode, table.userId),
  ],
);

export type BarcodeVerification = typeof barcodeVerifications.$inferSelect;
export type InsertBarcodeVerification =
  typeof barcodeVerifications.$inferInsert;
export type VerificationHistoryEntry = typeof verificationHistory.$inferSelect;
export type InsertVerificationHistory = typeof verificationHistory.$inferInsert;

// ── Reformulation Detection ─────────────────────────────────────────

export const reformulationFlags = pgTable(
  "reformulation_flags",
  {
    id: serial("id").primaryKey(),
    barcode: text("barcode")
      .references(() => barcodeVerifications.barcode, { onDelete: "cascade" })
      .notNull(),
    status: text("status").default("flagged").notNull(), // flagged | resolved
    divergentScanCount: integer("divergent_scan_count").default(0).notNull(),
    previousConsensus:
      jsonb("previous_consensus").$type<ConsensusNutritionData>(), // snapshot of old consensus for audit
    previousVerificationLevel: text("previous_verification_level"),
    previousVerificationCount: integer("previous_verification_count"),
    detectedAt: timestamp("detected_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    index("reformulation_flags_barcode_idx").on(table.barcode),
    index("reformulation_flags_status_idx").on(table.status),
    uniqueIndex("reformulation_flags_active_unique")
      .on(table.barcode)
      .where(sql`status = 'flagged'`),
  ],
);

export type ReformulationFlag = typeof reformulationFlags.$inferSelect;
export type InsertReformulationFlag = typeof reformulationFlags.$inferInsert;

// ── Public API ──────────────────────────────────────────────────────

export const apiKeys = pgTable(
  "api_keys",
  {
    id: serial("id").primaryKey(),
    keyPrefix: varchar("key_prefix", { length: 16 }).notNull(),
    keyHash: text("key_hash").notNull(),
    name: text("name").notNull(),
    tier: text("tier").default("free").notNull(),
    status: text("status").default("active").notNull(),
    ownerId: varchar("owner_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("api_keys_prefix_idx").on(table.keyPrefix),
    index("api_keys_status_idx").on(table.status),
  ],
);

export const apiKeyUsage = pgTable(
  "api_key_usage",
  {
    id: serial("id").primaryKey(),
    apiKeyId: integer("api_key_id")
      .references(() => apiKeys.id, { onDelete: "cascade" })
      .notNull(),
    yearMonth: varchar("year_month", { length: 7 }).notNull(),
    requestCount: integer("request_count").default(0).notNull(),
    lastRequestAt: timestamp("last_request_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("api_key_usage_unique_idx").on(table.apiKeyId, table.yearMonth),
  ],
);

export const barcodeNutrition = pgTable(
  "barcode_nutrition",
  {
    id: serial("id").primaryKey(),
    barcode: text("barcode").notNull().unique(),
    productName: text("product_name"),
    brandName: text("brand_name"),
    servingSize: text("serving_size"),
    calories: decimal("calories", { precision: 10, scale: 2 }),
    protein: decimal("protein", { precision: 10, scale: 2 }),
    carbs: decimal("carbs", { precision: 10, scale: 2 }),
    fat: decimal("fat", { precision: 10, scale: 2 }),
    source: text("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    check("bn_calories_gte0", sql`${table.calories} >= 0`),
    check("bn_protein_gte0", sql`${table.protein} >= 0`),
    check("bn_carbs_gte0", sql`${table.carbs} >= 0`),
    check("bn_fat_gte0", sql`${table.fat} >= 0`),
  ],
);

// ── Carousel (recipe discovery) ──────────────────────────────────────

export const recipeDismissals = pgTable(
  "recipe_dismissals",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recipeIdentifier: text("recipe_identifier").notNull(),
    source: text("source").notNull(),
    // One of RECIPE_DISMISS_REASONS; null = hidden without being asked.
    reason: text("reason"),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("recipe_dismissals_user_recipe_idx").on(
      table.userId,
      table.recipeIdentifier,
    ),
  ],
);

export type RecipeDismissal = typeof recipeDismissals.$inferSelect;
export type InsertRecipeDismissal = typeof recipeDismissals.$inferInsert;

// ── Type exports ─────────────────────────────────────────────────────

export type ApiKey = typeof apiKeys.$inferSelect;
export type InsertApiKey = typeof apiKeys.$inferInsert;
export type ApiKeyUsage = typeof apiKeyUsage.$inferSelect;
export type InsertApiKeyUsage = typeof apiKeyUsage.$inferInsert;
export type BarcodeNutrition = typeof barcodeNutrition.$inferSelect;
export type InsertBarcodeNutrition = typeof barcodeNutrition.$inferInsert;

export type CoachNotebookEntry = typeof coachNotebook.$inferSelect;
export type InsertCoachNotebookEntry = typeof coachNotebook.$inferInsert;

// ============================================================================
// PUSH TOKENS
// ============================================================================

/**
 * Stores Expo push tokens for server-driven push notification delivery.
 * One row per (userId, token) pair. Tokens are upserted on login so token
 * rotation is handled automatically — a new token replaces the old one for
 * the same (userId, platform) combination.
 */
export const pushTokens = pgTable(
  "push_tokens",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    token: text("token").notNull(),
    platform: text("platform").notNull(), // "ios" | "android"
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("push_tokens_user_platform_idx").on(
      table.userId,
      table.platform,
    ),
  ],
);

export type PushToken = typeof pushTokens.$inferSelect;
export type InsertPushToken = typeof pushTokens.$inferInsert;

/**
 * Notification governance ledger — one row per discretionary notification sent.
 * Powers the daily global cap and the winback cooldown (Phase 1+). Kept SEPARATE
 * from pending_reminders because that table is the coach in-app inbox and its read
 * path (acknowledgeReminders) is type-agnostic — a ledger row
 * there would light the Coach badge. See the notification strategy spec, §4.
 */
export const notificationSends = pgTable(
  "notification_sends",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    category: text("category").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    // One discretionary send per user+category per UTC calendar day = the dedup
    // guard (mirrors pending_reminders' day-bucket index).
    uniqueIndex("notification_sends_user_category_day_idx").on(
      table.userId,
      table.category,
      sql`DATE(${table.sentAt} AT TIME ZONE 'UTC')`,
    ),
    // Supports the winback cooldown lookup (latest send for a user+category).
    index("notification_sends_user_category_sent_idx").on(
      table.userId,
      table.category,
      table.sentAt,
    ),
  ],
);

export type NotificationSend = typeof notificationSends.$inferSelect;
export type InsertNotificationSend = typeof notificationSends.$inferInsert;

/**
 * The log of what was sent to AI companies: one row per event, naming kinds of
 * data and companies, never the words, photos or figures. Kept 90 days.
 * Spec: docs/superpowers/specs/2026-12-25-ai-send-log-design.md.
 */
export const aiSends = pgTable(
  "ai_sends",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    /** The server's own id for one request or piece of work (`aiEventId`). */
    requestId: text("request_id").notNull(),
    occasion: text("occasion").notNull().$type<AiSendOccasion>(),
    sent: text("sent").array().default([]).notNull(),
    /** What the Coach looked up with its tools. */
    lookedUp: text("looked_up").array().default([]).notNull(),
    companies: text("companies").array().default([]).notNull(),
    /** The user's chat message, to open the chat there. */
    messageId: integer("message_id").references(() => chatMessages.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("ai_sends_event_idx").on(
      table.userId,
      table.requestId,
      table.occasion,
    ),
    // `.nullsFirst()`: the order `desc()` gives the page (see
    // chat_messages_conv_created_id_idx).
    index("ai_sends_user_idx").on(table.userId, table.id.desc().nullsFirst()),
    // Deleting a message looks for its entry.
    index("ai_sends_message_idx")
      .on(table.messageId)
      .where(sql`${table.messageId} IS NOT NULL`),
  ],
);

export type AiSend = typeof aiSends.$inferSelect;
export type InsertAiSend = typeof aiSends.$inferInsert;

/**
 * Coach weekly report — one row per (user, week). Facts are frozen when the
 * report is made; content is Coach's sentences or the template fallback.
 * Delivery is claimed once (delivered_via) so a push and a popup never both
 * fire. NOT pending_reminders: that table lights the Coach dot.
 * Spec: docs/superpowers/specs/2026-11-10-coach-weekly-report-design.md.
 */
export const coachWeeklyReports = pgTable(
  "coach_weekly_reports",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    weekStart: date("week_start").notNull(),
    weekEnd: date("week_end").notNull(),
    facts: jsonb("facts").notNull().$type<WeeklyFacts>(),
    content: jsonb("content").notNull().$type<WeeklyReportContent>(),
    source: text("source").notNull().$type<"ai" | "template">(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }),
    celebrationShownAt: timestamp("celebration_shown_at", {
      withTimezone: true,
    }),
    pushDueAt: timestamp("push_due_at", { withTimezone: true }),
    deliveredVia: text("delivered_via").$type<"push" | "popup">(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "coach_weekly_reports_source_check",
      sql`${table.source} IN ('ai', 'template')`,
    ),
    check(
      "coach_weekly_reports_delivered_via_check",
      sql`${table.deliveredVia} IS NULL OR ${table.deliveredVia} IN ('push', 'popup')`,
    ),
    unique("coach_weekly_reports_user_week_unique").on(
      table.userId,
      table.weekStart,
    ),
    index("coach_weekly_reports_user_week_idx").on(
      table.userId,
      table.weekStart.desc().nullsFirst(),
    ),
    index("coach_weekly_reports_push_due_idx")
      .on(table.pushDueAt)
      .where(
        sql`${table.deliveredVia} IS NULL AND ${table.pushDueAt} IS NOT NULL`,
      ),
  ],
);

export type CoachWeeklyReport = typeof coachWeeklyReports.$inferSelect;
export type InsertCoachWeeklyReport = typeof coachWeeklyReports.$inferInsert;

export const coachWeeklyReportSettings = pgTable(
  "coach_weekly_report_settings",
  {
    userId: varchar("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    reportEnabled: boolean("report_enabled").notNull().default(true),
    pushEnabled: boolean("push_enabled").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
);

export type CoachWeeklyReportSetting =
  typeof coachWeeklyReportSettings.$inferSelect;

/**
 * Scheduler run claims — one row per (job, run slot) that some server instance
 * has taken. The unique index is the claim: `INSERT ... ON CONFLICT DO NOTHING
 * RETURNING` returns a row for exactly one instance, so a cron tick that fires
 * on several instances runs once. See server/storage/scheduler-runs.ts.
 */
export const schedulerRuns = pgTable(
  "scheduler_runs",
  {
    id: serial("id").primaryKey(),
    jobName: text("job_name").notNull(),
    runSlot: text("run_slot").notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    uniqueIndex("scheduler_runs_job_slot_idx").on(table.jobName, table.runSlot),
  ],
);

export type SchedulerRun = typeof schedulerRuns.$inferSelect;
