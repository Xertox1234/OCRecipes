/**
 * Legal document URLs surfaced from in-app Settings.
 *
 * Required by CCPA, PIPEDA, Apple App Store (5.1.1), and Google Play data-safety
 * policies. Keep all legal URLs in this single file so they can be rotated
 * without touching screen code.
 *
 * Each URL falls back to the canonical hosted page on ocrecipes.com when the
 * corresponding `EXPO_PUBLIC_*` env var is not set.
 */

// `||` (not `??`) so an empty-string env value falls back to the canonical
// hosted page instead of producing a broken empty URL.
export const PRIVACY_POLICY_URL: string =
  process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL?.trim() ||
  "https://ocrecipes.com/privacy";

export const TERMS_URL: string =
  process.env.EXPO_PUBLIC_TERMS_URL?.trim() || "https://ocrecipes.com/terms";

/** US state health-data laws ask for this page to be linked on its own (privacy audit 2026-11-10, G2). */
export const HEALTH_PRIVACY_POLICY_URL: string =
  process.env.EXPO_PUBLIC_HEALTH_PRIVACY_POLICY_URL?.trim() ||
  "https://ocrecipes.com/health-privacy";

/** Credits and licences for product data (Open Food Facts asks for both). */
export const DATA_SOURCES_URL = `${TERMS_URL}#data-sources`;
