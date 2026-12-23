/**
 * Coach v2: a recipe the Coach wrote (Phase 4, step 8). It is saved on the
 * reply itself (RecipeChef's metadata), not among the reply's blocks.
 */
import type { StreamingRecipe } from "@/hooks/chat-sse-event";
import { recipeChatMetadataSchema } from "@shared/schemas/recipe-chat";
import { savedRecipeIdFromMetadata } from "@/components/recipe-chat/saved-recipe-utils";

export interface GeneratedRecipe {
  recipe: StreamingRecipe;
  allergenWarning: string | null;
  /** The user's saved copy, once there is one. */
  savedRecipeId: number | null;
}

/** The recipe a reply carries; null for every other reply. */
export function generatedRecipe(metadata: unknown): GeneratedRecipe | null {
  const parsed = recipeChatMetadataSchema.safeParse(metadata);
  if (!parsed.success) return null;
  const { recipe, imageUrl, allergenWarning } = parsed.data;
  return {
    recipe: { ...recipe, imageUrl },
    allergenWarning,
    savedRecipeId: savedRecipeIdFromMetadata(metadata),
  };
}
