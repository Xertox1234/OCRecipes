import React, { useEffect } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  View,
  Pressable,
  ActivityIndicator,
  Platform,
  ScrollView,
} from "react-native";
import { useHeaderHeight } from "@react-navigation/elements";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { Feather } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { RecipeExtractionReviewCard } from "@/components/meal-plan/RecipeExtractionReviewCard";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHaptics } from "@/hooks/useHaptics";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { useRecipeExtractionFlow } from "@/hooks/useRecipeExtractionFlow";
import { useRecipePhotoImport } from "@/hooks/useRecipePhotoImport";
import { mapPhotoResultToImportedRecipeData } from "@/lib/photo-upload";
import { ApiError } from "@/lib/api-error";
import { ErrorCode } from "@shared/constants/error-codes";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { RecipePhotoImportScreenNavigationProp } from "@/types/navigation";
import { useFromHomeBackRedirect } from "@/hooks/useFromHomeBackRedirect";
import { useHeaderCloseButton } from "@/hooks/useHeaderCloseButton";
import { useMarkFeatureUsed } from "@/hooks/useFeatureTip";

/**
 * Map an import failure to static, user-safe copy. Never returns the raw
 * error.message — the upload helper throws ApiError("Upload failed: <status>",
 * code), so the message is not user-friendly. Branch on .code instead.
 * Exported: RecipeTextImportScreen (Task 14) reuses this exact mapping —
 * it's already source-agnostic (keyed off ApiError.code, not the source).
 */
export function importErrorCopy(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case ErrorCode.PREMIUM_REQUIRED:
        return "Recipe photo import is a premium feature.";
      case ErrorCode.VALIDATION_ERROR:
        return "That input couldn't be used. Please try again.";
      case ErrorCode.IMAGE_TOO_LARGE:
        return "That image couldn't be used. Try a clearer photo.";
      case ErrorCode.RATE_LIMITED:
        return "Too many requests. Please wait a moment and try again.";
    }
  }
  return "Couldn't import this recipe. Please try again.";
}

type RecipePhotoImportRouteProp = RouteProp<
  MealPlanStackParamList,
  "RecipePhotoImport"
>;

export default function RecipePhotoImportScreen() {
  // Opening this screen counts as using the feature, so its tips stop.
  useMarkFeatureUsed("import");
  const navigation = useNavigation<RecipePhotoImportScreenNavigationProp>();
  const route = useRoute<RecipePhotoImportRouteProp>();
  const headerHeight = useHeaderHeight();
  const bottomBudget = useBottomBudget();
  const { theme } = useTheme();
  const haptics = useHaptics();

  const { photoUri, returnToMealPlan, fromHome } = route.params;
  useFromHomeBackRedirect(navigation, fromHome);
  useHeaderCloseButton(navigation, fromHome, "Close");
  const photoImportMutation = useRecipePhotoImport();

  const { state, result, errorMessage, retry } = useRecipeExtractionFlow({
    input: photoUri,
    mutationFn: (uri) => photoImportMutation.mutateAsync(uri),
    gateCheck: (data) => data.confidence > 0.3 && !!data.title,
    gateFailureMessage:
      "Could not extract a recipe from this image. Try a clearer photo.",
    errorCopy: importErrorCopy,
  });

  useEffect(() => {
    if (Platform.OS !== "ios") return;
    if (state === "analyzing") {
      AccessibilityInfo.announceForAccessibility(
        "Extracting recipe from photo",
      );
    } else if (state === "review" && result) {
      AccessibilityInfo.announceForAccessibility(
        `Recipe extracted: ${result.title}`,
      );
    } else if (state === "error") {
      AccessibilityInfo.announceForAccessibility(
        `Import failed: ${errorMessage}`,
      );
    }
  }, [state, result, errorMessage]);

  const handleSave = () => {
    if (!result) return;
    haptics.impact();
    const prefill = mapPhotoResultToImportedRecipeData(result);
    navigation.replace("RecipeCreate", { prefill, returnToMealPlan, fromHome });
  };

  const handleUrlImport = () => {
    navigation.navigate("RecipeImport", { returnToMealPlan, fromHome });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: headerHeight + Spacing.xl,
          paddingHorizontal: Spacing.lg,
          paddingBottom: bottomBudget + Spacing.xl,
          flexGrow: 1,
        }}
        showsVerticalScrollIndicator={false}
      >
        {state === "analyzing" && (
          <View accessibilityLiveRegion="polite" style={styles.centeredContent}>
            <ActivityIndicator size="large" color={theme.link} />
            <ThemedText
              style={[styles.loadingText, { color: theme.textSecondary }]}
            >
              Extracting recipe...
            </ThemedText>
          </View>
        )}

        {state === "review" && result && (
          <RecipeExtractionReviewCard result={result} onSave={handleSave} />
        )}

        {state === "error" && (
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
            style={styles.centeredContent}
          >
            <View
              style={[
                styles.errorIcon,
                { backgroundColor: withOpacity(theme.error, 0.15) },
              ]}
            >
              <Feather name="alert-circle" size={32} color={theme.error} />
            </View>
            <ThemedText accessibilityRole="header" style={styles.heading}>
              Extraction Failed
            </ThemedText>
            <ThemedText
              style={[styles.errorText, { color: theme.textSecondary }]}
            >
              {errorMessage}
            </ThemedText>
            <Pressable
              onPress={retry}
              style={[styles.actionButton, { backgroundColor: theme.text }]}
              accessibilityRole="button"
              accessibilityLabel="Try again"
            >
              <ThemedText
                style={[
                  styles.actionButtonText,
                  { color: theme.backgroundRoot },
                ]}
              >
                Try Again
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={handleUrlImport}
              style={[
                styles.secondaryButton,
                { borderColor: withOpacity(theme.text, 0.15) },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Import from URL instead"
            >
              <ThemedText
                style={[styles.secondaryButtonText, { color: theme.link }]}
              >
                Import from URL
              </ThemedText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centeredContent: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
  },
  loadingText: {
    fontSize: 15,
    marginTop: Spacing.lg,
  },
  heading: {
    fontSize: 22,
    fontFamily: FontFamily.bold,
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  actionButton: {
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.card,
    alignItems: "center",
    marginBottom: Spacing.md,
  },
  actionButtonText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  secondaryButton: {
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.card,
    alignItems: "center",
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  errorIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.lg,
  },
  errorText: {
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: Spacing.xl,
  },
});
