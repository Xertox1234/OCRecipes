import React, { useEffect, useMemo } from "react";
import {
  StyleSheet,
  View,
  ScrollView,
  ActivityIndicator,
  Pressable,
  Text,
  Platform,
  AccessibilityInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Feather } from "@expo/vector-icons";
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Easing,
} from "react-native-reanimated";

import { Button } from "@/components/Button";
import { CalorieRing } from "@/components/CalorieRing";
import { ThemedText } from "@/components/ThemedText";
import { Card } from "@/components/Card";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useDailyBudget } from "@/hooks/useDailyBudget";
import { useDailySummary } from "@/hooks/useDailySummary";
import { usePremiumFeature } from "@/hooks/usePremiumFeatures";
import { usePremiumContext } from "@/context/PremiumContext";
import type { GoalsResponse } from "@/types/api";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import { Colors, Spacing, BorderRadius, FontFamily } from "@/constants/theme";

import {
  getMacroBarState,
  getRemainingCaloriesText,
} from "./DailyNutritionDetailScreen-utils";

type AppTheme = (typeof Colors)["light"];

type DailyNutritionNavProp = NativeStackNavigationProp<
  RootStackParamList,
  "DailyNutritionDetail"
>;

interface MacroInfo {
  label: string;
  current: number;
  goal: number;
  colorKey: "proteinAccent" | "carbsAccent" | "fatAccent";
}

