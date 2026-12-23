import React, {
  useCallback,
  useMemo,
  useState,
  useEffect,
  useRef,
} from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useContentWidth } from "@/hooks/useContentWidth";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, Feather } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as WebBrowser from "expo-web-browser";
import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { FallbackImage } from "@/components/FallbackImage";
import { CookbookPickerModal } from "@/components/CookbookPickerModal";
import { UpgradeModal } from "@/components/UpgradeModal";
import {
  NutritionCard,
  RecipeMetaChips,
  RecipeIngredientsList,
  RecipeDietTags,
  FoodFacts,
  RecipeInstructions,
} from "@/components/recipe-detail";
import { AskCoachSection } from "@/components/AskCoachSection";
import { RecipeCommunityStats } from "@/components/RecipeCommunityStats";
import { RecipeAttributeRow } from "@/components/RecipeAttributeRow";
import type { NutritionData, IngredientItem } from "@/components/recipe-detail";
import {
  cookBarScrollPadding,
  isLongDescription,
  toDisplayedDietTags,
  uniqueTagsIgnoringCase,
} from "@/components/recipe-detail/recipe-detail-utils";
import { ServingStepperChip } from "@/components/recipe-detail/ServingStepperChip";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAllergenCheck } from "@/hooks/useAllergenCheck";
import { useIsRecipeFavourited } from "@/hooks/useFavouriteRecipes";
import { useServingAdjuster } from "@/hooks/useServingAdjuster";
import { RecipeActionBar } from "@/components/RecipeActionBar";
import { useAuthContext } from "@/context/AuthContext";
import { useCoachV2 } from "@/hooks/useCoachV2";
import { openCookingInChat } from "@/navigation/openCooking";
import { usePremiumContext } from "@/context/PremiumContext";
import { useToast } from "@/context/ToastContext";
import { resolveImageUrl } from "@/lib/query-client";
import { logger } from "@/lib/logger";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type { DerivedRecipeAllergen } from "@shared/constants/allergens";
import {
  Spacing,
  FontFamily,
  BorderRadius,
  withOpacity,
} from "@/constants/theme";

const CURATED_STEP_HINT_KEY = "curated_step_hint_shown";

const HERO_IMAGE_HEIGHT = 250;
const HERO_PLACEHOLDER_HEIGHT = 200;
/** Scrim depth below the sheet's top inset: covers the on-photo buttons. */
const HERO_SCRIM_HEIGHT = 88;
/** Fade height above the pinned cook bar. */
const COOK_BAR_FADE_HEIGHT = 40;

export interface RecipeDetailContentProps {
  /** Called with the outer scroll offset (JS thread, throttled). Lets a host that
   *  floats controls over the hero draw a backing band once content scrolls. */
  onScrollOffset?: (y: number) => void;
  recipeId: number;
  recipeType: "mealPlan" | "community";
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  timeDisplay?: string | null;
  difficulty?: string | null;
  servings?: number | null;
  dietTags?: string[];
  nutrition?: NutritionData | null;
  ingredients?: IngredientItem[];
  instructions?: string[] | null;
  contentPaddingTop?: number;
  contentPaddingBottom?: number;
  /** Safe-area bottom inset, padded under the pinned Start Cooking bar. */
  bottomInset?: number;
  /** Top inset of the sheet (Android), so the on-photo buttons clear it. */
  heroTopInset?: number;
  /** Rendered after the instructions (the screen's "I tried it" card). */
  afterInstructions?: React.ReactNode;
  /** The single hero photo failed to load (its placeholder is showing). */
  onHeroImageError?: () => void;
  /**
   * Recipe's own derived allergen cache — universal, NOT filtered by the
   * viewer's declared allergies. Renders the "Contains: <allergens>" label.
   */
  allergens?: DerivedRecipeAllergen[] | null;
  /**
   * Derived diet-conflict cache (stored jsonb, read defensively). `null` =
   * not checked, so no diet icon shows.
   */
  dietConflicts?: unknown;
  /** AI-set heat level (stored text, read defensively); `null` = no icon. */
  spiceLevel?: unknown;
  /** `toTotalTimeMinutes` of the recipe; drives the Quick icon. */
  totalTimeMinutes?: number | null;
  /** ID of the recipe this was remixed from (null if original was deleted) */
  remixedFromId?: number | null;
  /** Title snapshot of the original recipe (preserved even if original is deleted) */
  remixedFromTitle?: string | null;
  // --- Curated recipe fields ---
  isCanonical?: boolean;
  canonicalImages?: string[] | null;
  instructionDetails?: (string | null)[] | null;
  toolsRequired?: { name: string; affiliateUrl?: string }[] | null;
  chefTips?: string[] | null;
  cuisineOrigin?: string | null;
}

