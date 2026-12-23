/** Cook mode in the chat (Coach v2 Phase 4, step 9): the pure parts. */
import { z } from "zod";

import type { CookRecipe } from "@/hooks/useCookRecipe";
import type { ChatCookRecipe, ChatCookSession } from "@/lib/chat-cook-session";
import { timerSecondsLeft, type CookTimer } from "@/lib/chat-cook-timers";
import { formatCountdown, type StepTimer } from "@/lib/cook-mode-utils";

const cookAction = z.object({
  type: z.literal("navigate"),
  screen: z.literal("CookMode"),
  params: z.object({
    recipeId: z.number().int().positive(),
    recipeType: z.enum(["community", "mealPlan"]).default("community"),
    title: z.string().default(""),
    servings: z.number().positive().nullable().default(null),
  }),
});

/** The recipe a card's "Start cooking" asks for; null for any other action. */
export function cookRequest(
  action: Record<string, unknown>,
): ChatCookRecipe | null {
  const parsed = cookAction.safeParse(action);
  return parsed.success ? parsed.data.params : null;
}

export type CookWord = "next" | "back" | "repeat";

const COOK_WORDS: [CookWord, RegExp][] = [
  ["next", /^(go )?next( step| one| 1)?$/],
  ["back", /^((go )?back( (one|1|a) step)?|(go )?previous( step| one| 1)?)$/],
  [
    "repeat",
    /^(repeat( that| this| it)?( step| the step)?|(say )?(that |it )?again)$/,
  ],
];

/**
 * What was said, when all of it is one of cook mode's words. Anything more is
 * for the Coach: "What's next?" is a question.
 */
export function cookWord(said: string): CookWord | null {
  const words = said
    .toLowerCase()
    // Figures stay: "go back 2" is more than "go back".
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/^\s*(ok|okay|hey|can you|could you)\b/, "")
    .replace(/\bplease\b/g, "")
    .trim()
    .replace(/\s+/g, " ")
    // Said twice to be sure.
    .replace(/^(\w+)( \1)+$/, "$1");
  return COOK_WORDS.find(([, phrase]) => phrase.test(words))?.[0] ?? null;
}

/** "6 minutes 42 seconds". */
export function spokenSeconds(total: number): string {
  const parts = [
    [Math.floor(total / 3600), "hour"],
    [Math.floor((total % 3600) / 60), "minute"],
    [total % 60, "second"],
  ] as const;
  const said = parts
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`);
  return said.join(" ") || "0 seconds";
}

export interface TimerView {
  state: "idle" | "running" | "paused";
  time: string;
  hint: string | null;
  spoken: string;
}

/** What a step's timer button shows; `running` is its timer once started. */
export function timerView(
  timer: StepTimer,
  running: CookTimer | undefined,
  now: number,
): TimerView {
  if (!running) {
    return {
      state: "idle",
      time: formatCountdown(timer.seconds),
      hint: "Tap to start the timer",
      spoken: `Start the ${timer.label} timer`,
    };
  }
  const left = timerSecondsLeft(running, now);
  const time = formatCountdown(left);
  const said = `${spokenSeconds(left)} left`;
  return "leftMs" in running
    ? {
        state: "paused",
        time,
        hint: "Paused. Tap to carry on",
        spoken: `Carry on with the timer, ${said}`,
      }
    : { state: "running", time, hint: null, spoken: `Pause timer, ${said}` };
}

/**
 * The fill of a button or chip on the step card. In dark mode `surface` is
 * the card's own colour, so it would not show.
 */
export function cookFill(
  theme: { surface: string; backgroundTertiary: string },
  isDark: boolean,
): string {
  return isDark ? theme.backgroundTertiary : theme.surface;
}

/**
 * What the Coach is told with a question asked while cooking. Facts only: the
 * server marks it as reported by the user and keeps the first 1,500
 * characters, so the step comes before the ingredients.
 */
export function cookQuestionContext(
  cook: Pick<ChatCookSession, "title" | "card" | "servings">,
  recipe: Pick<CookRecipe, "title" | "cards" | "ingredients" | "scaledFrom">,
): string {
  const { cards, ingredients, scaledFrom } = recipe;
  const servings =
    cook.servings === null
      ? ""
      : ` (${cook.servings} ${cook.servings === 1 ? "serving" : "servings"})`;
  const lines = [
    `User is cooking this recipe right now: ${recipe.title ?? cook.title}${servings}`,
  ];
  const card = cards[Math.min(cook.card, cards.length - 1)];
  const steps = cards.filter((c) => c.kind === "step").length;
  if (card?.kind === "step") {
    lines.push(`On step ${card.number} of ${steps}: ${card.text}`);
    if (scaledFrom !== null) {
      lines.push(
        `Amounts in the step's words are for ${scaledFrom} ${scaledFrom === 1 ? "serving" : "servings"}, the ingredients listed here are for ${cook.servings}`,
      );
    }
  } else if (card) {
    lines.push(`Getting the ingredients ready, before step 1 of ${steps}`);
  }
  if (ingredients.length > 0) {
    lines.push(`Ingredients: ${ingredients.map((i) => i.line).join(", ")}`);
  }
  return lines.join("\n");
}
