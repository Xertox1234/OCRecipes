import React, { useState, useCallback, useEffect, useMemo } from "react";
import {
  StyleSheet,
  View,
  FlatList,
  Pressable,
  Alert,
  ActivityIndicator,
  AccessibilityInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";

import { ThemedText } from "@/components/ThemedText";
import { useConfirmationModal } from "@/components/ConfirmationModal";
import { ThemedView } from "@/components/ThemedView";
import { Card } from "@/components/Card";
import { useTheme } from "@/hooks/useTheme";
import { useDelayedLoadingAnnouncement } from "@/hooks/useDelayedLoadingAnnouncement";
import {
  getNutritionAnnouncement,
  logConfirmMessage,
  incompleteNutritionNote,
} from "./CookSessionReviewScreen-utils";
import { useHaptics } from "@/hooks/useHaptics";
import { useToast } from "@/context/ToastContext";
import { usePremiumContext } from "@/context/PremiumContext";
import {
  getConfidenceTier,
  getConfidenceColor,
  getConfidenceLabel,
} from "@/lib/confidence";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import {
  PREPARATION_OPTIONS,
  type FoodCategory,
} from "@shared/constants/preparation";
import {
  useCookSessionQuery,
  useEditIngredient,
  useDeleteIngredient,
  useCookNutrition,
  useLogCookSession,
  useCookRecipe,
  useCookSubstitutions,
} from "@/hooks/useCookSession";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type {
  CookingSessionIngredient,
  CookSessionNutritionSummary,
} from "@shared/types/cook-session";
import { isDuplicateInFlight } from "@/lib/api-error";

export default function CookSessionReviewScreen() {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const toast = useToast();
  const { confirm, ConfirmationModal, behindContentA11yProps, isOpen } =
    useConfirmationModal();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "CookSessionReview">>();
  const { features } = usePremiumContext();

  // The navigator renders the header as a sibling `behindContentA11yProps`
  // can't reach — hide its default back button while the sheet is presented
  // so TalkBack/VoiceOver can't swipe past the sheet to it. See
  // todos/archive/P2-2026-09-05-confirmation-sheet-lacks-android-talkback-focus-trap.md.
  useEffect(() => {
    navigation.setOptions({ headerBackVisible: !isOpen });
  }, [isOpen, navigation]);

  const { sessionId } = route.params;
  const { data: session } = useCookSessionQuery(sessionId);

  const [nutrition, setNutrition] =
    useState<CookSessionNutritionSummary | null>(null);
  const [isLoadingNutrition, setIsLoadingNutrition] = useState(false);
  const [nutritionError, setNutritionError] = useState(false);

  const editIngredient = useEditIngredient(sessionId);
  const deleteIngredient = useDeleteIngredient(sessionId);
  const nutritionMutation = useCookNutrition(sessionId);
  const logSession = useLogCookSession(sessionId);
  const recipeMutation = useCookRecipe(sessionId);
  const substitutionsMutation = useCookSubstitutions(sessionId);

  const ingredients = useMemo(
    () => session?.ingredients ?? [],
    [session?.ingredients],
  );

  const { mutateAsync: fetchNutritionAsync } = nutritionMutation;
  // "Calculating nutrition..." footer text has no live region; speak it.
  useDelayedLoadingAnnouncement(isLoadingNutrition);

  const fetchNutrition = useCallback(() => {
    setNutritionError(false);
    setIsLoadingNutrition(true);
    fetchNutritionAsync({})
      .then((data) => {
        setNutrition(data);
        AccessibilityInfo.announceForAccessibility(
          getNutritionAnnouncement(data.total, "calculated"),
        );
      })
      .catch(() => {
        setNutritionError(true);
        AccessibilityInfo.announceForAccessibility(
          "Unable to calculate nutrition.",
        );
      })
      .finally(() => {
        setIsLoadingNutrition(false);
      });
  }, [fetchNutritionAsync]);

  // Fetch nutrition on mount and when ingredients change
  useEffect(() => {
    if (ingredients.length > 0 && sessionId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- starts the nutrition request when ingredients change; the setStates are its loading/error flags
      fetchNutrition();
    }
    // Only re-fetch when ingredients change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingredients.length, sessionId]);

  const handleDelete = useCallback(
    (ingredientId: string, name: string) => {
      confirm({
        title: "Remove Ingredient",
        message: `Remove ${name}?`,
        confirmLabel: "Remove",
        destructive: true,
        onConfirm: () => {
          void (async () => {
            await deleteIngredient.mutateAsync(ingredientId);
            AccessibilityInfo.announceForAccessibility(`${name} removed`);
          })();
        },
      });
    },
    [confirm, deleteIngredient],
  );

  const handlePreparationChange = useCallback(
    async (ingredientId: string, method: string) => {
      await editIngredient.mutateAsync({
        ingredientId,
        updates: { preparationMethod: method },
      });
      // Re-fetch nutrition
      const data = await nutritionMutation.mutateAsync({});
      setNutrition(data);
      AccessibilityInfo.announceForAccessibility(
        getNutritionAnnouncement(data.total, "updated"),
      );
    },
    [editIngredient, nutritionMutation],
  );

  const submitLog = useCallback(
    async (confirmMissedLookups: boolean) => {
      try {
        AccessibilityInfo.announceForAccessibility("Logging meal");
        await logSession.mutateAsync(
          confirmMissedLookups ? { confirmMissedLookups: true } : {},
        );
        haptics.notification(Haptics.NotificationFeedbackType.Success);
        AccessibilityInfo.announceForAccessibility("Meal logged successfully");
        navigation.popTo("Main");
      } catch (err) {
        // A double tap's second log: the first is still saving and owns the
        // result. A real refusal (e.g. incomplete nutrition) still toasts.
        if (isDuplicateInFlight(err)) return;
        toast.error("Failed to log meal. Please try again.");
      }
    },
    [logSession, haptics, toast, navigation],
  );

  const handleLogMeal = useCallback(() => {
    // Missed lookups count as 0 and units with no weight as 100 g: ask first.
    const message = nutrition ? logConfirmMessage(nutrition) : null;
    if (!message) {
      void submitLog(false);
      return;
    }
    confirm({
      title: "Incomplete nutrition data",
      message,
      confirmLabel: "Log anyway",
      onConfirm: () => {
        void submitLog(true);
      },
    });
  }, [nutrition, confirm, submitLog]);

  const handleGenerateRecipe = useCallback(async () => {
    try {
      AccessibilityInfo.announceForAccessibility("Generating recipe");
      const recipe = await recipeMutation.mutateAsync();
      Alert.alert(recipe.title, recipe.description);
    } catch {
      toast.error("Failed to generate recipe. Please try again.");
    }
  }, [recipeMutation, toast]);

  const handleSubstitutions = useCallback(async () => {
    try {
      AccessibilityInfo.announceForAccessibility("Finding substitutions");
      const result = await substitutionsMutation.mutateAsync({});
      navigation.replace("SubstitutionResult", {
        sessionId,
        result,
        ingredients,
      });
    } catch {
      toast.error("Failed to get substitutions. Please try again.");
    }
  }, [substitutionsMutation, toast, navigation, sessionId, ingredients]);

  const renderIngredient = ({ item }: { item: CookingSessionIngredient }) => {
    const prepOptions =
      PREPARATION_OPTIONS[item.category as FoodCategory] ??
      PREPARATION_OPTIONS.other;
    const confidenceTier = getConfidenceTier(item.confidence);
    const confidenceColor = getConfidenceColor(theme, confidenceTier);
    const confidenceLabel = getConfidenceLabel(confidenceTier);

    return (
      <Card style={styles.ingredientCard}>
        <View style={styles.ingredientRow}>
          <View style={styles.ingredientInfo}>
            <ThemedText type="body" style={{ fontFamily: FontFamily.semiBold }}>
              {item.name}
            </ThemedText>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {item.quantity} {item.unit}
            </ThemedText>
            <View style={styles.confidenceRow}>
              <View
                style={[
                  styles.confidenceDot,
                  { backgroundColor: confidenceColor },
                ]}
              />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                {confidenceLabel} confidence
              </ThemedText>
            </View>
          </View>

          {/* Preparation method picker */}
          <View style={styles.prepContainer}>
            <ScrollablePrepPicker
              options={prepOptions}
              selected={item.preparationMethod ?? "As Served"}
              onSelect={(method) => handlePreparationChange(item.id, method)}
              theme={theme}
            />
          </View>

          {/* Delete button */}
          <Pressable
            onPress={() => handleDelete(item.id, item.name)}
            style={styles.deleteButton}
            accessibilityLabel={`Remove ${item.name}`}
            accessibilityRole="button"
          >
            <Feather name="trash-2" size={18} color={theme.error} />
          </Pressable>
        </View>
      </Card>
    );
  };

  const isActionLoading =
    logSession.isPending ||
    recipeMutation.isPending ||
    substitutionsMutation.isPending;

  return (
    <ThemedView style={styles.container} accessibilityViewIsModal={true}>
      <FlatList
        {...FLATLIST_DEFAULTS}
        {...behindContentA11yProps}
        data={ingredients}
        keyExtractor={(item) => item.id}
        renderItem={renderIngredient}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + 200 },
        ]}
        ListHeaderComponent={
          <View style={styles.header}>
            <ThemedText type="h2">
              {ingredients.length} Ingredient
              {ingredients.length !== 1 ? "s" : ""}
            </ThemedText>
          </View>
        }
        ListFooterComponent={
          nutrition ? (
            <NutritionSummaryCard nutrition={nutrition} theme={theme} />
          ) : isLoadingNutrition ? (
            <View style={styles.nutritionLoading}>
              <ActivityIndicator size="small" color={theme.success} />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Calculating nutrition...
              </ThemedText>
            </View>
          ) : nutritionError ? (
            <View style={styles.nutritionError}>
              <ThemedText type="small" style={{ color: theme.error }}>
                Unable to calculate nutrition.
              </ThemedText>
              <Pressable
                onPress={fetchNutrition}
                style={styles.nutritionRetry}
                accessibilityRole="button"
                accessibilityLabel="Retry nutrition calculation"
              >
                <Feather
                  name="refresh-cw"
                  size={14}
                  color={theme.link}
                  accessible={false}
                />
                <ThemedText
                  type="small"
                  style={{ color: theme.link, fontFamily: FontFamily.semiBold }}
                >
                  Retry
                </ThemedText>
              </Pressable>
            </View>
          ) : undefined
        }
      />

      {/* Action Hub */}
      <View
        style={[
          styles.actionHub,
          {
            paddingBottom: insets.bottom + Spacing.md,
            backgroundColor: theme.backgroundDefault,
            borderTopColor: withOpacity(theme.border, 0.3),
          },
        ]}
        {...behindContentA11yProps}
      >
        <Pressable
          style={[styles.actionButton, { backgroundColor: theme.successSolid }]}
          onPress={handleLogMeal}
          // Not before the summary loads: it is what names missed ingredients.
          disabled={isActionLoading || ingredients.length === 0 || !nutrition}
          accessibilityLabel="Log meal"
          accessibilityRole="button"
        >
          {logSession.isPending ? (
            <ActivityIndicator size="small" color={theme.buttonText} />
          ) : (
            <>
              <Feather name="check-circle" size={20} color={theme.buttonText} />
              <ThemedText type="body" style={styles.actionText}>
                Log Meal
              </ThemedText>
            </>
          )}
        </Pressable>

        <View style={styles.secondaryActions}>
          <Pressable
            style={[
              styles.secondaryButton,
              { borderColor: theme.border },
              !features.recipeGeneration && { opacity: 0.5 },
            ]}
            onPress={handleGenerateRecipe}
            disabled={
              isActionLoading ||
              !features.recipeGeneration ||
              ingredients.length === 0
            }
            accessibilityLabel={
              features.recipeGeneration
                ? "Generate recipe"
                : "Generate recipe (premium)"
            }
            accessibilityRole="button"
          >
            {recipeMutation.isPending ? (
              <ActivityIndicator size="small" color={theme.link} />
            ) : (
              <>
                <Feather name="book-open" size={18} color={theme.link} />
                <ThemedText
                  type="small"
                  style={{ color: theme.link, fontFamily: FontFamily.semiBold }}
                >
                  Recipe
                </ThemedText>
              </>
            )}
          </Pressable>

          <Pressable
            style={[styles.secondaryButton, { borderColor: theme.border }]}
            onPress={handleSubstitutions}
            disabled={isActionLoading || ingredients.length === 0}
            accessibilityLabel="Get substitution suggestions"
            accessibilityRole="button"
          >
            {substitutionsMutation.isPending ? (
              <ActivityIndicator size="small" color={theme.link} />
            ) : (
              <>
                <Feather name="repeat" size={18} color={theme.link} />
                <ThemedText
                  type="small"
                  style={{ color: theme.link, fontFamily: FontFamily.semiBold }}
                >
                  Substitutes
                </ThemedText>
              </>
            )}
          </Pressable>
        </View>
      </View>
      <ConfirmationModal />
    </ThemedView>
  );
}

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

