import {
  communityRecipes,
  cookbookRecipes,
  favouriteRecipes,
  savedItems,
  recipeDismissals,
  chatMessages,
} from "@shared/schema";
import { db } from "../db";
import { eq, and, or, sql } from "drizzle-orm";
import { removeFromIndex } from "../lib/search-index";
import { deleteImagesIfUnreferenced } from "./account-images";
import { fireAndForget } from "../lib/fire-and-forget";

// Deleting a community recipe and its linked rows. Split from
// ./community-recipes (500-line storage rule); exported via ./community.

export async function deleteCommunityRecipe(
  recipeId: number,
  authorId: string,
  /** Allow deleting orphaned recipes (NULL authorId). Callers must verify admin status. */
  allowOrphanDelete = false,
): Promise<boolean> {
  // IDOR protection: only delete if owned by the requesting user.
  // Orphan deletion (NULL authorId from cascaded user delete) is opt-in
  // and should only be enabled for admin callers.
  const ownershipCondition = allowOrphanDelete
    ? or(
        eq(communityRecipes.authorId, authorId),
        sql`${communityRecipes.authorId} IS NULL`,
      )
    : eq(communityRecipes.authorId, authorId);

  const deletedRow = await db.transaction(async (tx) => {
    const result = await tx
      .delete(communityRecipes)
      .where(and(eq(communityRecipes.id, recipeId), ownershipCondition))
      .returning({
        id: communityRecipes.id,
        imageUrl: communityRecipes.imageUrl,
        sourceMessageId: communityRecipes.sourceMessageId,
      });
    if (result.length === 0) return null;

    // Clean up junction rows that referenced this recipe — one query at a
    // time: a transaction has one connection, and pg@9 removes the queue
    // that today lets Promise.all'd queries share it.
    await tx
      .delete(cookbookRecipes)
      .where(
        and(
          eq(cookbookRecipes.recipeId, recipeId),
          eq(cookbookRecipes.recipeType, "community"),
        ),
      );
    await tx
      .delete(favouriteRecipes)
      .where(
        and(
          eq(favouriteRecipes.recipeId, recipeId),
          eq(favouriteRecipes.recipeType, "community"),
        ),
      );
    await tx
      .delete(savedItems)
      .where(
        and(
          eq(savedItems.recipeId, recipeId),
          eq(savedItems.recipeType, "community"),
        ),
      );
    await tx
      .delete(recipeDismissals)
      .where(
        and(
          eq(recipeDismissals.recipeIdentifier, String(recipeId)),
          eq(recipeDismissals.source, "community"),
        ),
      );
    // The chat message it was saved from would go on saying "Saved", and its
    // card would open a recipe that is gone.
    const { sourceMessageId } = result[0];
    if (sourceMessageId !== null) {
      await tx
        .update(chatMessages)
        .set({ metadata: sql`${chatMessages.metadata} - 'savedRecipeId'` })
        .where(eq(chatMessages.id, sourceMessageId));
    }
    return result[0];
  });

  // Update search index AFTER transaction commits — if the tx rolls back,
  // we don't want the index to forget a recipe that still exists in the DB.
  if (deletedRow) {
    removeFromIndex(`community:${recipeId}`);
    // Delete the stored image object AFTER the tx commits (rollback safety)
    // and fire-and-forget — an object-store failure must not break the
    // deletion. The "recipe" kind scopes the delete to recipe-images/ keys, and
    // an image another row still references is kept.
    fireAndForget(
      "community-recipe-image-cleanup",
      deleteImagesIfUnreferenced(
        deletedRow.imageUrl
          ? [{ url: deletedRow.imageUrl, kind: "recipe" }]
          : [],
      ),
    );
  }
  return deletedRow !== null;
}
