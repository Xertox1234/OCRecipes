/**
 * What a Coach card's button does: open a screen, Quick Log, the goal or
 * allergy editor. Shared by today's Coach chat and the Coach v2 home, so a
 * card behaves the same wherever it is drawn.
 */
import type { AllergenId } from "@shared/constants/allergens";
import type {
  ChatStackParamList,
  CoachChatNavigationProp,
  RootStackParamList,
} from "@/types/navigation";
import { parsePlanDays } from "@/components/coach/coach-chat-utils";

/** The navigation calls an action makes (the Coach stack's navigator). */
export type BlockActionNavigation = Pick<CoachChatNavigationProp, "navigate">;

/** Said when a card's Open scanner button is tapped mid-turn. */
export const SCAN_BUSY_MESSAGE = "Wait for this reply to finish, then scan";
/** Said when it is tapped while dictating. */
export const SCAN_MIC_MESSAGE = "Stop the mic first, then scan";

export function runCoachBlockAction(
  action: Record<string, unknown>,
  navigation: BlockActionNavigation,
  opts: {
    beforeCookMode?: () => void;
    /** Starts the chat's own scan turn (`sendFrom("scan")`). */
    openScanner: () => void;
  },
): void {
  if (action.type === "open_scanner") {
    // Never a plain navigate: the scan would come back to no waiting turn.
    opts.openScanner();
  } else if (action.type === "log_food") {
    // Re-sending "Please log: …" only drew another unsaved proposal from
    // the coach's log tool, which pointed back at Quick Log — a loop.
    // Open Quick Log with the food filled in instead.
    navigation.navigate("QuickLog", {
      initialText: action.description as string,
    });
  } else if (action.type === "navigate") {
    const screen = action.screen as string;
    const params = action.params as Record<string, unknown> | undefined;
    // Typed screen-specific branches — each call uses a literal screen name
    // so TypeScript verifies params against RootStackParamList per screen.
    // Params are Zod-validated upstream via NAVIGABLE_SCREENS enum.
    switch (screen) {
      case "NutritionDetail":
        // This `as` cast remains necessary: `params` is typed
        // Record<string, unknown> | undefined, and TypeScript cannot
        // statically narrow that to a discriminated-union arm no matter
        // what a runtime check proves. What changed (P3-2026-08-16):
        // shared/schemas/coach-blocks.ts's validateNavigateParams now
        // reassigns val.params to the parsed/stripped result, so an
        // illegal `{ itemId, barcode }` pair is stripped down to
        // `{ barcode }` before this action ever reaches here — the
        // runtime shape is now trustworthy, only the TYPE-level
        // narrowing still needs this boundary cast.
        navigation.navigate(
          "NutritionDetail",
          params as RootStackParamList["NutritionDetail"],
        );
        break;
      case "CookMode":
        // Cook mode reads its steps aloud with its own voice.
        opts.beforeCookMode?.();
        navigation.navigate(
          "CookMode",
          params as RootStackParamList["CookMode"],
        );
        break;
      case "FeaturedRecipeDetail":
        navigation.navigate(
          "FeaturedRecipeDetail",
          params as RootStackParamList["FeaturedRecipeDetail"],
        );
        break;
      case "RecipeChat":
        navigation.navigate(
          "RecipeChat",
          params as RootStackParamList["RecipeChat"],
        );
        break;
      case "Scan":
        navigation.navigate("Scan", params as RootStackParamList["Scan"]);
        break;
      // The "*Modal" cases are the AI's screen names (NAVIGABLE_SCREENS,
      // also stored in past messages), not route names: they open the
      // Coach-stack copies, whose list/cookbook links resolve (a root-
      // modal copy dropped them).
      case "RecipeBrowserModal":
        navigation.navigate(
          "RecipeBrowser",
          params as ChatStackParamList["RecipeBrowser"],
        );
        break;
      case "QuickLog":
        navigation.navigate("QuickLog");
        break;
      case "DailyNutritionDetail":
        navigation.navigate("DailyNutritionDetail");
        break;
      case "GoalSetup":
        navigation.navigate("GoalSetup");
        break;
      case "GroceryListsModal":
        navigation.navigate("GroceryLists");
        break;
      case "PantryModal":
        navigation.navigate("Pantry");
        break;
      case "CookbookListModal":
        navigation.navigate("CookbookList");
        break;
    }
  } else if (action.type === "add_meal_plan") {
    // Pass the AI-generated meal plan data through to the recipe browser
    const planDays = parsePlanDays(action.plan);
    navigation.navigate("RecipeBrowser", { planDays });
  } else if (action.type === "add_grocery_list") {
    navigation.navigate("GroceryLists");
  } else if (action.type === "set_goal") {
    navigation.navigate("GoalSetup");
  } else if (action.type === "add_allergy") {
    // The editor asks for the severity; nothing is saved until the user
    // picks one. The allergen id is schema-checked upstream.
    navigation.navigate("EditDietaryProfile", {
      addAllergen: action.allergen as AllergenId,
    });
  }
}
