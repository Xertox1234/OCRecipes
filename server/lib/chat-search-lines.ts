import type { ChatSearchKind } from "@shared/constants/chat-search";
import {
  coachBlockSchema,
  type CoachBlock,
} from "@shared/schemas/coach-blocks";
import type { ComposedPart } from "@shared/schemas/composed-card";
import {
  foodCardPayloadSchema,
  pantryCardPayloadSchema,
  planCardPayloadSchema,
} from "@shared/schemas/coach-write-cards";
import { recipeChatMetadataSchema } from "@shared/schemas/recipe-chat";

export interface SearchLine {
  kind: ChatSearchKind;
  text: string;
  /**
   * The save card it is on. The names come from the card as it was offered, so
   * whoever searches checks the card's own record: a food counts only while the
   * card is saved and its count isn't 0, a dish only while it is the one chosen.
   */
  cardId: string | null;
  /** Its row on that card. */
  cardRow: number | null;
  /** A dish's place among the row's alternatives, as `edits.chosen` counts
   *  them; null for the one suggested first. */
  cardOption: number | null;
  /** One family member's planned meal: never sent to an AI model. */
  forFamily: boolean;
}

const line = (
  kind: ChatSearchKind,
  text: string,
  rest: Partial<SearchLine> = {},
): SearchLine => ({
  kind,
  text,
  cardId: null,
  cardRow: null,
  cardOption: null,
  forFamily: false,
  ...rest,
});

/** What the reading of a photo named on a card, whether or not it was saved. */
function photoLinesOf(block: CoachBlock): SearchLine[] {
  const names = () => {
    if (block.type === "suggestion_list")
      return block.items.map((i) => i.title);
    if (block.type !== "write_card") return [];
    if (block.kind === "food")
      return foodCardPayloadSchema
        .parse(block.payload)
        .items.map((i) => i.name);
    if (block.kind === "pantry")
      return pantryCardPayloadSchema
        .parse(block.payload)
        .rows.map((r) => r.name);
    return [];
  };
  return names().map((name) => line("photos", name));
}

/** The dishes and foods a composed card names, however deep. */
function composedLines(part: ComposedPart): SearchLine[] {
  if ("parts" in part) return part.parts.flatMap(composedLines);
  // A picture is always a recipe's, described by its name.
  if (part.part === "image") return [line("recipes", part.alt)];
  if ("recipe" in part && part.recipe) {
    return [line("recipes", part.recipe.title)];
  }
  if (part.part === "choice") {
    return part.options.map((r) => line("recipes", r.title));
  }
  if (part.part !== "list") return [];
  return part.rows.flatMap((row) => {
    switch (row.kind) {
      case "recipe":
        return [line("recipes", row.recipe.title)];
      case "planned":
        return [line("plans", row.name)];
      case "logged":
        return [line("meals", row.name ?? "")];
      case "pantry":
        return [];
    }
  });
}

function linesOfBlock(block: CoachBlock): SearchLine[] {
  switch (block.type) {
    case "write_card": {
      const { cardId } = block;
      if (block.kind === "food") {
        const { items, fromPhoto } = foodCardPayloadSchema.parse(block.payload);
        return [
          ...items.map((i, cardRow) =>
            line("meals", i.name, { cardId, cardRow }),
          ),
          // The photo reading named these, saved or not.
          ...(fromPhoto ? items.map((i) => line("photos", i.name)) : []),
        ];
      }
      if (block.kind === "plan") {
        const { rows } = planCardPayloadSchema.parse(block.payload);
        return rows.flatMap((row, cardRow) => [
          line("plans", row.recipe.title, { cardId, cardRow }),
          ...row.alternatives.map((r, cardOption) =>
            line("plans", r.title, { cardId, cardRow, cardOption }),
          ),
        ]);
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
    case "composed_card":
      return block.parts.flatMap(composedLines);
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
  const { blocks, photo } = (metadata ?? {}) as {
    blocks?: unknown;
    photo?: unknown;
  };
  const found = (Array.isArray(blocks) ? blocks : []).flatMap((raw) => {
    // An old or newer card that no longer reads is one the app can't show.
    const parsed = coachBlockSchema.safeParse(raw);
    if (!parsed.success) return [];
    return [
      ...linesOfBlock(parsed.data),
      ...(photo === true ? photoLinesOf(parsed.data) : []),
    ];
  });
  // A recipe the Coach wrote is saved beside the blocks, not among them.
  const written = recipeChatMetadataSchema.safeParse(metadata);
  if (written.success) found.push(line("recipes", written.data.recipe.title));

  const lines = new Map<string, SearchLine>();
  for (const one of found) {
    const tidy = { ...one, text: one.text.replace(/\s+/g, " ").trim() };
    if (tidy.text) lines.set(JSON.stringify(tidy), tidy);
  }
  return [...lines.values()];
}
