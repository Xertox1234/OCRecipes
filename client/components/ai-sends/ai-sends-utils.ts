/**
 * The log "What was sent to AI" in words. Spec:
 * docs/superpowers/specs/2026-12-25-ai-send-log-design.md
 */
import type { ComponentProps } from "react";
import type { Feather } from "@expo/vector-icons";

import { fullDay } from "@/components/coach/calendar-utils";
import { dayKey, dayLabel } from "@/components/coach/timeline-utils";
import { AI_RECIPIENTS } from "@shared/lib/ai-sharing";
import type {
  AiLookedUpKind,
  AiSendOccasion,
  AiSentKind,
} from "@shared/lib/ai-sends";
import type { AiSendEntry } from "@shared/schemas/ai-sends";

interface OccasionWords {
  title: string;
  icon: ComponentProps<typeof Feather>["name"];
  /** The user didn't start it. */
  byApp?: boolean;
}

/** One title has to be true of everything the server logs under its name. */
export const OCCASION_WORDS: Record<AiSendOccasion | "other", OccasionWords> = {
  coach: { title: "You asked the Coach", icon: "message-square" },
  recipe_chat: { title: "You used the recipe chat", icon: "message-circle" },
  photo_scan: { title: "You scanned a photo", icon: "camera" },
  food_text: { title: "You typed or said a food", icon: "edit-3" },
  ideas: { title: "Recipe or meal ideas", icon: "book-open" },
  voice_call: { title: "You called the Coach", icon: "phone" },
  picture: {
    title: "A recipe or cookbook picture",
    icon: "image",
    byApp: true,
  },
  weekly_report: {
    title: "Your weekly report",
    icon: "bar-chart-2",
    byApp: true,
  },
  day_note: { title: "The Coach's day note", icon: "moon", byApp: true },
  other: { title: "Something newer than this app", icon: "help-circle" },
};

/**
 * Covers are logged as pictures too, but only ever made on the user's tap.
 * Only a cover's request holds a cookbook's name.
 */
const COVER: OccasionWords = {
  title: "You asked for a cookbook cover",
  icon: "image",
};

export const occasionWords = ({
  occasion,
  sent,
}: Pick<AiSendEntry, "occasion" | "sent">): OccasionWords =>
  occasion === "picture" && sent.includes("cookbook")
    ? COVER
    : OCCASION_WORDS[occasion];

export const isByApp = (entry: AiSendEntry): boolean =>
  occasionWords(entry).byApp ?? false;

export const BY_APP = "Sent by the app";

/** `short` is for the list, `line` for the entry itself. */
interface KindWords {
  short: string;
  line: string;
}

const OTHER: KindWords = {
  short: "something else",
  line: "Something this version of the app can't name. Update the app to see it.",
};

const SENT_WORDS: Record<AiSentKind | "other", KindWords> = {
  message: { short: "message", line: "Your message" },
  earlier_messages: {
    short: "earlier messages",
    line: "The chat before it, with what its cards showed",
  },
  request: { short: "your request", line: "What you asked for" },
  food_text: { short: "your words", line: "The foods you typed or said" },
  photo: { short: "photo", line: "Your photo" },
  photo_result: {
    short: "photo result",
    line: "What the AI read from an earlier photo",
  },
  audio: { short: "your voice", line: "Your voice, as audio" },
  recipe_text: {
    short: "recipe text",
    line: "The text of the recipe you were adding",
  },
  recipe: {
    short: "recipe",
    line: "A recipe's title, ingredients or steps",
  },
  recipe_titles: { short: "recipe titles", line: "Recipe titles" },
  cookbook: {
    short: "cookbook name",
    line: "A cookbook's name and description",
  },
  food_item: { short: "food name", line: "A food's name and brand" },
  goals: { short: "goals", line: "Your goals" },
  body: {
    short: "body details",
    line: "Your weight, goal weight or activity level",
  },
  health_conditions: {
    short: "health conditions",
    line: "Your health conditions",
  },
  allergies: { short: "allergies", line: "Your allergies" },
  diet: { short: "diet", line: "Your diet and the foods you don't like" },
  cooking_habits: {
    short: "cooking habits",
    line: "How you cook: skill, time, favourite cuisines or how many you cook for",
  },
  food_today: { short: "food today", line: "What you'd eaten that day" },
  recent_food: {
    short: "recent food",
    line: "What you usually eat, and when",
  },
  food_totals: {
    short: "a week's food totals",
    line: "Each day's food totals for one week",
  },
  planned_meals: { short: "planned meals", line: "Your planned meals" },
  pantry: { short: "pantry", line: "Your pantry" },
  coach_notes: { short: "Coach's notes", line: "The Coach's notes about you" },
  mood: {
    short: "mood",
    line: "The Coach's guess at your mood, from your chats",
  },
  screen: {
    short: "open screen",
    line: "What was on the screen when you opened the Coach",
  },
  other: OTHER,
};