function ScrollablePrepPicker({
  options,
  selected,
  onSelect,
  theme,
}: {
  options: string[];
  selected: string;
  onSelect: (method: string) => void;
  theme: ReturnType<typeof useTheme>["theme"];
}) {
  return (
    <View style={styles.prepPicker}>
      {options.slice(0, 3).map((option) => (
        <Pressable
          key={option}
          onPress={() => onSelect(option)}
          style={[
            styles.prepChip,
            {
              backgroundColor:
                selected === option
                  ? withOpacity(theme.success, 0.15)
                  : withOpacity(theme.border, 0.3),
            },
          ]}
          accessibilityLabel={`${option} preparation`}
          accessibilityState={{ selected: selected === option }}
        >
          <ThemedText
            type="small"
            style={{
              color: selected === option ? theme.success : theme.textSecondary,
              fontFamily:
                selected === option ? FontFamily.semiBold : FontFamily.regular,
            }}
          >
            {option}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

function NutritionSummaryCard({
  nutrition,
  theme,
}: {
  nutrition: CookSessionNutritionSummary;
  theme: ReturnType<typeof useTheme>["theme"];
}) {
  const incompleteNote = incompleteNutritionNote(nutrition);
  return (
    <Card
      style={styles.nutritionCard}
      accessibilityLabel={`Total nutrition: ${nutrition.total.calories} calories, ${nutrition.total.protein}g protein, ${nutrition.total.carbs}g carbs, ${nutrition.total.fat}g fat`}
    >
      <ThemedText
        type="body"
        style={{ fontFamily: FontFamily.bold, marginBottom: Spacing.md }}
      >
        Nutrition Summary
      </ThemedText>

      <View style={styles.macroRow}>
        <MacroItem
          label="Calories"
          value={`${nutrition.total.calories}`}
          color={theme.warning}
        />
        <MacroItem
          label="Protein"
          value={`${nutrition.total.protein}g`}
          color={theme.success}
        />
        <MacroItem
          label="Carbs"
          value={`${nutrition.total.carbs}g`}
          color={theme.link}
        />
        <MacroItem
          label="Fat"
          value={`${nutrition.total.fat}g`}
          color={theme.error}
        />
      </View>

      <View style={styles.microRow}>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          Fiber: {nutrition.total.fiber}g • Sugar: {nutrition.total.sugar}g •
          Sodium: {nutrition.total.sodium}mg
        </ThemedText>
      </View>

      {incompleteNote ? (
        <ThemedText
          type="small"
          style={{ color: theme.error, marginTop: Spacing.sm }}
        >
          {incompleteNote}
        </ThemedText>
      ) : null}
    </Card>
  );
}

function MacroItem({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <View style={styles.macroItem}>
      <ThemedText
        type="h2"
        style={{ color, fontSize: 20, fontFamily: FontFamily.bold }}
      >
        {value}
      </ThemedText>
      <ThemedText type="small" style={{ color, opacity: 0.8 }}>
        {label}
      </ThemedText>
    </View>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  header: {
    marginBottom: Spacing.sm,
  },
  ingredientCard: {
    padding: Spacing.md,
  },
  ingredientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  ingredientInfo: {
    flex: 1,
    gap: 2,
  },
  confidenceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  confidenceDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  prepContainer: {
    maxWidth: 160,
  },
  prepPicker: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
  },
  prepChip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: BorderRadius.xs,
  },
  deleteButton: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  nutritionCard: {
    padding: Spacing.lg,
    marginTop: Spacing.md,
  },
  macroRow: {
    flexDirection: "row",
    justifyContent: "space-around",
  },
  macroItem: {
    alignItems: "center",
    gap: 2,
  },
  microRow: {
    marginTop: Spacing.md,
    alignItems: "center",
  },
  nutritionLoading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  nutritionError: {
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  nutritionRetry: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    minHeight: 44,
  },
  actionHub: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: Spacing.lg,
    borderTopWidth: 1,
    gap: Spacing.md,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  actionText: {
    color: "#FFFFFF", // hardcoded
    fontFamily: FontFamily.bold,
  },
  secondaryActions: {
    flexDirection: "row",
    gap: Spacing.md,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
});
