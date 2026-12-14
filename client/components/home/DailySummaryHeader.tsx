import React from "react";
import { View, Pressable, StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeInDown } from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { SkeletonBox } from "@/components/SkeletonLoader";
import { FallbackImage } from "@/components/FallbackImage";
import { CarouselError } from "@/components/home/CarouselError";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useAuthContext } from "@/context/AuthContext";
import { resolveImageUrl } from "@/lib/query-client";
import {
  Spacing,
  FontFamily,
  BorderRadius,
  Shadows,
  withOpacity,
} from "@/constants/theme";
import {
  calorieProgress,
  formatCalorieAmount,
  progressTrackOpacity,
} from "./daily-summary-utils";
import type { DailyBudget } from "@/hooks/useDailyBudget";

function formatCalorieSummary(consumed: number, goal: number): string {
  return `${Math.round(consumed).toLocaleString()} / ${Math.round(goal).toLocaleString()} cal today`;
}

const AVATAR_SIZE = 40;
// padding lg×2 + label 18 + amount 26 + gap md + bar 8 (approximate at 1x text)
const CALORIE_CARD_HEIGHT = 102;

interface DailySummaryHeaderProps {
  onCalorieTap: () => void;
  budget: DailyBudget | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

export const DailySummaryHeader = React.memo(function DailySummaryHeader({
  onCalorieTap,
  budget,
  isLoading,
  isError,
  refetch,
}: DailySummaryHeaderProps) {
  const { theme, isDark } = useTheme();
  const { reducedMotion } = useAccessibility();
  const { user } = useAuthContext();

  const displayName = user?.displayName || user?.username || "there";

  return (
    <View style={styles.container}>
      {/* Greeting row */}
      <Animated.View
        entering={
          reducedMotion ? undefined : FadeInDown.delay(50).duration(400)
        }
        style={styles.greetingRow}
      >
        <View style={styles.greetingLeft}>
          <FallbackImage
            source={{ uri: resolveImageUrl(user?.avatarUrl) ?? undefined }}
            style={styles.avatar}
            fallbackStyle={styles.avatarPlaceholder}
            fallbackIcon="user"
            fallbackIconSize={18}
            // Decorative: the greeting beside it already announces the
            // display name, so labelling the avatar only repeats it.
          />
          <ThemedText style={styles.greeting} accessibilityRole="header">
            Hello {displayName}
          </ThemedText>
        </View>
      </Animated.View>

      {/* Tappable calorie summary */}
      <Animated.View
        entering={
          reducedMotion ? undefined : FadeInDown.delay(100).duration(400)
        }
      >
        {isLoading ? (
          <SkeletonBox
            // Same footprint as the calorie card, so nothing jumps on load.
            width="100%"
            height={CALORIE_CARD_HEIGHT}
            style={{ marginTop: Spacing.lg, borderRadius: BorderRadius.card }}
          />
        ) : budget ? (
          <Pressable
            onPress={onCalorieTap}
            accessibilityRole="button"
            accessibilityLabel={`${formatCalorieSummary(budget.foodCalories, budget.calorieGoal)}. Tap for details.`}
            style={({ pressed }) => [
              styles.calorieCard,
              { backgroundColor: theme.surface },
              isDark
                ? { borderWidth: 1, borderColor: theme.border }
                : Shadows.small,
              pressed && { opacity: 0.7 },
            ]}
          >
            <View style={styles.calorieTop}>
              <View style={styles.calorieTextBlock}>
                <ThemedText
                  type="small"
                  style={[styles.calorieLabel, { color: theme.textSecondary }]}
                >
                  Today
                </ThemedText>
                <ThemedText style={styles.calorieAmount}>
                  {formatCalorieAmount(budget.foodCalories, budget.calorieGoal)}
                </ThemedText>
              </View>
              <Feather
                name="chevron-right"
                size={18}
                color={theme.textSecondary}
                accessible={false}
              />
            </View>
            {/* Neutral track (a wash of the text colour, so it shows even
                at 0), fill in the AA-safe accent. */}
            <View
              style={[
                styles.progressTrack,
                {
                  backgroundColor: withOpacity(
                    theme.text,
                    progressTrackOpacity(isDark),
                  ),
                },
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    backgroundColor: theme.accentSolid,
                    width: `${calorieProgress(budget.foodCalories, budget.calorieGoal) * 100}%`,
                  },
                ]}
              />
            </View>
          </Pressable>
        ) : isError ? (
          <CarouselError
            label="your calorie summary"
            onRetry={() => void refetch()}
          />
        ) : null}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.xl,
  },
  greetingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  greetingLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
  },
  avatarPlaceholder: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    justifyContent: "center",
    alignItems: "center",
  },
  greeting: {
    fontFamily: FontFamily.bold,
    fontSize: 24,
    lineHeight: 32,
  },
  calorieCard: {
    marginTop: Spacing.lg,
    padding: Spacing.lg,
    borderRadius: BorderRadius.card,
    gap: Spacing.md,
  },
  calorieTop: {
    flexDirection: "row",
    alignItems: "center",
  },
  calorieTextBlock: {
    flex: 1,
    gap: 2,
  },
  calorieLabel: {
    fontFamily: FontFamily.medium,
  },
  calorieAmount: {
    fontFamily: FontFamily.semiBold,
    fontSize: 20,
    lineHeight: 26,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 4,
  },
});
