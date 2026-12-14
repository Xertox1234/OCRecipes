import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  View,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import type { RouteProp } from "@react-navigation/native";

import { EmptyState } from "@/components/EmptyState";
import {
  RecipeDetailContent,
  type RecipeDetailData,
} from "@/components/RecipeDetailContent";
import { RecipeDetailSkeleton } from "@/components/recipe-detail";
import { RecipeTriedBar } from "@/components/RecipeTriedBar";
import type { IngredientItem } from "@/components/recipe-detail";
import {
  formatTimeDisplay,
  parseNutritionData,
} from "@/components/recipe-detail/recipe-detail-utils";
import {
  apiRequest,
  resolveImageUrl,
  shouldSurfaceQueryError,
} from "@/lib/query-client";
import { ApiError } from "@/lib/api-error";
import { useTheme } from "@/hooks/useTheme";
import { useRecipeCommunityStats } from "@/hooks/useRecipeCommunity";
import { clearGeneratedRecipeUnread } from "@/hooks/useGeneratedRecipeNotices";
import {
  freshRecipePhotoPollInterval,
  handleSitsOnPhoto,
  resolveFeaturedRecipeType,
} from "@/screens/featured-recipe-detail-utils";
import { FontFamily, Spacing, withOpacity } from "@/constants/theme";
import { safeGoBack } from "@/navigation/safeGoBack";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { FeaturedRecipeDetailScreenNavigationProp } from "@/types/navigation";
import type {
  CommunityRecipe,
  MealPlanRecipe,
  RecipeIngredient,
} from "@shared/schema";
import { ErrorCode } from "@shared/constants/error-codes";
import { toTotalTimeMinutes } from "@shared/lib/recipe-time";
import { pageSheetTopInset } from "@/components/page-sheet-utils";
import { ThemedText } from "@/components/ThemedText";

/** Content height of the backing band below the status-bar inset (close button
 *  bottom = Spacing.sm + 36, plus breathing room). */
const HEADER_BAND_CONTENT = 56;
/** Scroll offset past which the band shows. */
const HEADER_BAND_SCROLL_THRESHOLD = 24;
/** Fade under the band, so content does not meet it in a hard line. */
const HEADER_BAND_FADE_HEIGHT = 20;
const HANDLE_WIDTH = 36;
const HANDLE_HEIGHT = 5;

type FeaturedRecipeDetailRouteProp = RouteProp<
  RootStackParamList,
  "FeaturedRecipeDetail"
>;

type MealPlanRecipeWithIngredients = MealPlanRecipe & {
  ingredients: RecipeIngredient[];
};

