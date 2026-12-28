import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useEffectEvent,
} from "react";
import { Platform, AccessibilityInfo } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";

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
  submitFollowUp,
  confirmPhotoAnalysis,
  calculateTotals,
  lookupNutritionByPrep,
  type FoodItem,
  type PhotoAnalysisResponse,
} from "@/lib/photo-upload";
import { invalidateFoodLogQueries } from "@/lib/food-log-invalidation";
import { watchTopic } from "@/lib/jobs";
import { formatLogSuccess } from "@/lib/log-success";
import {
  canStillAsk,
  holdPhoto,
  photoTopic,
  retryPhoto,
  usePhotoJob,
} from "@/lib/photo-job";
import { ApiError, isDuplicateInFlight } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";
import { useToast } from "@/context/ToastContext";
import { logger } from "@/lib/logger";

type PhotoAnalysisScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "PhotoAnalysis"
>;

export function usePhotoAnalysis(imageUri: string, intent: PhotoIntent) {
  const navigation = useNavigation<PhotoAnalysisScreenNavigationProp>();
  const haptics = useHaptics();
  const toast = useToast();
  const queryClient = useQueryClient();
  const intentConfig = INTENT_CONFIG[intent];

  const [analysisResult, setAnalysisResult] =
    useState<PhotoAnalysisResponse | null>(null);
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [isConfirming, setIsConfirming] = useState(false);
  /** Why it couldn't be logged. */
  const [saveError, setSaveError] = useState<string | null>(null);

  // The reading goes on without this page. While it is in front, the page says
  // how it went, not the pill.
  useFocusEffect(
    useCallback(() => watchTopic(photoTopic(imageUri)), [imageUri]),
  );
  useEffect(() => holdPhoto(imageUri, intent), [imageUri, intent]);
  const job = usePhotoJob(imageUri);
  // Not what was read for another choice: this page's own reading starts just
  // after it opens.
  const photo = job?.intent === intent ? job : null;
  const isAnalyzing = !photo?.result && !photo?.error;
  const error = saveError ?? photo?.error ?? null;

  // Announce errors to iOS VoiceOver (Android uses accessibilityLiveRegion).
  // One that was there when the page opened, from its pill, waits: VoiceOver
  // moves to the new page first and would talk over it.
  const openedWithRef = useRef(error);
  useEffect(() => {
    if (!error || Platform.OS !== "ios") return;
    const say = () => {
      if (navigation.isFocused())
        AccessibilityInfo.announceForAccessibility(error);
    };
    if (error !== openedWithRef.current) return say();
    const timer = setTimeout(say, 500);
    return () => clearTimeout(timer);
  }, [error, navigation]);

  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpIndex, setFollowUpIndex] = useState(0);

  // Take over what was read, once: from here on the person changes it.
  const read = photo?.result ?? null;
  const [taken, setTaken] = useState<PhotoAnalysisResponse | null>(null);
  if (read && read !== taken) {
    setTaken(read);
    setAnalysisResult(read);
    setFoods(read.foods);
    // Questions if the confidence is low (only for log/calories), while the
    // server can still use the answers.
    setShowFollowUp(
      intentConfig.needsNutrition &&
        read.needsFollowUp &&
        read.followUpQuestions.length > 0 &&
        canStillAsk(photo),
    );
  }

  // Felt when it lands in front of the person. One that was ready before the
  // page opened was felt with its pill.
  const landed = useEffectEvent(() => {
    if (!navigation.isFocused()) return;
    haptics.notification(
      read
        ? getConfidenceHapticType(getConfidenceTier(read.overallConfidence))
        : Haptics.NotificationFeedbackType.Error,
    );
  });
  const wasReadingRef = useRef(false);
  useEffect(() => {
    if (wasReadingRef.current && !isAnalyzing) landed();
    wasReadingRef.current = isAnalyzing;
  }, [isAnalyzing]);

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

  useEffect(
    () => () => {
      if (beverageTimerRef.current) clearTimeout(beverageTimerRef.current);
    },
    [],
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
    // Without a session, or once the server has forgotten it, refinement is
    // impossible: skip the follow-up flow rather than ask for it.
    if (!analysisResult?.sessionId || !canStillAsk(photo)) {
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
      setSaveError("Analysis session expired. Please retake the photo.");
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

    setSaveError(null);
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
      setSaveError(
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

  /** Try again: what failed, not everything before it. */
  const handleRetry = () => {
    if (photo?.error && !photo.retake) retryPhoto(imageUri);
    else if (saveError && analysisResult?.sessionId) void handleLogSelected();
    else navigation.goBack();
  };

  const handleDone = () => {
    haptics.notification(Haptics.NotificationFeedbackType.Success);
    navigation.goBack();
  };

  const handleGenerateRecipe = () => {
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
    handleRetry,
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
