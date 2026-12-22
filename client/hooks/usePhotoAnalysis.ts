import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Platform, AccessibilityInfo } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { deleteAsync } from "expo-file-system/legacy";

import { useHaptics } from "@/hooks/useHaptics";
import { getConfidenceTier, getConfidenceHapticType } from "@/lib/confidence";
import {
  INTENT_CONFIG,
  prepLookupName,
  type PhotoIntent,
} from "@shared/constants/preparation";
import { useBeverageSheet } from "@/hooks/useBeverageSheet";
import { formatBeverageConfirmation } from "@/components/beverage-picker-utils";
import type { BeverageSize } from "@shared/constants/beverages";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import {
  uploadPhotoForAnalysis,
  submitFollowUp,
  confirmPhotoAnalysis,
  calculateTotals,
  lookupNutritionByPrep,
  type FoodItem,
  type PhotoAnalysisResponse,
} from "@/lib/photo-upload";
import { invalidateFoodLogQueries } from "@/lib/food-log-invalidation";
import { formatLogSuccess } from "@/lib/log-success";
import { ApiError, isDuplicateInFlight } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";
import { useToast } from "@/context/ToastContext";
import { logger } from "@/lib/logger";

type PhotoAnalysisScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "PhotoAnalysis"
>;

/**
 * User-safe copy for a failed analysis. Never err.message: uploadPhotoForAnalysis
 * throws "Upload failed: <status>", "Invalid response from server", "Not
 * authenticated" and native/network text. Branches on the codes
 * /api/photos/analyze emits; the two session-limit codes are string literals
 * from server/storage/sessions.ts, not ErrorCode members.
 */
function analysisErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case ErrorCode.LIMIT_REACHED:
        return "You've reached today's scan limit. Try again tomorrow, or upgrade for unlimited scans.";
      case ErrorCode.RATE_LIMITED:
        return "Too many requests. Please wait a moment and try again.";
      case ErrorCode.IMAGE_TOO_LARGE:
        return "This photo is too large to analyze. Please try another.";
      case "SESSION_LIMIT_REACHED":
      case "USER_SESSION_LIMIT":
        return "Too many scans in progress. Please wait a moment and try again.";
    }
  }
  return "Couldn't analyze this photo. Please try again.";
}

