import type { QueryClient } from "@tanstack/react-query";

import { getHeldRecipeDraft } from "@/hooks/useGeneratedRecipeNotices";
import type { JobTarget } from "@/lib/jobs";
import { navigationRef } from "@/navigation/navigationRef";
import { openCoachConversation } from "@/navigation/openCoachConversation";
import { openGeneratedRecipe } from "@/navigation/openGeneratedRecipe";
import { openRecipeCreate } from "@/navigation/openRecipeCreate";

/** Goes to what a job made. False: not yet, there are no pages to go to. */
export function openJob(queryClient: QueryClient, target: JobTarget): boolean {
  if (!navigationRef.isReady()) return false;
  switch (target.kind) {
    case "reply":
      openCoachConversation(target.conversationId);
      break;
    case "recipe":
      openGeneratedRecipe(target.recipeId);
      break;
    case "draft": {
      const draft = getHeldRecipeDraft(queryClient);
      if (draft) openRecipeCreate(queryClient, draft);
      break;
    }
    case "saved":
      // `initial: false`: the area's own page is under it, to go back to.
      navigationRef.navigate(
        "Main",
        {
          screen: "ProfileTab",
          params: { screen: "SavedItems", initial: false, pop: true },
        },
        { pop: true },
      );
      break;
    case "photo": {
      const { imageUri, intent } = target;
      // `pop`: back to its page if that is still there, under another.
      navigationRef.navigate(
        "PhotoAnalysis",
        { imageUri, intent },
        { pop: true },
      );
      break;
    }
    case "receipt":
      navigationRef.navigate(
        "ReceiptReview",
        { photoUris: target.photoUris },
        { pop: true },
      );
      break;
  }
  return true;
}
