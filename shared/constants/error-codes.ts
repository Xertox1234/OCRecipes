/**
 * Standardized error codes used across all API error responses.
 *
 * Every `sendError()` call in a route file should include one of these codes
 * (or a domain-specific code for niche errors like CATALOG_QUOTA_EXCEEDED).
 */
export const ErrorCode = {
  NOT_FOUND: "NOT_FOUND",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  RATE_LIMITED: "RATE_LIMITED",
  PREMIUM_REQUIRED: "PREMIUM_REQUIRED",
  LIMIT_REACHED: "LIMIT_REACHED",
  /** The user has as many grocery lists as they can. */
  GROCERY_LISTS_FULL: "GROCERY_LISTS_FULL",
  UNAUTHORIZED: "UNAUTHORIZED",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  /** Uniform reset-password failure: wrong, expired, used-up, or no code — never says which. */
  INVALID_RESET_CODE: "INVALID_RESET_CODE",
  /** New password under PASSWORD_MIN (8 characters). */
  PASSWORD_TOO_SHORT: "PASSWORD_TOO_SHORT",
  /** The new password appears in a known breach (HIBP range check). */
  PASSWORD_BREACHED: "PASSWORD_BREACHED",
  CONFLICT: "CONFLICT",
  /** A duplicate of a write still in flight (a double tap) — the first request owns the result; clients stay quiet. */
  REQUEST_IN_FLIGHT: "REQUEST_IN_FLIGHT",
  /** A health field was sent by a user who has not agreed to the health-data consent. */
  HEALTH_CONSENT_REQUIRED: "HEALTH_CONSENT_REQUIRED",
  /** An AI feature was used by a user who has not allowed AI sharing. */
  AI_SHARING_REQUIRED: "AI_SHARING_REQUIRED",
  /** Coach write card replaced/expired by a newer card — it can't be saved. */
  CARD_LOCKED: "CARD_LOCKED",
  /** Coach write card Undo after the server's undo window. */
  UNDO_EXPIRED: "UNDO_EXPIRED",
  /** Coach write card Undo for a card that isn't saved. */
  CARD_NOT_SAVED: "CARD_NOT_SAVED",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  API_KEY_INVALID: "API_KEY_INVALID",
  API_KEY_REVOKED: "API_KEY_REVOKED",
  TIER_LIMIT_EXCEEDED: "TIER_LIMIT_EXCEEDED",
  DAILY_LIMIT_REACHED: "DAILY_LIMIT_REACHED",
  CATALOG_QUOTA_EXCEEDED: "CATALOG_QUOTA_EXCEEDED",
  SESSION_NOT_FOUND: "SESSION_NOT_FOUND",
  INGREDIENT_NOT_FOUND: "INGREDIENT_NOT_FOUND",
  IMAGE_TOO_LARGE: "IMAGE_TOO_LARGE",
  TOGGLE_FAILED: "TOGGLE_FAILED",
  DATE_RANGE_LIMIT: "DATE_RANGE_LIMIT",
  AI_NOT_CONFIGURED: "AI_NOT_CONFIGURED",
  /**
   * An image provider WAS configured but the attempt failed (provider error,
   * timeout, or a persistence failure after generation). Retryable — distinct
   * from AI_NOT_CONFIGURED, which means the capability is absent entirely.
   */
  IMAGE_GENERATION_FAILED: "IMAGE_GENERATION_FAILED",
  ALREADY_CONFIRMED: "ALREADY_CONFIRMED",
  /** A non-self meal audience was requested while the user's family planning switch is off. */
  FAMILY_PLANNING_OFF: "FAMILY_PLANNING_OFF",
  NUTRITION_LOOKUP_FAILED: "NUTRITION_LOOKUP_FAILED",
  /** A nutrition label scan whose calories line could not be read — rescan rather than log 0 kcal. */
  CALORIES_UNREADABLE: "CALORIES_UNREADABLE",
  // Recipe import error codes — mirror the ImportError union in recipe-import.ts
  FETCH_FAILED: "FETCH_FAILED",
  NO_RECIPE_DATA: "NO_RECIPE_DATA",
  TIMEOUT: "TIMEOUT",
  PARSE_ERROR: "PARSE_ERROR",
  RESPONSE_TOO_LARGE: "RESPONSE_TOO_LARGE",
  /** We stopped sharing this recipe after a report; its author can't share it again. */
  RECIPE_TAKEN_DOWN: "RECIPE_TAKEN_DOWN",
  // Subscription / IAP entitlement errors
  MISSING_TRANSACTION_ID: "MISSING_TRANSACTION_ID",
  SUBSCRIPTION_ALREADY_LINKED: "SUBSCRIPTION_ALREADY_LINKED",
  /** The store transaction was refunded/revoked — permanent, never re-grants premium. */
  TRANSACTION_REVOKED: "TRANSACTION_REVOKED",
  // Sign in with Google/Apple
  INVALID_PROVIDER_TOKEN: "INVALID_PROVIDER_TOKEN",
  PROVIDER_EMAIL_REQUIRED: "PROVIDER_EMAIL_REQUIRED",
  PROVIDER_NOT_CONFIGURED: "PROVIDER_NOT_CONFIGURED",
  PROVIDER_EXCHANGE_FAILED: "PROVIDER_EXCHANGE_FAILED",
  INVALID_SIGN_IN_TICKET: "INVALID_SIGN_IN_TICKET",
  IDENTITY_IN_USE: "IDENTITY_IN_USE",
  EMAIL_IN_USE: "EMAIL_IN_USE",
  PROVIDER_ALREADY_CONNECTED: "PROVIDER_ALREADY_CONNECTED",
  LAST_SIGN_IN_METHOD: "LAST_SIGN_IN_METHOD",
  SECOND_FACTOR_REQUIRED: "SECOND_FACTOR_REQUIRED",
  // Two-step verification (TOTP)
  MFA_CHALLENGE_EXPIRED: "MFA_CHALLENGE_EXPIRED",
  INVALID_SECOND_FACTOR: "INVALID_SECOND_FACTOR",
  MFA_UNAVAILABLE: "MFA_UNAVAILABLE",
  MFA_ALREADY_ENABLED: "MFA_ALREADY_ENABLED",
  MFA_NOT_ENABLED: "MFA_NOT_ENABLED",
  MFA_NEEDS_PASSWORD: "MFA_NEEDS_PASSWORD",
  /** Two-step by email: the account's 10 codes for today are used up. */
  MFA_EMAIL_DAILY_LIMIT: "MFA_EMAIL_DAILY_LIMIT",
  // Inspired recipes
  /** The AI could not produce a listing (retryable). */
  AI_UNAVAILABLE: "AI_UNAVAILABLE",
  /** The suggestion card is past its expiry — refresh the listing. */
  SUGGESTION_EXPIRED: "SUGGESTION_EXPIRED",
  /** Another request is already turning this card into a recipe. */
  MAKING_IN_PROGRESS: "MAKING_IN_PROGRESS",
  // Cookbook cover studio
  /** The picked cover is gone (expired, replaced, or not this user's). */
  COVER_CANDIDATE_EXPIRED: "COVER_CANDIDATE_EXPIRED",
  /** The parsed request body holds more values than the server accepts. */
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
} as const;

// eslint-disable-next-line @typescript-eslint/no-redeclare -- intentional: merging value + type
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
