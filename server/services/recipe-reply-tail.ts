// server/services/recipe-reply-tail.ts
// The tail of a recipe-generation turn, shared by RecipeChef (chat-turn.ts)
// and the Coach finder (recipe-finder/coach-turn.ts): fold the generator's
// events, screen the output, and shape the one assistant row to save.
// No claim is made here; claim order stays with the callers.
import {
  containsUnsafeCoachAdvice,
  containsUnsafeCoachAdviceInValue,
  STANDARD_SAFETY_MESSAGE,
} from "../lib/ai-safety";
import type { RecipeChatRecipe } from "./recipe-chat";

export interface RecipeReplyState {
  text: string;
  recipe: RecipeChatRecipe | null;
  allergenWarning: string | null;
  imageUrl: string | null;
}

export function emptyRecipeReply(): RecipeReplyState {
  return { text: "", recipe: null, allergenWarning: null, imageUrl: null };
}

/** The event fields generateRecipeChatResponse yields that the tail reads. */
interface RecipeReplyEvent {
  recipe?: RecipeChatRecipe | null;
  allergenWarning?: string | null;
  imageUrl?: string | null;
  content?: string;
}

/** Folds one generator event into the state; true when it carried a field. */
export function foldRecipeEvent(
  state: RecipeReplyState,
  event: object,
): boolean {
  const e = event as RecipeReplyEvent;
  if (e.recipe) {
    state.recipe = e.recipe;
    state.allergenWarning = e.allergenWarning ?? null;
    return true;
  }
  if (e.imageUrl) {
    state.imageUrl = e.imageUrl;
    return true;
  }
  if (e.content) {
    state.text += e.content;
    return true;
  }
  return false;
}

export type RecipeReplyOutcome =
  | { unsafe: true; content: string; metadata: null }
  | {
      unsafe: false;
      content: string;
      metadata: Record<string, unknown> | null;
    };

/**
 * Output screen plus row shaping. The text and the card (as the decoded
 * object the app shows) are both checked; a hit becomes the standard safety
 * message with no card. Otherwise the fenced JSON is stripped from the text
 * (the recipe lives in metadata) and `fallbackText` stands in when nothing
 * conversational is left.
 */
export function buildRecipeReply(
  state: RecipeReplyState,
  fallbackText: string,
): RecipeReplyOutcome {
  const { text, recipe, allergenWarning, imageUrl } = state;
  if (
    (text !== "" && containsUnsafeCoachAdvice(text)) ||
    containsUnsafeCoachAdviceInValue(recipe)
  ) {
    return { unsafe: true, content: STANDARD_SAFETY_MESSAGE, metadata: null };
  }
  const conversational =
    text.replace(/\n*```json[\s\S]*?```\s*/g, "").trim() || fallbackText;
  return {
    unsafe: false,
    content: conversational,
    metadata: recipe
      ? { metadataVersion: 1, recipe, allergenWarning, imageUrl }
      : null,
  };
}
