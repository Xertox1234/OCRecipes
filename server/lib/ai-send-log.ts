/**
 * The recorder of the "What was sent to AI" log (spec
 * docs/superpowers/specs/2026-12-25-ai-send-log-design.md). Every place a
 * request leaves for an AI company calls `logAiSend` just before it does, but
 * for the realtime voice test (`services/realtime-voice-test.ts`): it is always
 * off in production and sends nothing of the user's itself.
 *
 * It stores kinds of data, never the data. The lists below name everything a
 * feature can send, whether or not this user has it: naming too much is the
 * safe way to be wrong. The Coach's replies name exactly what they hold, and
 * what the Coach looked up, with the request (`AiSendDetail`).
 *
 * A chat turn is one entry, whatever features it used: the route marks the
 * request (`setAiTurn`). Pictures stay entries of their own.
 *
 * Like the AI-sharing gate, it finds the user in the request context, and the
 * server installs the writer at boot because `lib/` cannot reach storage.
 * Without a writer (scripts, evals) nothing is recorded.
 */
import { AI_RECIPIENTS } from "@shared/lib/ai-sharing";
import type {
  AiLookedUpKind,
  AiSendOccasion,
  AiSentKind,
} from "@shared/lib/ai-sends";
import type { AiFeature } from "./ai-models";
import { reportError } from "./error-reporter";
import { getRequestContext } from "./request-context";

/** An AI feature, or an exit that does not go through `aiChat`. */
export type AiSendSource =
  | AiFeature
  | "picture"
  | "picture-cutout"
  | "transcription"
  | "voice-call";

export type AiSendHost = (typeof AI_RECIPIENTS)[number]["host"];

/** What one request holds, from a caller that knows it exactly. */
export interface AiSendDetail {
  sent: AiSentKind[];
  lookedUp?: AiLookedUpKind[];
}

interface SourceEntry {
  occasion: AiSendOccasion;
  sent: readonly AiSentKind[];
  /**
   * Set when it may run for nobody: a script, or a recipe everyone sees.
   * Anywhere else a missing user is a fault, because someone's data left and
   * their log doesn't say so.
   */
  withoutUser?: true;
}

/** What `buildDietaryContext` puts in a prompt. */
const DIETARY = ["allergies", "diet", "cooking_habits"] as const;

/**
 * Everything `buildUserContextLines` can put in the Coach's prompt. A reply
 * passes its exact list instead (`coachSentKinds`); a voice call uses this.
 */
const COACH: SourceEntry = {
  occasion: "coach",
  sent: [
    "message",
    "earlier_messages",
    "goals",
    "body",
    "health_conditions",
    ...DIETARY,
    "food_today",
    "recent_food",
    "coach_notes",
    "mood",
    "screen",
  ],
};
const PHOTO: SourceEntry = { occasion: "photo_scan", sent: ["photo"] };
const FINDER: SourceEntry = {
  occasion: "coach",
  sent: ["message", "earlier_messages"],
};
const SCRIPT: SourceEntry = {
  occasion: "ideas",
  sent: ["recipe"],
  withoutUser: true,
};
const PICTURE: SourceEntry = {
  occasion: "picture",
  sent: ["recipe"],
  withoutUser: true,
};