function MacroProgressBar({
  macro,
  theme,
  reducedMotion,
}: {
  macro: MacroInfo;
  theme: AppTheme;
  reducedMotion: boolean;
}) {
  const { progress, valueText, a11yLabel } = getMacroBarState(
    macro.label,
    macro.current,
    macro.goal,
  );
  const accentColor = theme[macro.colorKey];

  const animatedWidth = useSharedValue(0);
  React.useEffect(() => {
    animatedWidth.value = reducedMotion
      ? progress
      : withTiming(progress, {
          duration: 800,
          easing: Easing.out(Easing.cubic),
        });
  }, [progress, reducedMotion, animatedWidth]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${animatedWidth.value * 100}%`,
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={a11yLabel}
      accessibilityValue={{
        min: 0,
        max: macro.goal,
        now: macro.current,
        text: valueText,
      }}
    >
      <View style={styles.macroHeader}>
        <ThemedText style={[styles.macroLabel, { color: accentColor }]}>
          {macro.label}
        </ThemedText>
        <ThemedText
          style={[styles.macroValues, { color: theme.textSecondary }]}
        >
          {valueText}
        </ThemedText>
      </View>
      <View
        style={[
          styles.progressTrack,
          // backgroundTertiary, not Secondary: in dark mode Secondary is the
          // card colour itself and the empty track disappears.
          { backgroundColor: theme.backgroundTertiary },
        ]}
      >
        <Animated.View
          style={[
            styles.progressFill,
            { backgroundColor: accentColor },
            fillStyle,
          ]}
        />
      </View>
    </View>
  );
}

export default function DailyNutritionDetailScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<DailyNutritionNavProp>();
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  // Quick Log is Premium: a free user's "Log another" would only open the
  // upgrade screen, so it is hidden for them (same rule as Home's lock).
  const { isPremiumResolved } = usePremiumContext();
  const canQuickLog = usePremiumFeature("textFoodParsing");
  const isQuickLogLocked = isPremiumResolved && !canQuickLog;

  const {
    data: budget,
    isLoading: budgetLoading,
    isError: budgetError,
    refetch: refetchBudget,
  } = useDailyBudget(undefined, { meta: { silentError: true } });
  const {
    data: summary,
    isLoading: summaryLoading,
    isError: summaryError,
    refetch: refetchSummary,
  } = useDailySummary(undefined, {
    // This screen renders its own error + retry (summaryError, below), so it
    // opts out of the global toast, like its daily-budget read above.
    meta: { silentError: true },
  });
  const {
    data: goals,
    isLoading: goalsLoading,
    isError: goalsError,
    refetch: refetchGoals,
  } = useQuery<GoalsResponse>({
    queryKey: ["/api/goals"],
    meta: { silentError: true },
  });
  const isLoading = budgetLoading || summaryLoading || goalsLoading;
  const isError = budgetError || summaryError || goalsError;

  const handleRetry = React.useCallback(() => {
    void Promise.all([refetchBudget(), refetchSummary(), refetchGoals()]);
  }, [refetchBudget, refetchSummary, refetchGoals]);

  // iOS pairs with the Android `accessibilityLiveRegion` on the error text;
  // gating to iOS avoids a double-announce on Android (live region + announce).
  useEffect(() => {
    if (isError && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(
        "Unable to load nutrition data. Double tap retry to try again.",
      );
    }
  }, [isError]);

  const consumed = summary?.totalCalories ?? 0;
  const calorieGoal = budget?.calorieGoal ?? goals?.dailyCalorieGoal ?? 0;
  const remaining = budget?.remaining ?? calorieGoal - consumed;
  const protein = summary?.totalProtein ?? 0;
  const carbs = summary?.totalCarbs ?? 0;
  const fat = summary?.totalFat ?? 0;
  const itemCount = summary?.itemCount ?? 0;

  const proteinGoal = goals?.dailyProteinGoal ?? 0;
  const carbsGoal = goals?.dailyCarbsGoal ?? 0;
  const fatGoal = goals?.dailyFatGoal ?? 0;

  const macros: MacroInfo[] = useMemo(
    () => [
      {
        label: "Protein",
        current: protein,
        goal: proteinGoal,
        colorKey: "proteinAccent",
      },
      {
        label: "Carbs",
        current: carbs,
        goal: carbsGoal,
        colorKey: "carbsAccent",
      },
      { label: "Fat", current: fat, goal: fatGoal, colorKey: "fatAccent" },
    ],
    [protein, proteinGoal, carbs, carbsGoal, fat, fatGoal],
  );

  const contentContainerStyle = useMemo(
    () => ({ paddingBottom: insets.bottom + Spacing.xl }),
    [insets.bottom],
  );

  if (isLoading) {
    return (
      <View
        style={[
          styles.loadingContainer,
          { backgroundColor: theme.backgroundRoot },
        ]}
        accessibilityViewIsModal
      >
        <ActivityIndicator
          size="large"
          color={theme.link}
          accessibilityLabel="Loading nutrition data"
        />
      </View>
    );
  }

  // Error gate runs BEFORE the zero-defaulting render below so a failed
  // /api/daily-summary never presents "0 consumed / 0 items logged" as real
  // data. Genuinely-empty (200 with no items today) falls through to the
  // normal render where 0 is a legitimate value.
  if (isError) {
    return (
      <View
        style={[
          styles.errorContainer,
          { backgroundColor: theme.backgroundRoot },
        ]}
        accessibilityViewIsModal
      >
        <Feather
          name="alert-circle"
          size={40}
          color={theme.textSecondary}
          accessible={false}
        />
        <Text
          style={[styles.errorTitle, { color: theme.text }]}
          accessibilityLiveRegion="assertive"
        >
          Unable to load nutrition data
        </Text>
        <Text style={[styles.errorMessage, { color: theme.textSecondary }]}>
          Check your connection and try again.
        </Text>
        <Pressable
          onPress={handleRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry loading nutrition data"
          style={({ pressed }) => [
            styles.retryButton,
            { backgroundColor: theme.text, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Feather
            name="refresh-cw"
            size={16}
            color={theme.backgroundRoot}
            accessible={false}
          />
          <Text style={[styles.retryText, { color: theme.backgroundRoot }]}>
            Retry
          </Text>
        </Pressable>
      </View>
    );
  }

  const entering = reducedMotion ? undefined : FadeInDown.duration(400);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.backgroundRoot }]}
      contentContainerStyle={contentContainerStyle}
      accessibilityViewIsModal
    >
      {/* CalorieRing hero section */}
      <View style={styles.ringSection}>
        <CalorieRing consumed={consumed} goal={calorieGoal} />
      </View>

      {/* Remaining calories: the ring's subtitle, not a card of its own */}
      <Animated.View entering={entering} style={styles.remainingBlock}>
        <ThemedText type="h4" style={styles.remainingText}>
          {getRemainingCaloriesText(remaining)}
        </ThemedText>
        <ThemedText
          type="caption"
          style={[styles.remainingText, { color: theme.textSecondary }]}
          accessibilityLabel={`${itemCount} ${itemCount === 1 ? "item" : "items"} logged today`}
        >
          {itemCount} {itemCount === 1 ? "item" : "items"} logged today
        </ThemedText>
      </Animated.View>

      {/* Macro detail section */}
      <Animated.View
        entering={
          reducedMotion ? undefined : FadeInDown.duration(400).delay(100)
        }
        style={styles.macroSection}
      >
        <Card contentStyle={styles.macroCard}>
          <ThemedText type="h4" style={styles.macroSectionTitle}>
            Macro breakdown
          </ThemedText>
          {macros.map((macro) => (
            <MacroProgressBar
              key={macro.label}
              macro={macro}
              theme={theme}
              reducedMotion={reducedMotion}
            />
          ))}
        </Card>
      </Animated.View>

      {isQuickLogLocked ? null : (
        <View style={styles.logAnotherSection}>
          <Button
            variant="outline"
            onPress={() => navigation.navigate("QuickLog")}
            accessibilityHint="Opens Quick Log"
          >
            Log another
          </Button>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: Spacing.xl,
    gap: Spacing.sm,
  },
  errorTitle: {
    fontSize: 18,
    fontFamily: FontFamily.semiBold,
    textAlign: "center",
    marginTop: Spacing.sm,
  },
  errorMessage: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
    textAlign: "center",
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    marginTop: Spacing.md,
    paddingHorizontal: Spacing["2xl"],
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.button,
    minHeight: 44,
  },
  retryText: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  ringSection: {
    paddingTop: Spacing.xl * 2 + 40,
    paddingBottom: Spacing.sm,
    alignItems: "center",
  },
  remainingBlock: {
    alignItems: "center",
    gap: 2,
    marginTop: Spacing.md,
    marginBottom: Spacing.xl,
  },
  remainingText: {
    textAlign: "center",
  },
  macroCard: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  macroSection: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  logAnotherSection: {
    paddingHorizontal: Spacing.lg,
  },
  macroSectionTitle: {
    marginBottom: Spacing.xs,
  },
  macroHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.xs,
  },
  macroLabel: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  macroValues: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  progressTrack: {
    height: 10,
    borderRadius: BorderRadius.full,
    overflow: "hidden",
  },
  progressFill: {
    height: 10,
    borderRadius: BorderRadius.full,
  },
});
