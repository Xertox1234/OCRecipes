import type { ChatSearchKind } from "@shared/constants/chat-search";
import {
  coachBlockSchema,
  type CoachBlock,
} from "@shared/schemas/coach-blocks";
import {
  foodCardPayloadSchema,
  planCardPayloadSchema,
} from "@shared/schemas/coach-write-cards";

export interface SearchLine {
  kind: ChatSearchKind;
  text: string;
  /** The food save card it is on: found only while that card is saved. */
  cardId: string | null;
  /** One family member's planned meal: never sent to an AI model. */
  forFamily: boolean;
}

const line = (
  kind: ChatSearchKind,
  text: string,
  { cardId = null, forFamily = false }: Partial<SearchLine> = {},
): SearchLine => ({ kind, text, cardId, forFamily });

function linesOfBlock(block: CoachBlock): SearchLine[] {
  switch (block.type) {
    case "write_card": {
      if (block.kind === "food") {
        const { items, fromPhoto } = foodCardPayloadSchema.parse(block.payload);
        return [
          ...items.map((i) => line("meals", i.name, { cardId: block.cardId })),
          // The photo reading named these, saved or not.
          ...(fromPhoto ? items.map((i) => line("photos", i.name)) : []),
        ];
      }
      if (block.kind === "plan") {
        const { rows } = planCardPayloadSchema.parse(block.payload);
        return rows.map((row) => line("plans", row.recipe.title));
      }
      return [];
    }
    case "day_log":
      return [
        ...block.snapshot.items.map((i) => line("meals", i.name ?? "")),
        ...block.snapshot.planned.map((m) =>
          line("plans", m.name, { forFamily: m.forFamily }),
        ),
      ];
    case "week_plan":
      return block.snapshot.meals.map((m) =>
        line("plans", m.name, { forFamily: m.audience === "profile" }),
      );
    case "meal_plan_card":
      return block.days.flatMap((day) =>
        day.meals.map((m) => line("plans", m.title)),
      );
    case "grocery_list":
      return [line("plans", block.snapshot.title)];
    case "recipe_card":
    case "my_recipe":
      return [line("recipes", block.recipe.title)];
    case "recipe_results":
      return block.items.map((i) => line("recipes", i.title));
    default:
      return [];
  }
}

/**
 * The names a person can see on a message's cards, for the chat's search.
 * Not card-lines.ts: those lines are written for the model, with words such
 * as "recipe id" that nobody sees.
 */
export function searchLinesOf(metadata: unknown): SearchLine[] {
  const blocks = (metadata as { blocks?: unknown } | null | undefined)?.blocks;
  if (!Array.isArray(blocks)) return [];
  const lines = new Map<string, SearchLine>();
  for (const raw of blocks) {
    // An old or newer card that no longer reads is one the app can't show.
    const parsed = coachBlockSchema.safeParse(raw);
    if (!parsed.success) continue;
    for (const found of linesOfBlock(parsed.data)) {
      const text = found.text.replace(/\s+/g, " ").trim();
      const key = JSON.stringify([
        found.kind,
        found.cardId,
        found.forFamily,
        text,
      ]);
      if (text && !lines.has(key)) lines.set(key, { ...found, text });
    }
  }
  return [...lines.values()];
}
