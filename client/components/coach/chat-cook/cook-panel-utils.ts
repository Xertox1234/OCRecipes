/** Cook mode in the chat (Coach v2 Phase 4, step 9): the pure parts. */
import { z } from "zod";

import type { ChatCookRecipe } from "@/lib/chat-cook-session";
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