export const AI_SEND_SOURCES: Readonly<Record<AiSendSource, SourceEntry>> = {
  "coach-chat": COACH,
  "coach-pro-chat": COACH,
  "coach-notebook-extract": {
    occasion: "coach",
    sent: ["message", "earlier_messages", "coach_notes"],
  },
  "coach-weekly-report": {
    occasion: "weekly_report",
    sent: ["food_totals", "recent_food", "goals", "recipe_titles"],
  },
  "coach-day-note": { occasion: "day_note", sent: ["earlier_messages"] },

  "recipe-chat": {
    occasion: "recipe_chat",
    sent: [
      "message",
      "earlier_messages",
      "recipe",
      "photo_result",
      "screen",
      ...DIETARY,
    ],
  },
  "recipe-chat-image": { occasion: "recipe_chat", sent: ["photo"] },

  "photo-recipe": PHOTO,
  "photo-recipe-text": { occasion: "photo_scan", sent: ["recipe_text"] },
  "photo-label": PHOTO,
  "photo-analyze": PHOTO,
  "photo-refine": {
    occasion: "photo_scan",
    sent: ["photo_result", "food_text"],
  },
  "photo-classify": PHOTO,
  "receipt-scan": PHOTO,
  "menu-scan": {
    occasion: "photo_scan",
    sent: ["photo", "goals", "diet", "allergies"],
  },
  "front-label-scan": PHOTO,
  "cooking-ingredient-photo": PHOTO,

  "recipe-generate": {
    occasion: "ideas",
    sent: ["request", "photo_result", ...DIETARY],
  },
  "meal-suggestions": {
    occasion: "ideas",
    sent: ["goals", "food_today", "planned_meals", "recipe_titles", ...DIETARY],
  },
  "pantry-meal-plan": {
    occasion: "ideas",
    sent: ["pantry", "goals", ...DIETARY],
  },
  "ingredient-substitution": {
    occasion: "ideas",
    sent: ["recipe", "photo_result", "goals", ...DIETARY],
  },
  "suggestion-generate": { occasion: "ideas", sent: ["food_item", ...DIETARY] },
  "suggestion-instructions": {
    occasion: "ideas",
    sent: ["food_item", ...DIETARY],
  },
  "inspired-suggestions": {
    occasion: "ideas",
    sent: ["request", "recipe_titles", "goals", ...DIETARY],
  },
  "canonical-editorial": {
    occasion: "ideas",
    sent: ["recipe"],
    withoutUser: true,
  },

  "food-nlp-parse": { occasion: "food_text", sent: ["food_text"] },
  transcription: { occasion: "food_text", sent: ["audio"] },

  "finder-classify-turn": { occasion: "coach", sent: ["message", "recipe"] },
  "finder-ask-clarifying": FINDER,
  "finder-extract-query": {
    occasion: "coach",
    sent: ["message", "earlier_messages", "diet"],
  },
  "finder-extract-offer": FINDER,
  "finder-dish-follow-ups": FINDER,

  picture: PICTURE,
  "picture-cutout": PICTURE,
  "image-art-direction": PICTURE,
  "cookbook-cover-subject": {
    occasion: "picture",
    sent: ["cookbook", "request"],
  },

  "voice-call": { occasion: "voice_call", sent: ["audio", ...COACH.sent] },

  "script-seed-macros": SCRIPT,
  "script-backfill-macros": SCRIPT,
  "script-backfill-spice": SCRIPT,
};

interface AiSendEntry {
  userId: string;
  requestId: string;
  occasion: AiSendOccasion;
  sent: AiSentKind[];
  lookedUp: AiLookedUpKind[];
  companies: string[];
  messageId: number | null;
}
type AiSendWriter = (entry: AiSendEntry) => Promise<void>;

let writer: AiSendWriter | undefined;

export function installAiSendWriter(fn: AiSendWriter): void {
  writer = fn;
}

export function resetAiSendLogForTests(): void {
  writer = undefined;
}

const nameOf = new Map<string, string>(
  AI_RECIPIENTS.map((r) => [r.host, r.name]),
);

/**
 * Logs that `source` is about to send to `hosts`. The AI request never waits
 * for it and never fails with it: a fault is reported to us instead.
 */
export function logAiSend(
  source: AiSendSource,
  hosts: AiSendHost[],
  detail?: AiSendDetail,
): void {
  if (!writer) return;
  const { occasion, sent, withoutUser } = AI_SEND_SOURCES[source];
  const ctx = getRequestContext();
  if (!ctx?.userId) {
    if (!withoutUser) {
      fault(new Error(`${source} sent data to AI with no user to log it for`));
    }
    return;
  }
  const turn = occasion === "picture" ? undefined : ctx.aiTurn;
  try {
    writer({
      userId: ctx.userId,
      requestId: ctx.aiEventId,
      occasion: turn?.occasion ?? occasion,
      sent: [...(detail?.sent ?? sent)],
      lookedUp: [...(detail?.lookedUp ?? [])],
      companies: hosts.map((host) => nameOf.get(host) ?? host),
      messageId: turn?.messageId ?? null,
    }).catch(fault);
  } catch (error) {
    fault(error);
  }
}

function fault(error: unknown): void {
  reportError(error, "ai-send-log");
}
