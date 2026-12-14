/**
 * The Coach's opening brief: the first message of a new chat, assembled from
 * the day's data with fixed wording (no model call). Shared so the server can
 * render it for `GET /api/coach/brief` AND re-render the exact same text when
 * it saves the brief into the conversation on the first send — the client
 * never sends assistant text (spec: 2026-11-08-coach-opening-brief-design).
 */
import { remainingCaloriesStat } from "./coach-stats";

export type BriefForm = "full" | "short";

export type ShowableReminder =
  /** Only a confirmed commitment with a label reaches the brief (spec 2026-11-08). */
  | { type: "commitment"; notebookEntryId: number; label: string }
  | { type: "meal-log" }
  | { type: "daily-checkin" };

export interface BriefInput {
  /** 0–23 in the user's own timezone. */
  localHour: number;
  name: string | null;
  consumedCalories: number;
  calorieGoal: number | null;
  consumedProtein: number;
  proteinGoal: number | null;
  tonightPlan: string | null;
  expiringPantry: string[];
  suggestions: string[];
  reminder: ShowableReminder | null;
}

export interface BriefStat {
  value: string;
  label: string;
}

export type BriefAction =
  | { label: string; kind: "send"; message: string }
  | { label: string; kind: "quick-log" }
  /** Acknowledges just this reminder type; sends nothing. */
  | { label: string; kind: "dismiss"; reminderType: "meal-log" }
  /** Archives the commitment, then sends `message`. */
  | { label: string; kind: "drop"; notebookEntryId: number; message: string };

export interface BriefReminder {
  type: ShowableReminder["type"];
  lead: string;
  actions: BriefAction[];
}

export interface RenderedBrief {
  greeting: string;
  recap: string;
  stats: BriefStat[];
  pointer: string | null;
  reminder: BriefReminder | null;
  suggestions: string[];
  /**
   * The plain brief as it is saved to the conversation — no button labels,
   * and no greeting: the greeting only opens an empty chat and goes once it
   * starts (owner 2026-12-14).
   */
  text: string;
}

/** `chat_messages.metadata` of a saved opening brief. */
export const OPENING_BRIEF_METADATA = { kind: "opening_brief" } as const;

/** True for the saved opening brief row (metadata is untyped jsonb). */
export function isOpeningBriefMessage(message: { metadata: unknown }): boolean {
  const meta = message.metadata;
  return (
    typeof meta === "object" &&
    meta !== null &&
    (meta as { kind?: unknown }).kind === OPENING_BRIEF_METADATA.kind
  );
}

/** At most this many tiles: `statsFor` makes three at most. */
const MAX_SAVED_STATS = 3;

/**
 * The saved brief's metadata. It keeps the stat tiles the brief was shown
 * with, so the saved row draws them too once the first message is sent; the
 * server renders them from the user's own data, never from the client.
 */
export function openingBriefMetadata(
  stats: readonly BriefStat[],
): Record<string, unknown> {
  if (stats.length === 0) return { ...OPENING_BRIEF_METADATA };
  return {
    ...OPENING_BRIEF_METADATA,
    stats: stats.map(({ value, label }) => ({ value, label })),
  };
}

function isBriefStat(x: unknown): x is BriefStat {
  return (
    typeof x === "object" &&
    x !== null &&
    typeof (x as { value?: unknown }).value === "string" &&
    typeof (x as { label?: unknown }).label === "string"
  );
}

/**
 * The stat tiles of a saved opening brief row, checked on read (metadata is
 * untyped jsonb). Empty for any other row, and for a brief saved before the
 * tiles were kept.
 */
export function savedBriefStats(message: {
  role: string;
  metadata: unknown;
}): BriefStat[] {
  if (message.role !== "assistant" || !isOpeningBriefMessage(message)) {
    return [];
  }
  const raw = (message.metadata as { stats?: unknown }).stats;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isBriefStat)
    .slice(0, MAX_SAVED_STATS)
    .map(({ value, label }) => ({ value, label }));
}

const MAX_CHIPS = 3;
const MAX_TILE_CHARS = 18;

export function greetingFor(localHour: number, name: string | null): string {
  const part =
    localHour < 12 ? "morning" : localHour < 17 ? "afternoon" : "evening";
  return name ? `Good ${part}, ${name}.` : `Good ${part}.`;
}

const whole = (n: number) => (Math.round(n) + 0).toLocaleString();

function proteinLeft(input: BriefInput): number {
  if (input.proteinGoal == null) return 0;
  return Math.max(0, Math.round(input.proteinGoal - input.consumedProtein));
}