export function usePhotoAnalysis(imageUri: string, intent: PhotoIntent) {
  const navigation = useNavigation<PhotoAnalysisScreenNavigationProp>();
  const haptics = useHaptics();
  const toast = useToast();
  const queryClient = useQueryClient();
  const intentConfig = INTENT_CONFIG[intent];

  const [analysisResult, setAnalysisResult] =
    useState<PhotoAnalysisResponse | null>(null);
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(true);
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Announce errors to iOS VoiceOver (Android uses accessibilityLiveRegion)
  useEffect(() => {
    if (error && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(error);
    }
  }, [error]);

  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpIndex, setFollowUpIndex] = useState(0);

  // Track which items are selected for logging
  const [selectedItems, setSelectedItems] = useState<Set<number>>(new Set());

  // Preparation methods per food item (index → method string)
  const [prepMethods, setPrepMethods] = useState<Record<number, string>>({});
  const [prepLoading, setPrepLoading] = useState<Record<number, boolean>>({});
  // Number of the latest pick per food, so a slow lookup can't overwrite a newer
  // one. Not the method: picking Fried, Grilled, Fried makes two "Fried" lookups.
  const latestPrepRef = useRef<Record<number, number>>({});
  // A selected food still shows its old prep's numbers: don't log it yet.
  const isPrepPending = [...selectedItems].some((i) => prepLoading[i]);

  // The Log button goes busy from a tap elsewhere, and no live region says so.
  useEffect(() => {
    if (isPrepPending) {
      AccessibilityInfo.announceForAccessibility("Updating nutrition");
    }
  }, [isPrepPending]);

  // Recipe modal visibility
  const [showRecipeModal, setShowRecipeModal] = useState(false);

  // Beverage follow-up
  const [beverageConfirmation, setBeverageConfirmation] = useState<
    string | null
  >(null);
  const beverageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { open: openBeverageSheet, BeverageSheet } = useBeverageSheet();

  const handleBeverageLogged = useCallback(
    (name: string, size: BeverageSize) => {
      const msg = formatBeverageConfirmation(name, size);
      setBeverageConfirmation(msg);
      // Clear after 3 seconds
      if (beverageTimerRef.current) clearTimeout(beverageTimerRef.current);
      beverageTimerRef.current = setTimeout(
        () => setBeverageConfirmation(null),
        3000,
      );
    },
    [],
  );

  // Announce beverage confirmation to iOS VoiceOver
  // (accessibilityLiveRegion is Android-only, so pair with announceForAccessibility)
  useEffect(() => {
    if (beverageConfirmation && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(beverageConfirmation);
    }
  }, [beverageConfirmation]);

  // Refs for synchronous checks (from institutional learning: stale-closure-callback-refs)
  const isUploadingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const isAbortError = (err: unknown) =>
    err instanceof Error && err.name === "AbortError";

  // Memory cleanup on unmount (from institutional learning: useeffect-cleanup-memory-leak)
  useFocusEffect(
    useCallback(() => {
      return () => {
        // Abort any in-flight requests
        abortControllerRef.current?.abort();

        // Clear beverage confirmation timer
        if (beverageTimerRef.current) clearTimeout(beverageTimerRef.current);

        // Clean up image URI to free memory
        if (imageUri) {
          deleteAsync(imageUri, { idempotent: true }).catch(() => {
            // Ignore cleanup errors
          });
        }
      };
    }, [imageUri]),
  );

  // Initialize all items as selected when foods array populates.
  // Intentionally keyed on foods.length, not foods: avoids resetting the user's
  // selections/prep edits when food names change. Adjusted during render
  // (React's "store the previous value" pattern) rather than in an effect;
  // `foods` starts empty, so seeding the previous length with 0 matches the
  // old effect's mount run.
  const [prevFoodsLength, setPrevFoodsLength] = useState(0);
  if (prevFoodsLength !== foods.length) {
    setPrevFoodsLength(foods.length);
    if (foods.length > 0) {
      setSelectedItems(new Set(foods.map((_, i) => i)));
      // Initialize prep methods to "As Served" for each food
      const initialPrep: Record<number, string> = {};
      foods.forEach((_, i) => {
        initialPrep[i] = "As Served";
      });
      setPrepMethods(initialPrep);
    }
  }

  // Upload and analyze photo
  useEffect(() => {
    const abortController = new AbortController();

    const analyzePhoto = async () => {
      if (isUploadingRef.current) return;
      abortControllerRef.current = abortController;
      isUploadingRef.current = true;

      try {
        const result = await uploadPhotoForAnalysis(
          imageUri,
          intent,
          abortController.signal,
        );
        if (abortController.signal.aborted) return;

        setAnalysisResult(result);
        setFoods(result.foods);

        // Show follow-up questions if confidence is low (only for log/calories)
        if (
          intentConfig.needsNutrition &&
          result.needsFollowUp &&
          result.followUpQuestions.length > 0
        ) {
          setShowFollowUp(true);
        }

        haptics.notification(
          getConfidenceHapticType(getConfidenceTier(result.overallConfidence)),
        );
      } catch (err) {
        if (abortController.signal.aborted || isAbortError(err)) return;
        setError(analysisErrorMessage(err));
        haptics.notification(Haptics.NotificationFeedbackType.Error);
      } finally {
        if (abortControllerRef.current === abortController) {
          isUploadingRef.current = false;
          abortControllerRef.current = null;
        }
        // Always clear the spinner: useFocusEffect's cleanup aborts on blur but
        // the main effect's deps are stable, so it never re-runs on refocus —
        // a guarded clear would strand the spinner. Harmless no-op if unmounted.
        setIsAnalyzing(false);
      }
    };

    void analyzePhoto();
    return () => {
      abortController.abort();
      if (abortControllerRef.current === abortController) {
        isUploadingRef.current = false;
        abortControllerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot analysis on mount; haptics object is unstable (new ref each render), intentConfig derived from intent
  }, [imageUri, intent]);

  const handleEditFood = (
    index: number,
    field: "name" | "quantity",
    value: string,
  ) => {
    setFoods((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      // The lookup name describes the food the analysis saw, not a renamed one.
      // The card's Save sends the name even when only the quantity changed.
      if (field === "name" && value !== prev[index].name) {
        delete updated[index].lookupName;
      }
      return updated;
    });
  };

  const toggleItemSelection = (index: number) => {
    haptics.selection();
    setSelectedItems((prev) => {
      const updated = new Set(prev);
      if (updated.has(index)) {
        updated.delete(index);
      } else {
        updated.add(index);
      }
      return updated;
    });
  };

  const handlePrepMethodChange = useCallback(
    async (index: number, method: string) => {
      setPrepMethods((prev) => ({ ...prev, [index]: method }));
      const pick = (latestPrepRef.current[index] ?? 0) + 1;
      latestPrepRef.current[index] = pick;

      const isLatest = () => latestPrepRef.current[index] === pick;
      const analyzed = analysisResult?.foods[index]?.nutrition ?? null;
      const finish = (nutrition: FoodItem["nutrition"]) => {
        if (!isLatest()) return;
        setFoods((prev) => {
          const updated = [...prev];
          updated[index] = { ...updated[index], nutrition };
          return updated;
        });
        setPrepLoading((prev) => ({ ...prev, [index]: false }));
      };

      const food = foods[index];
      if (!food) return;

      // "As Served" means use the original nutrition — no re-lookup needed
      if (method === "As Served") {
        finish(analyzed);
        return;
      }

      setPrepLoading((prev) => ({ ...prev, [index]: true }));
      try {
        const nutrition = await lookupNutritionByPrep(
          prepLookupName(food, method),
          { quantity: food.quantity, grams: food.grams },
        );
        // On a miss, never keep the numbers of the method picked before.
        finish(nutrition ?? analyzed);
      } catch (err) {
        // Same on an error, but report it (R48).
        logger.error("Prep-method lookup failed", err);
        finish(analyzed);
      }
    },
    [foods, analysisResult],
  );

  const handleFollowUpAnswer = async (question: string, answer: string) => {
    // No session id means refinement is impossible — skip the follow-up flow
    // rather than ship a null session into the request.
    if (!analysisResult?.sessionId) {
      setShowFollowUp(false);
      return;
    }

    try {
      const refined = await submitFollowUp(
        analysisResult.sessionId,
        question,
        answer,
      );
      setAnalysisResult(refined);
      setFoods(refined.foods);

      if (followUpIndex < (analysisResult.followUpQuestions.length || 0) - 1) {
        setFollowUpIndex((prev) => prev + 1);
      } else {
        setShowFollowUp(false);
      }
    } catch (err) {
      // Continue without refinement, but report it (R48).
      logger.error("Photo follow-up refinement failed", err);
      setShowFollowUp(false);
    }
  };

  const handleSkipFollowUp = () => {
    if (!analysisResult) return;

    if (followUpIndex < (analysisResult.followUpQuestions.length || 0) - 1) {
      setFollowUpIndex((prev) => prev + 1);
    } else {
      setShowFollowUp(false);
    }
  };

  const handleLogSelected = async () => {
    if (!analysisResult || selectedItems.size === 0 || isPrepPending) return;
    if (!analysisResult.sessionId) {
      setError("Analysis session expired. Please retake the photo.");
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      return;
    }
    const sessionId = analysisResult.sessionId;

    // Filter to only selected items
    const selectedFoods = foods.filter((_, index) => selectedItems.has(index));

    // Build preparation methods array from selected items
    const preparationMethodsArr = selectedFoods
      .map((food) => {
        const originalIndex = foods.indexOf(food);
        const method = prepMethods[originalIndex] || "As Served";
        return { name: food.name, method };
      })
      .filter((pm) => pm.method !== "As Served");

    setIsConfirming(true);
    let duplicate = false;
    try {
      await confirmPhotoAnalysis({
        sessionId,
        foods: selectedFoods.map((f) => ({
          name: f.name,
          quantity: f.quantity,
          calories: f.nutrition?.calories || 0,
          protein: f.nutrition?.protein || 0,
          carbs: f.nutrition?.carbs || 0,
          fat: f.nutrition?.fat || 0,
        })),
        preparationMethods:
          preparationMethodsArr.length > 0 ? preparationMethodsArr : undefined,
        analysisIntent: intent,
      });

      invalidateFoodLogQueries(queryClient);

      // `totals` sums the same per-food calories sent above, which the server
      // logs as one item. The toast fires the Success haptic itself.
      toast.success(formatLogSuccess(totals.calories));
      navigation.goBack();
    } catch (err) {
      // A double tap's second confirm: the first is still saving and owns
      // the result (and the button state), so show nothing here.
      if (isDuplicateInFlight(err)) {
        duplicate = true;
        return;
      }
      // Never surface err.message — it can carry raw server or network text.
      // /api/photos/confirm emits RATE_LIMITED (crudRateLimit); everything
      // else (validation, storage, network, missing token) is generic.
      setError(
        err instanceof ApiError && err.code === ErrorCode.RATE_LIMITED
          ? "Too many requests. Please wait a moment and try again."
          : "Couldn't save this meal. Please try again.",
      );
      haptics.notification(Haptics.NotificationFeedbackType.Error);
    } finally {
      // The first request still owns the button state.
      if (!duplicate) setIsConfirming(false);
    }
  };

  const handleDone = () => {
    haptics.notification(Haptics.NotificationFeedbackType.Success);
    navigation.goBack();
  };

  const handleGenerateRecipe = () => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
    setShowRecipeModal(true);
  };

  // Calculate totals for only selected items (memoized to avoid recalculation on every render)
  const { selectedFoods, totals } = useMemo(() => {
    const selected = foods.filter((_, index) => selectedItems.has(index));
    return {
      selectedFoods: selected,
      totals: calculateTotals(selected),
    };
  }, [foods, selectedItems]);

  const showNutrition = intent === "log" || intent === "calories";
  const showLogButton = intent === "log";
  const showPrepPicker = intent === "log";

  // Loading text varies by intent
  const loadingText =
    intent === "identify"
      ? "Identifying foods..."
      : intent === "recipe"
        ? "Identifying ingredients..."
        : "Analyzing your meal...";

  return {
    analysisResult,
    foods,
    isAnalyzing,
    isConfirming,
    error,
    showFollowUp,
    followUpIndex,
    selectedItems,
    prepMethods,
    prepLoading,
    isPrepPending,
    showRecipeModal,
    setShowRecipeModal,
    beverageConfirmation,
    openBeverageSheet,
    BeverageSheet,
    handleBeverageLogged,
    handleEditFood,
    toggleItemSelection,
    handlePrepMethodChange,
    handleFollowUpAnswer,
    handleSkipFollowUp,
    handleLogSelected,
    handleDone,
    handleGenerateRecipe,
    selectedFoods,
    totals,
    showNutrition,
    showLogButton,
    showPrepPicker,
    loadingText,
    haptics,
  };
}
