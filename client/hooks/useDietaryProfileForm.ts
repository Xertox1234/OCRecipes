import { useState, useEffect, useRef } from "react";
import { useNavigation } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";

import { useToast } from "@/context/ToastContext";
import { logger } from "@/lib/logger";
import { useHaptics } from "@/hooks/useHaptics";
import { apiRequest } from "@/lib/query-client";
import { QUERY_KEYS, RECIPE_SEARCH_KEYS } from "@/lib/query-keys";
import { dietaryProfileQueryOptions } from "@/hooks/useDietaryProfile";
import { needsHealthConsent } from "@/lib/health-consent";
import { missingSeverityMessage } from "@/constants/dietary-options";
import {
  isPrimaryGoal,
  isActivityLevel,
  type PrimaryGoal,
  type ActivityLevel,
} from "@shared/types/user-goals";

interface Allergy {
  name: string;
  severity: "mild" | "moderate" | "severe";
}

export function useDietaryProfileForm(
  options: {
    /** An allergen the Coach offered to add: open its severity choice once. */
    addAllergen?: string;
  } = {},
) {
  const { addAllergen } = options;
  const navigation = useNavigation();
  const haptics = useHaptics();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [isSaving, setIsSaving] = useState(false);
  const [selectedAllergen, setSelectedAllergen] = useState<string | null>(null);
  // The Coach hand-off opens the severity choice only on the first hydration,
  // never again after a refetch.
  const handedInApplied = useRef(false);

  // Form state
  const [allergies, setAllergies] = useState<Allergy[]>([]);
  const [healthConditions, setHealthConditions] = useState<string[]>([]);
  const [dietType, setDietType] = useState<string | null>(null);
  const [primaryGoal, setPrimaryGoal] = useState<PrimaryGoal | null>(null);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel | null>(
    null,
  );
  const [foodDislikes, setFoodDislikes] = useState<string[]>([]);
  const [cuisinePreferences, setCuisinePreferences] = useState<string[]>([]);
  const [cookingSkillLevel, setCookingSkillLevel] = useState<string | null>(
    null,
  );
  const [cookingTimeAvailable, setCookingTimeAvailable] = useState<
    string | null
  >(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Bumped on each refused save, never on a server error (InlineError shakes).
  const [saveShakeKey, setSaveShakeKey] = useState(0);

  const {
    data: profile,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery(dietaryProfileQueryOptions);

  // Initialize form state from fetched profile
  useEffect(() => {
    if (profile) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrates the editable form from each profile object the query cache delivers; kept as an effect so what gets saved (allergen/diet data) is unchanged
      setAllergies(profile.allergies || []);
      setHealthConditions(profile.healthConditions || []);
      setDietType(profile.dietType || null);
      // Wire values arrive as `string | null`; narrow to the union with a type
      // guard (not a cast) — an unrecognized stored value becomes `null`.
      setPrimaryGoal(
        profile.primaryGoal && isPrimaryGoal(profile.primaryGoal)
          ? profile.primaryGoal
          : null,
      );
      setActivityLevel(
        profile.activityLevel && isActivityLevel(profile.activityLevel)
          ? profile.activityLevel
          : null,
      );
      setFoodDislikes(profile.foodDislikes || []);
      setCuisinePreferences(profile.cuisinePreferences || []);
      setCookingSkillLevel(profile.cookingSkillLevel || null);
      setCookingTimeAvailable(profile.cookingTimeAvailable || null);
      if (
        addAllergen &&
        !handedInApplied.current &&
        !(profile.allergies || []).some((a) => a.name === addAllergen)
      ) {
        setSelectedAllergen(addAllergen);
      }
      handedInApplied.current = true;
    }
  }, [profile, addAllergen]);

  const toggleAllergen = (allergenId: string) => {
    const existing = allergies.find((a) => a.name === allergenId);
    if (existing) {
      setAllergies(allergies.filter((a) => a.name !== allergenId));
    } else {
      // A second tap on the same allergen closes its question.
      setSelectedAllergen(selectedAllergen === allergenId ? null : allergenId);
      setSaveError(null);
    }
  };

  const setSeverity = (severity: "mild" | "moderate" | "severe") => {
    if (selectedAllergen) {
      const filtered = allergies.filter((a) => a.name !== selectedAllergen);
      setAllergies([...filtered, { name: selectedAllergen, severity }]);
      setSelectedAllergen(null);
      setSaveError(null);
    }
  };

  const toggleHealthCondition = (conditionId: string) => {
    if (healthConditions.includes(conditionId)) {
      setHealthConditions(healthConditions.filter((c) => c !== conditionId));
    } else {
      setHealthConditions([...healthConditions, conditionId]);
    }
  };

  const toggleDislike = (dislikeId: string) => {
    if (foodDislikes.includes(dislikeId)) {
      setFoodDislikes(foodDislikes.filter((d) => d !== dislikeId));
    } else {
      setFoodDislikes([...foodDislikes, dislikeId]);
    }
  };

  const toggleCuisine = (cuisineId: string) => {
    if (cuisinePreferences.includes(cuisineId)) {
      setCuisinePreferences(cuisinePreferences.filter((c) => c !== cuisineId));
    } else {
      setCuisinePreferences([...cuisinePreferences, cuisineId]);
    }
  };

  const payload = {
    allergies,
    healthConditions,
    dietType,
    foodDislikes,
    primaryGoal,
    activityLevel,
    cuisinePreferences,
    cookingSkillLevel,
    cookingTimeAvailable,
  };
  // No consent, no health data: the screen asks for the consent before a save
  // that would store a health detail, then calls `handleSave(true)`.
  const needsConsent = needsHealthConsent(profile, payload);

  const handleSave = async (withConsent = false) => {
    // An allergen without a severity isn't in `allergies` yet, so saving now
    // would drop it and still say "saved".
    if (selectedAllergen) {
      setSaveError(missingSeverityMessage(selectedAllergen));
      setSaveShakeKey((k) => k + 1);
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      await apiRequest("PUT", "/api/user/dietary-profile", {
        ...payload,
        ...(withConsent && { healthDataConsent: true }),
      });

      // Invalidate the dietary profile query to refresh data
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.dietaryProfile,
      });
      void queryClient.invalidateQueries({
        queryKey: RECIPE_SEARCH_KEYS.safeForMe,
      });

      // The toast survives the goBack and fires its own Success haptic.
      toast.success("Dietary profile saved");
      navigation.goBack();
    } catch (err) {
      // Error is displayed to user via setSaveError below. This plain
      // apiRequest bypasses MutationCache.onError, so report it (R48).
      logger.error("Dietary profile save failed", err);
      setSaveError("Failed to save profile. Please try again.");
      haptics.notification(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsSaving(false);
    }
  };

  return {
    isLoading,
    isError,
    error,
    refetch,
    isSaving,
    saveError,
    saveShakeKey,
    selectedAllergen,
    allergies,
    healthConditions,
    dietType,
    setDietType,
    primaryGoal,
    setPrimaryGoal,
    activityLevel,
    setActivityLevel,
    foodDislikes,
    cuisinePreferences,
    cookingSkillLevel,
    setCookingSkillLevel,
    cookingTimeAvailable,
    setCookingTimeAvailable,
    toggleAllergen,
    setSeverity,
    toggleHealthCondition,
    toggleDislike,
    toggleCuisine,
    needsConsent,
    handleSave,
  };
}