function recapFor(input: BriefInput): string {
  if (Math.round(input.consumedCalories) <= 0)
    return "Nothing logged yet today.";
  if (input.calorieGoal == null) {
    return `You've logged ${whole(input.consumedCalories)} calories so far.`;
  }
  const calories = `You're at ${whole(input.consumedCalories)} of ${whole(input.calorieGoal)} calories.`;
  const goal = input.proteinGoal;
  if (goal == null || proteinLeft(input) <= 0) return calories;
  return `${calories} Protein is behind at ${whole(input.consumedProtein)} of ${whole(goal)} g.`;
}

function shorten(text: string): string {
  return text.length <= MAX_TILE_CHARS
    ? text
    : `${text.slice(0, MAX_TILE_CHARS - 1)}…`;
}

function statsFor(input: BriefInput): BriefStat[] {
  if (input.calorieGoal == null) return [];
  const stats: BriefStat[] = [
    remainingCaloriesStat(input.calorieGoal, input.consumedCalories),
  ];
  const left = proteinLeft(input);
  if (left > 0) stats.push({ value: `${left} g`, label: "Protein to go" });
  if (input.tonightPlan) {
    stats.push({ value: shorten(input.tonightPlan), label: "Tonight" });
  }
  return stats;
}

function pointerFor(input: BriefInput): string | null {
  const [expiring] = input.expiringPantry;
  if (expiring) {
    return input.tonightPlan
      ? `Your ${expiring} expires soon. It could go in tonight's ${input.tonightPlan}.`
      : `Your ${expiring} expires soon.`;
  }
  if (input.tonightPlan) return `Tonight's plan is ${input.tonightPlan}.`;
  const left = proteinLeft(input);
  if (left > 0) return `${left} g protein left today.`;
  return null;
}

function mealFor(localHour: number): string {
  if (localHour < 11) return "breakfast";
  if (localHour < 16) return "lunch";
  if (localHour < 21) return "dinner";
  return "snack";
}

function reminderFor(
  reminder: ShowableReminder,
  localHour: number,
): BriefReminder {
  switch (reminder.type) {
    case "commitment":
      return {
        type: "commitment",
        // Curiosity, not accountability (recall-phrasing research 2026-11-08).
        lead: `You were going to try ${reminder.label}. How's that going?`,
        actions: [
          { label: "Going well", kind: "send", message: "It's going well" },
          { label: "Sort of", kind: "send", message: "Sort of" },
          { label: "Not yet", kind: "send", message: "Not yet" },
          {
            label: "Drop it",
            kind: "drop",
            notebookEntryId: reminder.notebookEntryId,
            message: "I want to drop it",
          },
        ],
      };
    case "meal-log":
      return {
        type: "meal-log",
        lead: `Want to log ${mealFor(localHour)}?`,
        actions: [
          { label: `Log ${mealFor(localHour)}`, kind: "quick-log" },
          { label: "Not today", kind: "dismiss", reminderType: "meal-log" },
        ],
      };
    case "daily-checkin":
      return {
        type: "daily-checkin",
        lead: "Time for your check-in.",
        actions: [
          {
            label: "How was my day?",
            kind: "send",
            message: "How was my day?",
          },
        ],
      };
  }
}

export function renderOpeningBrief(
  input: BriefInput,
  form: BriefForm,
): RenderedBrief {
  const greeting = greetingFor(input.localHour, input.name);
  const recap = recapFor(input);
  if (input.reminder) {
    const reminder = reminderFor(input.reminder, input.localHour);
    return {
      greeting,
      recap,
      stats: [],
      pointer: null,
      reminder,
      suggestions: input.suggestions.slice(0, MAX_CHIPS),
      text: [reminder.lead, recap].join("\n\n"),
    };
  }
  if (form === "short") {
    return {
      greeting,
      recap,
      stats: [],
      pointer: null,
      reminder: null,
      // Starter prompts stay in the short form too (owner ruling 2026-12-14,
      // overriding the 2026-11-08 spec): an empty chat should never leave the
      // person facing a blank composer with nothing to tap.
      suggestions: input.suggestions.slice(0, MAX_CHIPS),
      text: recap,
    };
  }
  const pointer = pointerFor(input);
  return {
    greeting,
    recap,
    stats: statsFor(input),
    pointer,
    reminder: null,
    suggestions: input.suggestions.slice(0, MAX_CHIPS),
    text: [recap, pointer].filter(Boolean).join("\n\n"),
  };
}