export default function FeaturedRecipeDetailScreen() {
  const route = useRoute<FeaturedRecipeDetailRouteProp>();
  const { recipeId, recipeType, type } = route.params;
  const resolvedRecipeType = resolveFeaturedRecipeType(recipeType, type);
  const navigation = useNavigation<FeaturedRecipeDetailScreenNavigationProp>();
  const queryClient = useQueryClient();

  // A background-generated recipe is a community recipe; opening it is
  // reading it, so its Profile-tab mark goes (a no-op for any other recipe).
  useEffect(() => {
    if (resolvedRecipeType === "community") {
      clearGeneratedRecipeUnread(queryClient, recipeId);
    }
  }, [queryClient, recipeId, resolvedRecipeType]);
  const insets = useSafeAreaInsets();
  const [isScrolled, setIsScrolled] = useState(false);
  const handleScrollOffset = useCallback((y: number) => {
    // setState bails out when the boolean is unchanged, so this only re-renders
    // on a threshold crossing.
    setIsScrolled(y > HEADER_BAND_SCROLL_THRESHOLD);
  }, []);
  const { theme } = useTheme();

  // --- Community recipe fetch ---
  const {
    data: communityRecipe,
    isLoading: communityLoading,
    error: communityError,
    refetch: refetchCommunityRecipe,
  } = useQuery<CommunityRecipe>({
    queryKey: [`/api/recipes/${recipeId}`],
    enabled: resolvedRecipeType === "community" && recipeId > 0,
    // A just-made recipe's photo lands after it opens; pick it up.
    refetchInterval: (query) =>
      freshRecipePhotoPollInterval(query.state.data, Date.now()),
  });

  // "I tried it" bar: public community recipes only. Shares the stats cache
  // entry with RecipeCommunityStats. isSuccess (not data) so a 404 refetch —
  // recipe made private — hides the bar instead of freezing stale counts.
  const communityStats = useRecipeCommunityStats(
    recipeId,
    resolvedRecipeType === "community",
  );
  const showTriedBar =
    resolvedRecipeType === "community" && communityStats.isSuccess;

  // --- Meal plan recipe fetch ---
  const {
    data: mealPlanRecipe,
    isLoading: mealPlanLoading,
    error: mealPlanError,
    refetch: refetchMealPlanRecipe,
  } = useQuery<MealPlanRecipeWithIngredients>({
    queryKey: ["/api/meal-plan/recipes", recipeId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/meal-plan/recipes/${recipeId}`);
      return res.json();
    },
    enabled: resolvedRecipeType === "mealPlan" && recipeId > 0,
    // This screen renders its own error UI for this query, and the key has no
    // other live reader (useMealPlanRecipeDetail has no production call site),
    // so opt out of the global error toast — no double error surface. NOT set
    // on the community query above: RecipeChatScreen shares that key with no
    // error UI of its own and relies on the global toast.
    meta: { silentError: true },
  });

  // --- Normalize into RecipeDetailContent props ---
  const normalized = useMemo((): RecipeDetailData | null => {
    if (resolvedRecipeType === "mealPlan" && mealPlanRecipe) {
      return {
        title: mealPlanRecipe.title,
        description: mealPlanRecipe.description,
        difficulty: mealPlanRecipe.difficulty,
        timeDisplay: formatTimeDisplay(
          mealPlanRecipe.prepTimeMinutes,
          mealPlanRecipe.cookTimeMinutes,
        ),
        servings: mealPlanRecipe.servings,
        dietTags: mealPlanRecipe.dietTags ?? [],
        instructions: mealPlanRecipe.instructions ?? [],
        ingredients: mealPlanRecipe.ingredients as IngredientItem[],
        imageUrl: mealPlanRecipe.imageUrl,
        nutrition: parseNutritionData(mealPlanRecipe),
        allergens: mealPlanRecipe.allergens,
        dietConflicts: mealPlanRecipe.dietConflicts,
        spiceLevel: mealPlanRecipe.spiceLevel,
        totalTimeMinutes: toTotalTimeMinutes(mealPlanRecipe),
        isCanonical: false,
        canonicalImages: [],
        instructionDetails: [],
        toolsRequired: [],
        chefTips: [],
        cuisineOrigin: null,
      };
    }

    if (communityRecipe) {
      return {
        title: communityRecipe.title,
        description: communityRecipe.description,
        difficulty: communityRecipe.difficulty,
        timeDisplay: communityRecipe.timeEstimate,
        servings: communityRecipe.servings,
        dietTags: communityRecipe.dietTags ?? [],
        instructions: communityRecipe.instructions ?? [],
        ingredients: (communityRecipe.ingredients ?? []) as IngredientItem[],
        imageUrl: communityRecipe.imageUrl,
        nutrition: parseNutritionData(communityRecipe),
        allergens: communityRecipe.allergens,
        dietConflicts: communityRecipe.dietConflicts,
        spiceLevel: communityRecipe.spiceLevel,
        totalTimeMinutes: toTotalTimeMinutes(communityRecipe),
        remixedFromId: communityRecipe.remixedFromId,
        remixedFromTitle: communityRecipe.remixedFromTitle,
        isCanonical: communityRecipe.isCanonical,
        canonicalImages: (communityRecipe.canonicalImages as string[]) ?? [],
        instructionDetails:
          (communityRecipe.instructionDetails as (string | null)[]) ?? [],
        toolsRequired:
          (communityRecipe.toolsRequired as {
            name: string;
            affiliateUrl?: string;
          }[]) ?? [],
        chefTips: (communityRecipe.chefTips as string[]) ?? [],
        cuisineOrigin: communityRecipe.cuisineOrigin ?? null,
      };
    }

    return null;
  }, [resolvedRecipeType, mealPlanRecipe, communityRecipe]);

  const isLoading =
    resolvedRecipeType === "community" ? communityLoading : mealPlanLoading;
  const error =
    resolvedRecipeType === "community" ? communityError : mealPlanError;
  const refetch =
    resolvedRecipeType === "community"
      ? refetchCommunityRecipe
      : refetchMealPlanRecipe;
  // A genuine 404 means the recipe doesn't exist — retrying won't help, and
  // labeling it a generic failure would assert a false cause (see
  // docs/solutions/logic-errors/network-failure-rendered-as-wrong-credentials-2026-08-08.md).
  // Any other error (network, 5xx, etc.) gets a generic message + retry.
  // Branching on the machine-readable `code` (not the message string or the
  // numeric status) matches the established convention — see
  // client/screens/meal-plan/GroceryListScreen.tsx and
  // client/screens/LabelAnalysisScreen.tsx.
  const isNotFoundError =
    error instanceof ApiError && error.code === ErrorCode.NOT_FOUND;
  // A failed REFETCH over cached data keeps showing the recipe rather than
  // swapping in an error wall under it.
  const showsGenericError = Boolean(error) && !isNotFoundError && !normalized;

  // Announce whichever EmptyState branch (below) is about to render — it has
  // no live region either. Skip the mount render so a screen that opens
  // already-errored/not-found doesn't announce on top of focus.
  //
  // The community query keeps the global error toast (see its useQuery), and
  // Toast.tsx announces its message in the same commit — iOS drops one of
  // two same-commit announcements. So when the toast will surface this error
  // (per the net's own predicate), stay quiet and let it speak; a 404 is
  // suppressed by the net, so "Recipe not found." is still announced here.
  const toastAnnouncesError =
    resolvedRecipeType === "community" &&
    Boolean(communityError) &&
    shouldSurfaceQueryError(communityError, undefined);
  const announcement = isLoading
    ? null
    : showsGenericError
      ? toastAnnouncesError
        ? null
        : "Couldn't load this recipe. Try again."
      : !normalized
        ? "Recipe not found."
        : null;
  const errorAnnouncedRef = useRef(false);
  useEffect(() => {
    if (!errorAnnouncedRef.current) {
      errorAnnouncedRef.current = true;
      return;
    }
    if (announcement) {
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [announcement]);

  const imageUri = useMemo(
    () => resolveImageUrl(normalized?.imageUrl),
    [normalized?.imageUrl],
  );

  const sheetTop = pageSheetTopInset(insets.top);
  // Light handle only when a photo is actually behind it; a recipe with no
  // photo shows a pale placeholder, where the dark handle reads better.
  const hasPhoto = !!imageUri || (normalized?.canonicalImages?.length ?? 0) > 0;
  // The address whose photo failed to load; a new address starts clean.
  const [failedHeroUri, setFailedHeroUri] = useState<string | null>(null);
  const handleOnPhoto = handleSitsOnPhoto({
    isScrolled,
    isLoading,
    hasPhoto,
    heroFailed: !!imageUri && failedHeroUri === imageUri,
  });

  return (
    <View
      style={[styles.container, { backgroundColor: theme.backgroundRoot }]}
      accessibilityViewIsModal
    >
      {/* Header band: once the content scrolls under the floating grabber and
          close button, give them an opaque backing so they never sit on text. */}
      {isScrolled ? (
        <View
          pointerEvents="none"
          style={[
            styles.headerBand,
            {
              height: sheetTop + HEADER_BAND_CONTENT,
              backgroundColor: theme.backgroundRoot,
              borderBottomColor: theme.border,
              paddingTop: sheetTop + Spacing.md,
            },
          ]}
          // The title is already a heading in the content below.
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {normalized ? (
            <ThemedText
              type="body"
              numberOfLines={1}
              style={styles.headerBandTitle}
            >
              {normalized.title}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
      {isScrolled ? (
        // Content fades in under the band instead of a hard cut.
        <LinearGradient
          pointerEvents="none"
          colors={[theme.backgroundRoot, withOpacity(theme.backgroundRoot, 0)]}
          style={[
            styles.headerBandFade,
            { top: sheetTop + HEADER_BAND_CONTENT },
          ]}
        />
      ) : null}

      {/* Drag handle */}
      <View
        style={[styles.handleContainer, { top: sheetTop + Spacing.xs }]}
        pointerEvents="none"
      >
        <View
          style={[
            styles.handle,
            {
              // Over the hero photo a dark handle disappears: draw it light
              // with a thin dark edge so it reads on any photo.
              backgroundColor: handleOnPhoto
                ? withOpacity(theme.buttonText, 0.9)
                : withOpacity(theme.text, 0.3),
              borderColor: withOpacity(theme.text, handleOnPhoto ? 0.25 : 0),
            },
          ]}
        />
      </View>

      {/* Close button */}
      <Pressable
        onPress={() =>
          safeGoBack(navigation, () =>
            navigation.reset({ index: 0, routes: [{ name: "Main" }] }),
          )
        }
        style={[
          styles.closeButton,
          {
            top: sheetTop + Spacing.sm,
            backgroundColor: withOpacity(theme.backgroundRoot, 0.9),
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Close recipe"
        hitSlop={12}
      >
        <Feather name="x" size={22} color={theme.text} />
      </Pressable>

      {isLoading ? (
        <ScrollView contentInsetAdjustmentBehavior="never">
          <RecipeDetailSkeleton />
        </ScrollView>
      ) : showsGenericError ? (
        <View style={styles.center}>
          <EmptyState
            variant="temporary"
            icon="alert-circle"
            title="Couldn't load this recipe"
            description="Something went wrong. Check your connection and try again."
            actionLabel="Try Again"
            onAction={() => {
              void refetch();
            }}
          />
        </View>
      ) : !normalized ? (
        <View style={styles.center}>
          <EmptyState
            variant="temporary"
            icon="alert-circle"
            title="Recipe not found"
            description="This recipe may have been removed or is no longer available."
          />
        </View>
      ) : (
        <RecipeDetailContent
          {...normalized}
          onScrollOffset={handleScrollOffset}
          recipeId={recipeId}
          recipeType={resolvedRecipeType}
          imageUrl={imageUri}
          contentPaddingBottom={insets.bottom + Spacing.xl}
          bottomInset={insets.bottom}
          heroTopInset={sheetTop}
          onHeroImageError={() => setFailedHeroUri(imageUri ?? null)}
          afterInstructions={
            showTriedBar ? <RecipeTriedBar recipeId={recipeId} /> : null
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBand: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingLeft: Spacing.lg,
    // Clear of the close button on the right.
    paddingRight: Spacing.md + 36 + Spacing.md,
    justifyContent: "center",
  },
  headerBandFade: {
    position: "absolute",
    left: 0,
    right: 0,
    height: HEADER_BAND_FADE_HEIGHT,
    zIndex: 9,
  },
  headerBandTitle: {
    fontFamily: FontFamily.semiBold,
  },
  handleContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 10,
    alignItems: "center",
  },
  handle: {
    width: HANDLE_WIDTH,
    height: HANDLE_HEIGHT,
    borderRadius: HANDLE_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  closeButton: {
    position: "absolute",
    right: Spacing.md,
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
