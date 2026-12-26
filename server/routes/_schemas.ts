/**
 * Shared Zod validation schemas used across route modules.
 */
import { z } from "zod";
import { insertUserProfileSchema, allergySchema } from "@shared/schema";
import { measurementUnitSchema } from "@shared/lib/units";
import { AGE_ATTESTATION_ERROR } from "@shared/constants/minimum-age";
import { parseTimezone } from "../lib/civil-date";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordLength,
} from "@shared/constants/password-policy";
import {
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
} from "@shared/constants/username";

// Raw UTF-16 cap on every password field, new or current. 128 code points can
// be up to 256 UTF-16 units (emoji), so the cap sits well above that: any
// password the new-password rule accepts must also be accepted wherever it is
// proved later (sign-in, re-auth, linking).
const PASSWORD_INPUT_MAX_UNITS = 512;

/** The largest value a decimal(10,2) column holds. */
const DECIMAL_10_2_MAX = 99_999_999.99;

/** A blank or whitespace-only string means "not given" — never 0. */
const blankToAbsent = (v: unknown) => {
  if (typeof v !== "string") return v;
  const trimmed = v.trim();
  return trimmed === "" ? undefined : trimmed;
};

/**
 * Only a number or a plain decimal string (optionally with an exponent, as
 * Number#toString writes very small/large values) is a number here. Never
 * z.coerce.number() on its own: it is Number(v), which turns null, true, []
 * and "0x10" into numbers and stores a silent 0 kcal.
 *
 * Each alternative starts differently, so the match is linear. The earlier
 * form `\d*\.?\d+` backtracked quadratically on a long digit run with one bad
 * character: a 40 KB string took 1.6 s and blocked the event loop.
 */
const DECIMAL_STRING = /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?$/i;

/**
 * Zod schema for a decimal column sent as a string or number: a finite number
 * in [0, max], passed on as a string. "NaN" must never reach the column — a
 * `>= 0` CHECK lets it through (Postgres sorts NaN above every number) and one
 * NaN row turns a whole day's SUM into NaN. zod 3's `z.number()` accepts
 * Infinity, hence `.finite()`; a blank string is treated as absent, not 0.
 */
export function boundedNumericStringField(
  max: number,
  options: { nullable: true },
): z.ZodType<string | null, unknown>;
export function boundedNumericStringField(
  max: number,
  options?: { nullable?: false },
): z.ZodType<string | undefined, unknown>;
export function boundedNumericStringField(
  max: number,
  options: { nullable?: boolean } = {},
): z.ZodType<string | null | undefined, unknown> {
  const value = z
    .union([z.number(), z.string().regex(DECIMAL_STRING).transform(Number)])
    .pipe(z.number().finite().min(0).max(max));
  return options.nullable
    ? z
        .preprocess(blankToAbsent, value.nullable().optional())
        .transform((v) => (v == null ? null : v.toString()))
    : z
        .preprocess(blankToAbsent, value.optional())
        .transform((v) => v?.toString());
}

/** A decimal(10,2) value as a string. Returns undefined if absent. */
export const numericStringField = boundedNumericStringField(DECIMAL_10_2_MAX);

/** A decimal(10,2) value as a string. Returns null if absent. */
export const nullableNumericStringField = boundedNumericStringField(
  DECIMAL_10_2_MAX,
  { nullable: true },
);

// Login validation schema - lighter than registration (no format rules, just
// bounds). `username` holds EITHER a username or an email (the route branches
// on "@"; usernames are ^[a-zA-Z0-9_]+$ so the two never collide). The field
// name is kept so installed app versions keep working. 254 = max email length.
export const loginSchema = z.object({
  username: z.string().trim().min(1, "Username is required").max(254),
  password: z
    .string()
    .min(1, "Password is required")
    .max(PASSWORD_INPUT_MAX_UNITS),
  /** "Trust this phone" key from a previous two-step sign-in (spec D5). */
  trustKey: z.string().min(20).max(100).optional(),
});

// The one server-side new-password rule (register, reset, disable). Checks the
// FLOOR (8) and the max in code points; the state-dependent 15 is applied in
// the route, where the account is known (spec §2). No composition rule.
export const newPasswordSchema = z
  .string()
  .max(PASSWORD_INPUT_MAX_UNITS)
  .superRefine((pw, ctx) => {
    const n = passwordLength(pw);
    if (n < PASSWORD_MIN)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Use at least ${PASSWORD_MIN} characters.`,
      });
    if (n > PASSWORD_MAX)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Use at most ${PASSWORD_MAX} characters.`,
      });
  });

