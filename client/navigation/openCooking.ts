import { Alert } from "react-native";

import {
  getChatCook,
  initChatCook,
  markCookFromPage,
  startChatCook,
  type ChatCookRecipe,
} from "@/lib/chat-cook-session";
import { navigationRef } from "@/navigation/navigationRef";

/**
 * "Start cooking", from a card in the chat or a recipe's own page. One recipe
 * is cooked at a time, so another one with timers set is only given up on a yes.
 */
export function startCooking(
  recipe: ChatCookRecipe,
  onStarted?: () => void,
): void {
  const start = () => {
    startChatCook(recipe);
    onStarted?.();
  };
  const now = getChatCook();
  const same =
    now?.recipeId === recipe.recipeId && now.recipeType === recipe.recipeType;
  if (!now || same || now.timers.length === 0) return start();
  Alert.alert(
    `Stop cooking ${now.title || "the other recipe"}?`,
    "Its timers will be cancelled.",
    [
      { text: "Keep cooking", style: "cancel" },
      {
        text: "Start this one",
        style: "destructive",
        onPress: start,
      },
    ],
  );
}

/**
 * Cook a recipe in the new Coach's chat from a screen over or beside it. The
 * route is spelled from the root with `pop` at both levels, as in
 * openCoachConversation, so the recipe page closes instead of staying under a
 * second chat.
 */
export async function openCookingInChat(
  userId: string,
  recipe: ChatCookRecipe,
): Promise<void> {
  // The chat may not have been opened yet: until its owner is known a recipe
  // is not saved, and the step they were at is still only on the phone.
  await initChatCook(userId);
  startCooking(recipe, () => {
    if (!navigationRef.isReady()) return;
    markCookFromPage();
    navigationRef.navigate(
      "Main",
      { screen: "CoachTab", params: { screen: "CoachPro", pop: true } },
      { pop: true },
    );
  });
}
