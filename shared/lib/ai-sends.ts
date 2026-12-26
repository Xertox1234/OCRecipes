/**
 * The log of what was sent to AI companies. Spec:
 * docs/superpowers/specs/2026-12-25-ai-send-log-design.md
 */

/** What happened: one entry each, however many AI requests it took. */
export const AI_SEND_OCCASIONS = [
  "coach",
  "recipe_chat",
  "photo_scan",
  "food_text",
  "ideas",
  "voice_call",
  "picture",
  "weekly_report",
  "day_note",
] as const;
export type AiSendOccasion = (typeof AI_SEND_OCCASIONS)[number];

/**
 * What an entry says was sent: kinds of data, never the data. The app turns
 * each name into words, so a name in use is never renamed or reused.
 */
export const AI_SENT_KINDS = [
  "message",
  /**
   * The chat before it, with what its cards showed. The recipe finder's short
   * helper requests put what was read from a photo here too.
   */
  "earlier_messages",
  /** What the user asked for, typed or picked, outside a chat. */
  "request",
  /** Foods the user typed or dictated. */
  "food_text",
  "photo",
  /** What the AI read from an earlier photo. */
  "photo_result",
  "audio",
  /** The text of a recipe the user is importing. */
  "recipe_text",
  /** A recipe's title, ingredients or steps. */
  "recipe",
  "recipe_titles",
  /** A cookbook's name and description. */
  "cookbook",
  /** The name and brand of a food the user looked at. */
  "food_item",
  "goals",
  /** Weight, goal weight and activity level. */
  "body",
  "health_conditions",
  "allergies",
  /** Diet type and dislikes. */
  "diet",
  /** Skill, time, favourite cuisines and how many they cook for. */
  "cooking_habits",
  "food_today",
  /** Meal patterns and the foods they log most. */
  "recent_food",
  /** The daily totals of one week. */
  "food_totals",
  "planned_meals",
  "pantry",
  "coach_notes",
  "mood",
  /** What was on the screen when the Coach was opened. */
  "screen",
] as const;
export type AiSentKind = (typeof AI_SENT_KINDS)[number];

/**
 * What an entry says the Coach looked up with its tools, whose results the AI
 * receives. Kinds of data again, and never renamed or reused.
 */
export const AI_LOOKED_UP_KINDS = [
  "earlier_messages",
  /** What the user logged, by day. */
  "food_log",
  "scans",
  "my_recipes",
  /** Recipes other people shared. */
  "shared_recipes",
  "meal_plan",
  "groceries",
  "pantry",
  "goals",
  "weekly_reports",
  /** Which Coach reminders are on. */
  "reminders",
  /** Family members' names and allergies. */
  "family",
  "allergies",
  "diet",
  /** Nutrition facts of a food, not about the user. */
  "food_facts",
] as const;
export type AiLookedUpKind = (typeof AI_LOOKED_UP_KINDS)[number];