// Registration validation schema with username format and password strength
export const registerSchema = z.object({
  username: z
    .string()
    .min(USERNAME_MIN, `Username must be at least ${USERNAME_MIN} characters`)
    .max(USERNAME_MAX, `Username must be at most ${USERNAME_MAX} characters`)
    .regex(
      USERNAME_PATTERN,
      "Username can only contain letters, numbers, and underscores",
    ),
  password: newPasswordSchema,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address")
    .max(254),
  // Age attestation (14+, `shared/constants/minimum-age.ts`) — legal
  // attestation at registration time,
  // not persisted to the DB. z.literal(true) rejects false/undefined/missing.
  ageConfirmed: z.literal(true, {
    error: AGE_ATTESTATION_ERROR,
  }),
  // The "Use two-step verification" switch (password policy spec P4): sets
  // the minimum only (8 on, 15 off) and is never stored.
  twoStep: z.boolean().optional().default(false),
});

// Re-auth proof for sensitive account actions (delete account, connect a new
// sign-in method): the current password, OR a fresh Google/Apple token for an
// identity ALREADY linked to this account (social-only accounts have no
// password). The provider branch needs a `reauth` nonce bound to the caller.
/** The 6-digit code from the two-step email. */
export const secondFactorSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

export const reauthProofSchema = z.union([
  z.object({
    password: z.string().min(1, "Password is required"),
    secondFactor: secondFactorSchema.optional(),
  }),
  z.object({
    provider: z.enum(["google", "apple"]),
    idToken: z.string().min(1).max(8192),
    nonce: z.string().min(1).max(200),
  }),
]);
export type ReauthProof = z.infer<typeof reauthProofSchema>;

// Signed-in password change (change-password spec §4.1). The password and
// Google/Apple variants are reauthProofSchema's own, unchanged; the emailed
// change code never needs a second code (it proves the same inbox).
export const changePasswordSchema = z.object({
  proof: z.union([
    ...reauthProofSchema.options,
    z.object({
      emailCode: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
    }),
  ]),
  newPassword: newPasswordSchema,
});

export const deleteAccountSchema = reauthProofSchema;

// ── Sign in with Google / Apple ────────────────────────────────────────────
const providerEnum = z.enum(["google", "apple"]);
const tokenField = z.string().min(1).max(8192);
const ticketField = z.string().min(1).max(200);
const nonceField = z.string().min(1).max(200);

export const socialNonceSchema = z.object({
  purpose: z.enum(["sign_in", "link", "reauth"]),
});

export const socialSignInSchema = z.object({
  provider: providerEnum,
  idToken: tokenField,
  nonce: nonceField,
  authorizationCode: z.string().min(1).max(2048).optional(),
  fullName: z
    .object({
      givenName: z.string().max(100).nullable(),
      familyName: z.string().max(100).nullable(),
    })
    .optional(),
});

// Reuses registerSchema's rules so a social sign-up can never pick a username
// (or skip the COPPA attestation) that password registration would refuse.
export const completeSocialSignUpSchema = z.object({
  ticket: ticketField,
  username: registerSchema.shape.username,
  ageConfirmed: registerSchema.shape.ageConfirmed,
});

export const socialLinkSchema = z.union([
  z.object({
    ticket: ticketField,
    password: z.string().min(1).max(PASSWORD_INPUT_MAX_UNITS),
  }),
  z.object({
    ticket: ticketField,
    provider: providerEnum,
    idToken: tokenField,
    nonce: nonceField,
  }),
]);

// Owner ruling 2026-10-05: adding a sign-in method needs the same proof as
// deleting the account, so a briefly-borrowed session cannot plant a
// permanent login that survives a password reset.
export const connectIdentitySchema = socialSignInSchema
  .omit({ fullName: true })
  .extend({ proof: reauthProofSchema });

export const providerParamSchema = providerEnum;

// Normalized identically to registerSchema.email (trim + lowercase) so the
// per-email limiter key, the lookup, and the stored address agree.
const resetEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email("Please enter a valid email address")
  .max(254);

export const forgotPasswordSchema = z.object({ email: resetEmail });

export const resetPasswordSchema = z.object({
  email: resetEmail,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
  newPassword: newPasswordSchema,
});

// Email verification: the token is a stateless JWT (URL-delivered, can be long).
export const verifyEmailSchema = z.object({
  token: z.string().min(1, "Token is required").max(2000),
});

// Resend verification: email is normalized identically to registerSchema.
export const resendVerificationSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address")
    .max(254),
});