/** The recipe's own content — what a host normalizes from its source row. */
export type RecipeDetailData = Omit<
  RecipeDetailContentProps,
  | "onScrollOffset"
  | "recipeId"
  | "recipeType"
  | "contentPaddingTop"
  | "contentPaddingBottom"
>;

type NavProp = NativeStackNavigationProp<RootStackParamList>;

export function RecipeDetailContent(props: RecipeDetailContentProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const toast = useToast();
  const navigation = useNavigation<NavProp>();
  const { isPremium, isPremiumResolved, refreshSubscription } =
    usePremiumContext();
  const screenWidth = useContentWidth();
  const [pickerVisible, setPickerVisible] = useState(false);
  // Gallery photos that failed to load, by url, so each shows a placeholder
  // instead of an empty gap.
  const [failedGalleryUrls, setFailedGalleryUrls] = useState<string[]>([]);
  // Keyed by URL like the gallery's, so another recipe's photo starts fresh.
  const [failedHeroUrl, setFailedHeroUrl] = useState<string | null>(null);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  // The pinned bar grows with large text; the scroll padding follows it.
  const [cookBarHeight, setCookBarHeight] = useState<number | null>(null);
  const [hasShownHint, setHasShownHint] = useState(true);

  useEffect(() => {
    if (props.isCanonical) {
      AsyncStorage.getItem(CURATED_STEP_HINT_KEY)
        .then((v) => {
          if (!v) setHasShownHint(false);
        })
        .catch((err) => logger.error("Failed to read curated step hint", err));
    }
  }, [props.isCanonical]);

  // Another recipe starts with every step collapsed (set during render when
  // the id changes — React's "adjust state when a prop changes" pattern).
  const [prevRecipeId, setPrevRecipeId] = useState(props.recipeId);
  if (props.recipeId !== prevRecipeId) {
    setPrevRecipeId(props.recipeId);
    setExpandedStep(null);
    setDescriptionExpanded(false);
  }

  const hasShownHintRef = useRef(hasShownHint);
  useEffect(() => {
    hasShownHintRef.current = hasShownHint;
  }, [hasShownHint]);

  const handleStepLongPress = useCallback((index: number) => {
    setExpandedStep((prev) => (prev === index ? null : index));
    if (!hasShownHintRef.current) {
      setHasShownHint(true);
      AsyncStorage.setItem(CURATED_STEP_HINT_KEY, "1").catch((err) =>
        logger.error("Failed to persist curated step hint", err),
      );
    }
  }, []); // stable reference — reads hasShownHint via ref

  const {
    servingCount,
    scaledIngredients,
    isAdjusted,
    increment,
    decrement,
    setServings,
  } = useServingAdjuster(props.servings ?? 1, props.ingredients ?? []);

  const isCommunityRecipe = props.recipeType === "community";
  const isFavourited = useIsRecipeFavourited(props.recipeId, props.recipeType);
  // Cook mode loads the recipe by id, so it needs a saved recipe with steps.
  const canCook =
    props.recipeId > 0 &&
    (props.instructions ?? []).some((step) => step.trim().length > 0);
  // The new Coach cooks in the chat (Coach v2 Phase 4), from any recipe page.
  const { enabled: coachV2 } = useCoachV2();
  const userId = useAuthContext().user?.id;
  const cooksInChat = coachV2 && userId != null;
  const handleCookPress = () => {
    const { recipeId, recipeType, title } = props;
    if (!cooksInChat)
      return navigation.navigate("CookMode", { recipeId, recipeType });
    void openCookingInChat(String(userId), {
      recipeId,
      recipeType,
      title,
      // Always said: left out, the count of an earlier start would stand.
      servings: servingCount,
    });
  };
  const canRemix = isCommunityRecipe && props.recipeId > 0;
  const showCookBar = canCook || canRemix;
  const longDescription = isLongDescription(props.description, screenWidth);
  // The scrim darkens a photo; over the pale placeholder of a photo that
  // failed it is only a muddy band, so it goes once nothing loaded.
  const hasHeroPhoto =
    props.isCanonical && (props.canonicalImages?.length ?? 0) > 0
      ? props.canonicalImages!.some((url) => !failedGalleryUrls.includes(url))
      : !!props.imageUrl && props.imageUrl !== failedHeroUrl;

  const handleRemixPress = useCallback(() => {
    // Status unknown (loading or failed): re-check instead of walling a user
    // who may be paying (audit 2026-10-29 M-crel-6).
    if (!isPremiumResolved) {
      void refreshSubscription();
      toast.info("Checking your plan. Try again in a moment.");
      return;
    }
    if (!isPremium) {
      setShowUpgrade(true);
      return;
    }
    haptics.impact();
    navigation.navigate("RecipeChat", {
      remixSourceRecipeId: props.recipeId,
      remixSourceRecipeTitle: props.title,
    });
  }, [
    isPremium,
    isPremiumResolved,
    refreshSubscription,
    toast,
    haptics,
    navigation,
    props.recipeId,
    props.title,
  ]);

  // Allergen checking — short-circuits when ingredients is empty (enabled: length > 0)
  const ingredientNames = useMemo(
    () => (props.ingredients ?? []).map((i) => i.name),
    [props.ingredients],
  );
  const {
    data: allergenResult,
    isError: allergenCheckFailed,
    refetch: refetchAllergenCheck,
  } = useAllergenCheck(ingredientNames);

  const uniqueTags = useMemo(
    () => uniqueTagsIgnoringCase(props.dietTags ?? []),
    [props.dietTags],
  );
  // Checkable diets show only as checked icons (RecipeAttributeRow); the
  // rest stay text chips. The coach context below still gets every tag.
  const displayedTags = toDisplayedDietTags(uniqueTags);

  const recipeCoachQuestions = useMemo(
    () => [
      {
        text: "What side dishes pair well?",
        question: `What side dishes would pair well with ${props.title}?`,
      },
      {
        text: "How can I make this healthier?",
        question: `How can I modify ${props.title} to make it healthier while keeping it tasty?`,
      },
      ...(isCommunityRecipe
        ? [
            {
              text: "Remix this recipe",
              question: "__remix__",
            },
          ]
        : [
            {
              text: "Can I substitute an ingredient?",
              question: `What ingredient substitutions would work for ${props.title}?`,
            },
          ]),
      {
        text: "How do I store leftovers?",
        question: `What's the best way to store and reheat leftovers from ${props.title}?`,
      },
    ],
    [props.title, isCommunityRecipe],
  );

  const recipeCoachContext = useMemo(
    () =>
      `User is viewing recipe: ${props.title}${ingredientNames.length ? `\nIngredients: ${ingredientNames.join(", ")}` : ""}${uniqueTags.length ? `\nDiet tags: ${uniqueTags.join(", ")}` : ""}`,
    [props.title, ingredientNames, uniqueTags],
  );

  return (
    <>
      <ScrollView
        contentContainerStyle={{
          paddingTop: props.contentPaddingTop ?? 0,
          paddingBottom:
            (props.contentPaddingBottom ?? Spacing.xl) +
            (showCookBar
              ? // The fade above the bar covers content too: clear it.
                cookBarScrollPadding(cookBarHeight, props.bottomInset ?? 0) +
                COOK_BAR_FADE_HEIGHT
              : 0),
        }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        onScroll={
          props.onScrollOffset
            ? (e) => props.onScrollOffset?.(e.nativeEvent.contentOffset.y)
            : undefined
        }
        scrollEventThrottle={16}
      >
        {/* 1. Hero Image / Gallery, with Favourite / Share / Save on it */}
        <View>
          {props.isCanonical && (props.canonicalImages?.length ?? 0) > 0 ? (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
            >
              {props.canonicalImages!.map((url, i) =>
                failedGalleryUrls.includes(url) ? (
                  <View
                    key={`img-${i}`}
                    testID={`gallery-photo-fallback-${i}`}
                    style={[
                      styles.galleryFallback,
                      {
                        width: screenWidth,
                        backgroundColor: theme.backgroundSecondary,
                      },
                    ]}
                    accessible={false}
                    importantForAccessibility="no-hide-descendants"
                    accessibilityElementsHidden
                  >
                    <Feather
                      name="image"
                      size={48}
                      color={theme.textSecondary}
                      accessible={false}
                    />
                  </View>
                ) : (
                  <Image
                    key={`img-${i}`}
                    source={{ uri: resolveImageUrl(url) ?? undefined }}
                    style={{ width: screenWidth, height: HERO_IMAGE_HEIGHT }}
                    contentFit="cover"
                    accessibilityLabel={`Photo ${i + 1} of ${props.canonicalImages!.length} of ${props.title}`}
                    onError={() =>
                      setFailedGalleryUrls((prev) =>
                        prev.includes(url) ? prev : [...prev, url],
                      )
                    }
                  />
                ),
              )}
            </ScrollView>
          ) : (
            <FallbackImage
              source={{ uri: props.imageUrl ?? undefined }}
              style={styles.heroImage}
              fallbackStyle={{
                backgroundColor: theme.backgroundSecondary,
                height: HERO_PLACEHOLDER_HEIGHT,
              }}
              fallbackIcon="image"
              fallbackIconSize={48}
              resizeMode="cover"
              onError={() => {
                setFailedHeroUrl(props.imageUrl ?? null);
                props.onHeroImageError?.();
              }}
              // Decorative: the recipe title is announced by the <h3> just
              // below, so labelling the hero image only repeats it.
            />
          )}
          {/* A soft dark scrim under the status bar and the on-photo
              buttons, so both read on a bright photo. */}
          {hasHeroPhoto && (
            <LinearGradient
              testID="hero-scrim"
              pointerEvents="none"
              colors={[
                withOpacity("#000000", 0.32), // hardcoded: a photo scrim is black in both themes
                withOpacity("#000000", 0), // hardcoded: same scrim, faded out
              ]}
              style={[
                styles.heroScrim,
                { height: (props.heroTopInset ?? 0) + HERO_SCRIM_HEIGHT },
              ]}
            />
          )}
          {props.recipeId > 0 && (
            <View
              style={[
                styles.heroActions,
                { top: (props.heroTopInset ?? 0) + Spacing.xs },
              ]}
            >
              <RecipeActionBar
                variant="overlay"
                recipeId={props.recipeId}
                recipeType={props.recipeType}
                isFavourited={isFavourited}
                onSaveToCookbook={() => setPickerVisible(true)}
              />
            </View>
          )}
        </View>

        <View style={styles.content}>
          {/* 2. Title + Description */}
          <ThemedText type="h3" style={styles.title}>
            {props.title}
          </ThemedText>

          {/* 2. Facts line: time, difficulty, calories. Servings sit beside
              the Ingredients heading; with no ingredients they show here. */}
          <RecipeMetaChips
            style={styles.facts}
            timeDisplay={props.timeDisplay}
            difficulty={props.difficulty}
            servings={scaledIngredients.length > 0 ? null : props.servings}
            caloriesPerServing={props.nutrition?.calories}
          />

          {/* 2a. Checked attribute icons + universal allergen label —
              profile-independent, distinct from the personalized
              AllergenWarningBanner further down. */}
          <RecipeAttributeRow
            singleLineAllergens
            facts={{
              dietTags: props.dietTags,
              allergens: props.allergens,
              dietConflicts: props.dietConflicts,
              spiceLevel: props.spiceLevel,
              totalTimeMinutes: props.totalTimeMinutes,
            }}
          />

          {/* 2b. Remix lineage */}
          {props.remixedFromTitle && (
            <Pressable
              onPress={
                props.remixedFromId
                  ? () =>
                      navigation.navigate("FeaturedRecipeDetail", {
                        recipeId: props.remixedFromId!,
                        recipeType: "community",
                      })
                  : undefined
              }
              disabled={!props.remixedFromId}
              style={styles.lineageRow}
              accessibilityRole={props.remixedFromId ? "link" : "text"}
              accessibilityLabel={`Remixed from ${props.remixedFromTitle}`}
            >
              <Ionicons
                name="shuffle-outline"
                size={12}
                color={theme.textSecondary}
              />
              <ThemedText
                style={[
                  styles.lineageText,
                  {
                    color: props.remixedFromId
                      ? theme.link
                      : theme.textSecondary,
                  },
                ]}
                numberOfLines={1}
              >
                Remixed from {props.remixedFromTitle}
              </ThemedText>
            </Pressable>
          )}

          {props.description && (
            <View
              style={
                longDescription
                  ? styles.descriptionBlock
                  : styles.descriptionGap
              }
            >
              <ThemedText
                style={[styles.description, { color: theme.textSecondary }]}
                numberOfLines={
                  longDescription && !descriptionExpanded ? 2 : undefined
                }
              >
                {props.description}
              </ThemedText>
              {longDescription && (
                <Pressable
                  onPress={() => setDescriptionExpanded((v) => !v)}
                  hitSlop={12}
                  style={styles.descriptionToggle}
                  accessibilityRole="button"
                  accessibilityLabel={
                    descriptionExpanded
                      ? "Less, show less description"
                      : "More, show full description"
                  }
                  accessibilityState={{ expanded: descriptionExpanded }}
                >
                  <ThemedText
                    style={[
                      styles.descriptionToggleText,
                      { color: theme.link },
                    ]}
                  >
                    {descriptionExpanded ? "less" : "more"}
                  </ThemedText>
                </Pressable>
              )}
            </View>
          )}

          {/* 5. Diet Tags */}
          {displayedTags.length > 0 && <RecipeDietTags tags={displayedTags} />}

          {/* 7. Ingredients (conditional) */}
          {scaledIngredients.length > 0 && (
            <RecipeIngredientsList
              ingredients={scaledIngredients}
              allergenResult={allergenResult}
              allergenCheckFailed={allergenCheckFailed}
              onRetryAllergenCheck={() => {
                void refetchAllergenCheck();
              }}
              headerAccessory={
                <ServingStepperChip
                  servingCount={servingCount}
                  isAdjusted={isAdjusted}
                  onIncrement={increment}
                  onDecrement={decrement}
                  onSetServings={setServings}
                />
              }
            />
          )}

          {/* 7b. Nutrition (conditional) — below the ingredients, so the
              list shows on the first screen; calories are in the facts line. */}
          {props.nutrition && <NutritionCard nutrition={props.nutrition} />}
        </View>

        {/* 8. Food Facts (outside content padding — components handle own padding) */}
        <FoodFacts ingredientNames={ingredientNames} />

        {/* 9. Instructions — curated recipes get expandable steps, the hold
            hint and Tools Required */}
        <RecipeInstructions
          instructions={props.instructions ?? []}
          expandable={
            props.isCanonical
              ? {
                  details: props.instructionDetails,
                  expandedStep,
                  onToggleStep: handleStepLongPress,
                  showHint: !hasShownHint,
                }
              : undefined
          }
        >
          {/* Tools Required (curated only) */}
          {props.isCanonical && (props.toolsRequired?.length ?? 0) > 0 && (
            <View style={styles.toolsSection}>
              <ThemedText type="h4" style={styles.toolsSectionTitle}>
                Tools Required
              </ThemedText>
              {props.toolsRequired!.map((tool, i) => (
                <Pressable
                  key={i}
                  onPress={
                    tool.affiliateUrl
                      ? () => {
                          WebBrowser.openBrowserAsync(tool.affiliateUrl!).catch(
                            () => {
                              toast.error(
                                "Couldn't open link. Please try again.",
                              );
                            },
                          );
                        }
                      : undefined
                  }
                  style={styles.toolRow}
                  accessibilityRole={tool.affiliateUrl ? "link" : "text"}
                  accessibilityLabel={
                    tool.affiliateUrl ? `${tool.name}, tap to view` : tool.name
                  }
                >
                  <ThemedText style={styles.toolName}>{tool.name}</ThemedText>
                  {tool.affiliateUrl && (
                    <Feather
                      name="external-link"
                      size={14}
                      color={theme.textSecondary}
                    />
                  )}
                </Pressable>
              ))}
            </View>
          )}
        </RecipeInstructions>

        {/* 9b. Chef's Notes (curated only) */}
        {props.isCanonical &&
          ((props.chefTips?.length ?? 0) > 0 || props.cuisineOrigin) && (
            <View
              style={[
                styles.chefCard,
                { backgroundColor: theme.backgroundSecondary },
              ]}
              accessibilityRole="summary"
              accessibilityLabel="Chef's notes"
            >
              <ThemedText type="h4" style={styles.chefCardTitle}>
                {"Chef's Notes"}
              </ThemedText>
              {props.cuisineOrigin && (
                <ThemedText
                  style={[styles.cuisineOrigin, { color: theme.textSecondary }]}
                >
                  {props.cuisineOrigin}
                </ThemedText>
              )}
              {props.chefTips?.map((tip, i) => (
                <ThemedText key={i} style={styles.chefTip}>
                  {"•"} {tip}
                </ThemedText>
              ))}
            </View>
          )}

        {/* 9b2. After the steps: the screen's "I tried it" card */}
        {props.afterInstructions}

        {/* 9c. Community stats (public community recipes only — the
            component renders nothing unless the stats request succeeds,
            and the server 404s non-public recipes) */}
        {isCommunityRecipe && props.recipeId > 0 && (
          <RecipeCommunityStats
            recipeId={props.recipeId}
            recipeTitle={props.title}
            onRemix={handleRemixPress}
          />
        )}

        {/* 10. Ask Coach */}
        <AskCoachSection
          questions={recipeCoachQuestions}
          screenContext={recipeCoachContext}
          onCustomPress={(q) => {
            if (q.question === "__remix__") {
              handleRemixPress();
              return true;
            }
            return false;
          }}
        />
      </ScrollView>

      {/* Pinned bar: cook mode is one tap away at any scroll depth. */}
      {showCookBar && (
        <View
          onLayout={(event) =>
            setCookBarHeight(event.nativeEvent.layout.height)
          }
          style={[
            styles.cookBar,
            {
              paddingBottom: (props.bottomInset ?? 0) + Spacing.sm,
              backgroundColor: theme.backgroundRoot,
            },
          ]}
        >
          {/* Content fades out above the bar instead of a hard cut. */}
          <LinearGradient
            pointerEvents="none"
            colors={[
              withOpacity(theme.backgroundRoot, 0),
              theme.backgroundRoot,
            ]}
            style={styles.cookBarFade}
          />
          {canCook && (
            <PressableScale
              onPress={handleCookPress}
              style={[
                styles.cookButton,
                { backgroundColor: theme.accentSolid },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Start cooking"
              accessibilityHint={
                cooksInChat
                  ? "Shows the steps one at a time in the chat, with timers"
                  : "Shows the steps one at a time, read aloud, with timers"
              }
            >
              <Ionicons
                name="restaurant-outline"
                size={18}
                color={theme.buttonText}
              />
              <ThemedText
                style={[styles.cookButtonText, { color: theme.buttonText }]}
              >
                Start Cooking
              </ThemedText>
            </PressableScale>
          )}
          {canRemix && (
            <PressableScale
              onPress={handleRemixPress}
              style={[
                styles.remixButton,
                canCook ? null : styles.remixButtonAlone,
                { borderColor: theme.border },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Remix this recipe"
              accessibilityHint="Opens a guided flow to modify this recipe"
            >
              <Ionicons name="shuffle-outline" size={16} color={theme.text} />
              <ThemedText
                style={[styles.remixButtonText, { color: theme.text }]}
              >
                Remix
              </ThemedText>
            </PressableScale>
          )}
        </View>
      )}

      <CookbookPickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        recipeId={props.recipeId}
        recipeType={props.recipeType}
      />
      <UpgradeModal
        visible={showUpgrade}
        onClose={() => setShowUpgrade(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  heroImage: {
    width: "100%",
    height: HERO_IMAGE_HEIGHT,
  },
  // Tools Required (curated)
  toolsSection: {
    marginTop: Spacing.lg,
  },
  toolsSectionTitle: {
    marginBottom: Spacing.sm,
  },
  toolRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
  },
  toolName: {
    fontSize: 15,
  },
  // Chef's Notes (curated)
  chefCard: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
    padding: Spacing.md,
    borderRadius: 12,
  },
  chefCardTitle: {
    marginBottom: Spacing.sm,
  },
  cuisineOrigin: {
    fontSize: 13,
    opacity: 0.6,
    marginBottom: 6,
    fontStyle: "italic",
  },
  chefTip: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 4,
  },
  content: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
  },
  title: {
    marginBottom: Spacing.sm,
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
  },
  galleryFallback: {
    height: HERO_IMAGE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  heroScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  cookBarFade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -COOK_BAR_FADE_HEIGHT,
    height: COOK_BAR_FADE_HEIGHT,
  },
  heroActions: {
    position: "absolute",
    // Left of the screen's close button (12 + 36), one gap away; the row
    // pads its buttons by 4 for their hit slop, so both offsets give 4 back.
    right: Spacing.md + 36 + Spacing.xs,
  },
  facts: {
    marginBottom: Spacing.sm,
  },
  descriptionBlock: {},
  descriptionGap: {
    marginBottom: Spacing.md,
  },
  descriptionToggle: {
    alignSelf: "flex-start",
    // A 44pt target inside the block (slop outside a parent is clipped);
    // the extra height stands in for the block's bottom margin.
    minHeight: 44,
    minWidth: 44,
  },
  descriptionToggleText: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: FontFamily.medium,
  },
  cookBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  cookButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    minHeight: 48,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.full,
  },
  cookButtonText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  remixButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    minHeight: 48,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  remixButtonAlone: {
    flex: 1,
  },
  remixButtonText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  lineageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: Spacing.sm,
  },
  lineageText: {
    fontSize: 13,
    fontFamily: FontFamily.regular,
  },
});
