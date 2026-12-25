/**
 * AI-sharing permission (owner ruling 2026-11-10, privacy audit H3): the app
 * names the companies its AI features send data to and asks before the first
 * request. Without the permission the server makes no AI call for the user.
 *
 * Apple App Review 5.1.2(i) and the Google Play User Data policy both ask for
 * a disclosure that names the third-party AI and an explicit permission.
 */

/**
 * The version of the disclosure a permission is recorded against. Bump it
 * when the recipient list or what is sent changes: the app then asks everyone
 * who said yes once more (`useAiSharingReask`). A date, or a date and ".2" for
 * a second change that day, so that versions sort as text.
 *
 * An older yes still covers what it named, so AI features keep working.
 * Whatever is newly sent must itself wait for a yes to a version naming it.
 */
// 2026-11-10.2: adds the Coach Pro weekly report (a week of food totals and
// recipe titles); "what you ate today" became "what you've eaten recently".
// 2026-11-16: adds the pantry items and grocery lists Coach can look at.
// 2026-12-06: adds the names and allergies of family profiles Coach looks up.
// 2026-12-06.2: adds OpenAI, which runs Coach voice calls and hears the call's
// audio.
// 2026-12-24: adds earlier Coach messages and meals, for looking back, and the
// notes about past days.
export const AI_SHARING_VERSION = "2026-12-24";

/**
 * The newest list an app can have shown that doesn't say which one it showed.
 * The list is part of the app, so the server can't assume its own.
 */
export const UNVERSIONED_AI_SHARING_VERSION = "2026-12-06.2";

/**
 * Who receives an AI request. This mirrors the routing in
 * `server/lib/ai-client.ts` and `PINNED_HOSTS` in `server/lib/ai-models.ts`
 * (OpenAI models run on Microsoft Azure, Gemini models on Google Vertex AI,
 * both reached through OpenRouter; Google is also the direct backup route) and
 * the image generator in `server/lib/runware.ts`.
 * `server/lib/__tests__/ai-sharing-recipients.test.ts` fails when a host is
 * pinned that this list does not name.
 */
export const AI_RECIPIENTS = [
  {
    name: "OpenRouter",
    host: "openrouter",
    role: "Passes each request on to the company that runs the AI model.",
  },
  {
    name: "Microsoft Azure",
    host: "azure",
    role: "Runs the OpenAI models we use.",
  },
  {
    name: "Google",
    host: "google-vertex",
    role: "Runs the Gemini models we use.",
  },
  {
    name: "OpenAI",
    host: "openai",
    role: "Runs Coach voice calls: hears what you say and answers out loud.",
  },
  {
    name: "Runware",
    host: "runware",
    role: "Creates recipe and cookbook pictures from titles and ingredients.",
  },
] as const;

/** The recipients as one phrase, for prompts that have no room for a list. */
export const AI_RECIPIENT_NAMES =
  "OpenRouter, Microsoft Azure (which runs OpenAI's models), Google, OpenAI (Coach voice calls) and Runware";

/** What an AI feature sends, in the words shown to the user. */
export const AI_SHARED_DATA = [
  "Photos you scan (meals, labels, menus, receipts)",
  "Messages you send to Coach and the recipe chat, and foods you type or dictate",
  "The profile details a feature needs, such as your first name, goals, allergies, diet, weight, activity level, what you've eaten recently and the notes Coach has saved about you",
  "Your earlier Coach messages and meals, when Coach looks back at them, and short notes about the days you've chatted",
  "Your pantry items and grocery lists, when Coach looks at them",
  "The names and allergies of your family profiles, when Coach looks them up to suggest food",
  "For Coach voice calls: your voice as audio, with what you say and what Coach knows about you, sent to OpenAI",
  "For the Coach Pro weekly report: your week's daily food totals and the titles of recipes you added that week",
  "Recipe titles and ingredients, to create recipe pictures",
] as const;

export const AI_SHARING_OFF_PROMPT = {
  title: "Turn off AI features",
  message:
    "OCRecipes stops sending your data to the AI companies it names. Photo scanning, typed and spoken food logging, Coach, recipe ideas, AI meal plans and AI pictures stop working until you turn this back on. Barcode scanning and your saved recipes keep working.",
  confirmLabel: "Turn off",
  destructive: true,
} as const;

/** One entry in the append-only permission history on the user row. */
export interface AiSharingEvent {
  event: "granted" | "declined" | "withdrawn";
  /** ISO time, stamped by the server. */
  at: string;
  /** The disclosure version in force; set on "granted". */
  version?: string;
}

/** The first list that names earlier Coach messages and meals. Never changes. */
const LOOKING_BACK_SINCE = "2026-12-24";

/**
 * True when the permission covers the Coach looking back at earlier messages
 * and meals: a yes to a list that named them.
 */
export function allowsLookingBack(status: AiSharingStatus): boolean {
  return status.allowed && (status.version ?? "") >= LOOKING_BACK_SINCE;
}

/** What `GET /api/user/ai-sharing` returns. */
export interface AiSharingStatus {
  /** True while the permission is on record. */
  allowed: boolean;
  /** True once the user has answered the question at least once. */
  answered: boolean;
  /** The list the permission was given to; null without one. */
  version: string | null;
}

/**
 * True when the permission was given to an older list than this app shows. A
 * status kept on the phone from before `version` existed has none.
 */
export function isAiSharingOutdated(status: AiSharingStatus): boolean {
  return status.allowed && (status.version ?? "") < AI_SHARING_VERSION;
}