const LOOKED_UP_WORDS: Record<AiLookedUpKind | "other", KindWords> = {
  earlier_messages: {
    short: "earlier messages",
    line: "Your earlier messages",
  },
  food_log: { short: "food log", line: "Your food log" },
  scans: { short: "scans", line: "Foods you've scanned" },
  my_recipes: { short: "your recipes", line: "Your recipes" },
  shared_recipes: {
    short: "shared recipes",
    line: "Recipes other people shared",
  },
  meal_plan: { short: "meal plan", line: "Your meal plan" },
  groceries: { short: "grocery lists", line: "Your grocery lists" },
  pantry: { short: "pantry", line: "Your pantry" },
  goals: { short: "goals", line: "Your goals" },
  weekly_reports: { short: "weekly reports", line: "Your weekly reports" },
  reminders: { short: "reminders", line: "Which Coach reminders are on" },
  family: { short: "family", line: "Your family's names and allergies" },
  allergies: { short: "allergies", line: "Your allergies" },
  diet: { short: "diet", line: "Your diet and the foods you don't like" },
  food_facts: { short: "food facts", line: "Nutrition facts of a food" },
  other: OTHER,
};

export const sentLines = (kinds: AiSendEntry["sent"]) =>
  kinds.map((kind) => SENT_WORDS[kind].line);
export const lookedUpLines = (kinds: AiSendEntry["lookedUp"]) =>
  kinds.map((kind) => LOOKED_UP_WORDS[kind].line);

const KINDS_SHOWN = 4;

/** What was in it, in one short line. */
export function entrySummary({ sent, lookedUp }: AiSendEntry): string {
  const words = [
    ...new Set([
      ...sent.map((kind) => SENT_WORDS[kind].short),
      ...lookedUp.map((kind) => LOOKED_UP_WORDS[kind].short),
    ]),
  ];
  const more = words.length - KINDS_SHOWN;
  const line =
    words.slice(0, KINDS_SHOWN).join(", ") +
    (more > 0 ? ` + ${more} more` : "");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** In the order the AI permission screen has them, unknown ones last. */
export function companiesOf({ companies }: AiSendEntry): string[] {
  const known = AI_RECIPIENTS.map((one) => one.name).filter((name) =>
    companies.includes(name),
  );
  return [...new Set([...known, ...companies])];
}

/** What the company did, or null for one this app doesn't know. */
export const companyRole = (name: string): string | null =>
  AI_RECIPIENTS.find((one) => one.name === name)?.role ?? null;

export const entryTime = (instant: string, tz: string): string =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(instant));

/** Today, Yesterday, else the day's full name. */
export function dayName(day: string, now: Date, tz: string): string {
  const near = dayLabel(day, now, tz);
  return near === "Today" || near === "Yesterday"
    ? near
    : fullDay(day, dayKey(now, tz));
}

/** `useLocalToday`'s day as a moment in it, so "Today" moves at midnight. */
export const noonOf = (today: string): Date => new Date(`${today}T12:00:00`);

export const entryWhen = (instant: string, now: Date, tz: string): string =>
  `${dayName(dayKey(instant, tz), now, tz)}, ${entryTime(instant, tz)}`;

/** A row as one stop for screen readers. */
export function entryLabel(entry: AiSendEntry, tz: string): string {
  const { title, byApp } = occasionWords(entry);
  return [
    title,
    byApp ? BY_APP : null,
    entryTime(entry.createdAt, tz),
    entrySummary(entry),
  ]
    .filter(Boolean)
    .join(". ");
}

export type SendRow =
  | { type: "day"; key: string; label: string }
  | {
      type: "entry";
      key: string;
      entry: AiSendEntry;
      /** The first and last of its day, which share one card. */
      first: boolean;
      last: boolean;
    };

/** The entries under the phone's days, newest first as they come. */
export function sendRows(
  entries: readonly AiSendEntry[],
  now: Date,
  tz: string,
): SendRow[] {
  const days = entries.map((entry) => dayKey(entry.createdAt, tz));
  return entries.flatMap((entry, i): SendRow[] => {
    const first = days[i] !== days[i - 1];
    const row: SendRow = {
      type: "entry",
      key: `e${entry.id}`,
      entry,
      first,
      last: days[i] !== days[i + 1],
    };
    if (!first) return [row];
    return [
      { type: "day", key: days[i], label: dayName(days[i], now, tz) },
      row,
    ];
  });
}
