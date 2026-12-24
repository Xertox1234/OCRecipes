// shared/lib/finder-fallback-text.ts
// §3.2: every finder message's `content` must stand on its own — an app
// build without the finder component shows exactly this text, and the typed
// "generate" / "none of these" guard is how it keeps going.
import {
  OFFER_REPLY_HINT,
  type FinderBlock,
  type FinderItem,
  type RecipeResultsBlock,
} from "@shared/schemas/recipe-finder";
import { COOKING_TIMES } from "@shared/constants/cooking-times";

function itemLine(item: FinderItem, index: number): string {
  const meta = [
    item.readyInMinutes ? `${item.readyInMinutes} min` : null,
    item.calories !== null ? `${item.calories} cal` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return `${index + 1}. ${item.title}${meta ? ` (${meta})` : ""}`;
}

function footer(block: RecipeResultsBlock): string {
  const parts: string[] = [];
  if (block.actions.includes("generate")) {
    parts.push('"generate" to create a new recipe');
  }
  if (block.actions.includes("none_of_these")) {
    parts.push(
      block.flow.round === 0
        ? '"none of these" to narrow it down'
        : '"none of these" to create one instead',
    );
  }
  return parts.length > 0 ? `\n\nReply ${parts.join(", or ")}.` : "";
}

export const OFFER_TEXT =
  "I can make this into a recipe right here in the chat. Want me to get started?\nI can also search OCRecipes for something similar.";

export function finderFallbackText(block: FinderBlock): string {
  switch (block.type) {
    case "recipe_questions": {
      const lines = block.questions.map(
        (q, i) => `${i + 1}. ${q.question} (${q.options.join(" / ")})`,
      );
      return `A few quick questions:\n${lines.join("\n")}\n\nReply with your answers, or "generate" to create a recipe now.`;
    }
    case "recipe_offer":
      return `${OFFER_TEXT}\n\n${OFFER_REPLY_HINT}`;
    case "recipe_adjust": {
      const dish = block.flow.dish;
      const servings = block.prefill.servings;
      const spice = block.prefill.spice;
      const timeLabel =
        COOKING_TIMES.find((t) => t.id === block.prefill.time)?.description ??
        block.prefill.time;
      return `${dish} — ${servings} servings, ${spice}, ${timeLabel}.\n\nReply "generate" to make it.`;
    }
    case "recipe_results": {
      switch (block.notice) {
        case "generate_limit":
          return "You've reached today's limit for generated recipes. Community picks and ideas for you still work.";
        case "generate_premium":
          return "Generating recipes is a Premium feature. Try a community pick instead.";
        case "unavailable":
          return `Ideas aren't available right now. Try Generate or a community pick.${footer(block)}`;
        case "no_matches":
          return `${block.source === "community" ? "No community recipes matched." : "No ideas came up."}${footer(block)}`;
        case null: {
          const n = block.items.length;
          const head =
            block.source === "community"
              ? `Here are ${n} community recipe${n === 1 ? "" : "s"}:`
              : `Here are ${n} idea${n === 1 ? "" : "s"} for you:`;
          return `${head}\n${block.items.map(itemLine).join("\n")}${footer(block)}`;
        }
      }
    }
  }
}

/**
 * A reply with a search card is saved as the Coach's own opening words (if
 * any), then the card in words for apps that can't draw it. Parts the two, so
 * an app that draws the card can still show what the Coach said. Text it does
 * not know (an older wording) counts as the card's.
 */
export function splitFinderText(
  content: string,
  block: FinderBlock,
): { lead: string; card: string } {
  const known = [finderFallbackText(block)];
  // The Coach's offer is saved without the hint for older apps.
  if (block.type === "recipe_offer") known.push(OFFER_TEXT);
  const card = known.find((text) => content.endsWith(text));
  if (card === undefined) return { lead: "", card: content };
  return { lead: content.slice(0, -card.length).trim(), card };
}