// Email change: `newEmail` is normalized identically to registerSchema (the
// storage layer + lower(email) unique index assume a trim+lowercase'd value);
// `password` re-authenticates the current account before the change is accepted.
export const changeEmailSchema = z.object({
  newEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address")
    .max(254),
  password: z
    .string()
    .min(1, "Password is required")
    .max(PASSWORD_INPUT_MAX_UNITS),
  secondFactor: secondFactorSchema.optional(),
});

// ── Two-step verification ──────────────────────────────────────────────────
export const mfaPasswordSchema = z.object({
  password: z
    .string()
    .min(1, "Password is required")
    .max(PASSWORD_INPUT_MAX_UNITS),
});
export const mfaDisableSchema = mfaPasswordSchema.extend({
  secondFactor: secondFactorSchema,
});
export const mfaConfirmSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

export const mfaEmailResendSchema = z.object({
  challenge: z.string().min(20).max(100),
});

export const mfaVerifySchema = z.object({
  challenge: z.string().min(20).max(100),
  secondFactor: secondFactorSchema,
  trustDevice: z.boolean().optional(),
});

// Profile update validation schema
export const profileUpdateSchema = z.object({
  displayName: z.string().max(100).optional(),
  dailyCalorieGoal: z.number().int().min(500).max(10000).optional(),
  onboardingCompleted: z.boolean().optional(),
  measurementUnit: measurementUnitSchema.optional(),
  // IANA zone the daily quotas reset in. Stored once (write-once; a later
  // value is ignored), see `storage.setUserTimezoneIfUnset`.
  timezone: z
    .string()
    .max(64)
    .refine((v) => parseTimezone(v) === v, "Invalid IANA timezone")
    .optional(),
});

/** The `reminder_mutes` column: the categories a user can mute, nothing else. */
export const reminderMutesSchema = z
  .object({
    "meal-log": z.boolean().optional(),
    commitment: z.boolean().optional(),
    "daily-checkin": z.boolean().optional(),
    "pantry-expiring": z.boolean().optional(),
  })
  .strict();

const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** The `notification_prefs` column, as `NotificationPrefs` types it. */
const notificationPrefsSchema = z
  .object({
    categories: reminderMutesSchema,
    quietHours: z
      .object({ start: clockTimeSchema, end: clockTimeSchema })
      .strict(),
    ambientPush: z.boolean(),
    transactionalEnabled: z.boolean(),
  })
  .strict();

// Enhanced user profile schema with proper validation for nested objects
export const userProfileInputSchema = insertUserProfileSchema
  .omit({
    // Consent timestamp is never client-supplied — the route stamps `new Date()`
    // server-side when `healthDataConsent === true`. Prevents client clock spoofing
    // and accidental erasure via profile updates.
    healthDataConsentAt: true,
    // Server-written only: the consent version and withdrawal time come from
    // the consent and withdrawal paths, and the mood signal from Coach.
    healthDataConsentVersion: true,
    healthDataConsentWithdrawnAt: true,
    healthDataConsentHistory: true,
    moodScore: true,
    moodUpdatedAt: true,
    // Stamped only by "Clear everything Coach knows"; a client that could
    // reset it would let a late note write through again.
    notebookClearedAt: true,
    // The day notes switch: not a dietary field, so not saved through here.
    dayNotesEnabled: true,
    // Written only by PUT /api/family-planning, behind the premium gate.
    familyPlanningEnabled: true,
  })
  .extend({
    allergies: z.array(allergySchema).max(30).optional(),
    healthConditions: z.array(z.string().max(200)).max(20).optional(),
    foodDislikes: z.array(z.string().max(100)).max(50).optional(),
    cuisinePreferences: z.array(z.string().max(100)).max(20).optional(),
    householdSize: z.number().int().min(1).max(20).optional(),
    dietType: z.string().max(50).optional().nullable(),
    primaryGoal: z.string().max(100).optional().nullable(),
    activityLevel: z.string().max(50).optional().nullable(),
    cookingSkillLevel: z.string().max(50).optional().nullable(),
    cookingTimeAvailable: z.string().max(50).optional().nullable(),
    // JSON columns: the generated schema accepts any JSON for them (their
    // TypeScript type is a cast), so their shape is checked here.
    reminderMutes: reminderMutesSchema.optional(),
    notificationPrefs: notificationPrefsSchema.optional(),
    // Boolean intent flag — `true` means the user accepted the consent screen.
    // The route translates this to a server-stamped `Date`. The actual
    // `healthDataConsentAt` timestamp column cannot be set or cleared by clients.
    healthDataConsent: z.boolean().optional(),
  });
