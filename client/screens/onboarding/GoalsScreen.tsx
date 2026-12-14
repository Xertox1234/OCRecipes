import React from "react";
import { View, StyleSheet, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import {
  OnboardingFooterFade,
  onboardingSelectedFill,
} from "@/components/OnboardingChrome";
import { SelectableTile } from "@/components/SelectableTile";
import { Button } from "@/components/Button";
import { useTheme } from "@/hooks/useTheme";
import { useOnboarding } from "@/context/OnboardingContext";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";

const GOALS = [
  {
    id: "lose_weight",
    name: "Lose Weight",
    icon: "trending-down",
  },
  {
    id: "gain_muscle",
    name: "Build Muscle",
    icon: "trending-up",
  },
  {
    id: "maintain",
    name: "Maintain Weight",
    icon: "minus",
  },
  {
    id: "eat_healthier",
    name: "Eat Healthier",
    icon: "heart",
  },
  {
    id: "manage_condition",
    name: "Manage Condition",
    icon: "activity",
  },
] as const;

const ACTIVITY_LEVELS = [
  { id: "sedentary", name: "Sedentary", description: "Little to no exercise" },
  {
    id: "light",
    name: "Lightly Active",
    description: "Light exercise 1-3 days/week",
  },
  {
    id: "moderate",
    name: "Moderately Active",
    description: "Moderate exercise 3-5 days/week",
  },
  {
    id: "active",
    name: "Very Active",
    description: "Hard exercise 6-7 days/week",
  },
  {
    id: "athlete",
    name: "Athlete",
    description: "Professional or intense training",
  },
];

export default function GoalsScreen() {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const selectGoal = (goalId: string) => {
    updateData({ primaryGoal: data.primaryGoal === goalId ? null : goalId });
  };

  const selectActivityLevel = (levelId: string) => {
    updateData({
      activityLevel: data.activityLevel === levelId ? null : levelId,
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingTop: Spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <ThemedText type="h3" style={styles.title}>
            Your Goals
          </ThemedText>
          <ThemedText
            type="body"
            style={[styles.subtitle, { color: theme.textSecondary }]}
          >
            What are you hoping to achieve? This helps us personalize
            recommendations.
          </ThemedText>
        </View>

        <View style={styles.section}>
          <ThemedText
            accessibilityRole="header"
            type="body"
            style={styles.sectionTitle}
          >
            Primary Goal
          </ThemedText>
          <View style={styles.goalsGrid} accessibilityRole="radiogroup">
            {GOALS.map((goal) => {
              const selected = data.primaryGoal === goal.id;
              return (
                <SelectableTile
                  shape="row"
                  key={goal.id}
                  onPress={() => selectGoal(goal.id)}
                  accessibilityLabel={goal.name}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.goalItem,
                    {
                      backgroundColor: selected
                        ? onboardingSelectedFill(theme.link, isDark)
                        : theme.backgroundDefault,
                      borderColor: selected ? theme.link : theme.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.goalIcon,
                      { backgroundColor: withOpacity(theme.link, 0.1) },
                    ]}
                  >
                    <Feather
                      name={goal.icon as keyof typeof Feather.glyphMap}
                      size={20}
                      color={theme.link}
                      accessible={false}
                    />
                  </View>
                  <ThemedText
                    type="body"
                    style={[
                      styles.goalLabel,
                      {
                        fontFamily: selected
                          ? FontFamily.semiBold
                          : FontFamily.regular,
                      },
                    ]}
                  >
                    {goal.name}
                  </ThemedText>
                  {selected ? (
                    <View
                      style={[
                        styles.radioOn,
                        { backgroundColor: theme.accentSolid },
                      ]}
                    >
                      <Feather
                        name="check"
                        size={14}
                        color={theme.buttonText}
                      />
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.radio,
                        { borderColor: theme.textSecondary },
                      ]}
                    />
                  )}
                </SelectableTile>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <ThemedText
            accessibilityRole="header"
            type="body"
            style={styles.sectionTitle}
          >
            Activity Level
          </ThemedText>
          <View style={styles.activityList} accessibilityRole="radiogroup">
            {ACTIVITY_LEVELS.map((level) => {
              const selected = data.activityLevel === level.id;
              return (
                <SelectableTile
                  shape="row"
                  key={level.id}
                  onPress={() => selectActivityLevel(level.id)}
                  accessibilityLabel={`${level.name}: ${level.description}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.activityItem,
                    {
                      backgroundColor: selected
                        ? onboardingSelectedFill(theme.link, isDark)
                        : theme.backgroundDefault,
                      borderColor: selected ? theme.link : theme.border,
                    },
                  ]}
                >
                  <View style={styles.activityContent}>
                    <ThemedText
                      type="body"
                      style={{
                        fontFamily: selected
                          ? FontFamily.semiBold
                          : FontFamily.regular,
                      }}
                    >
                      {level.name}
                    </ThemedText>
                    <ThemedText
                      type="caption"
                      style={{ color: theme.textSecondary }}
                    >
                      {level.description}
                    </ThemedText>
                  </View>
                  {selected ? (
                    <View
                      style={[
                        styles.radioOn,
                        { backgroundColor: theme.accentSolid },
                      ]}
                    >
                      <Feather
                        name="check"
                        size={14}
                        color={theme.buttonText}
                      />
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.radio,
                        { borderColor: theme.textSecondary },
                      ]}
                    />
                  )}
                </SelectableTile>
              );
            })}
          </View>
        </View>
      </ScrollView>

      <View
        style={[styles.footer, { paddingBottom: insets.bottom + Spacing.xl }]}
      >
        <OnboardingFooterFade />
        <View style={styles.footerButtons}>
          <Pressable
            onPress={prevStep}
            style={({ pressed }) => [
              styles.backButton,
              {
                backgroundColor: pressed
                  ? theme.backgroundTertiary
                  : theme.backgroundSecondary,
              },
            ]}
            accessibilityLabel="Go back"
            accessibilityRole="button"
          >
            <Feather name="arrow-left" size={24} color={theme.text} />
          </Pressable>
          <Button onPress={nextStep} style={styles.continueButton}>
            Continue
          </Button>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing["3xl"],
  },
  header: {
    marginBottom: Spacing["2xl"],
  },
  title: {
    marginBottom: Spacing.sm,
  },
  subtitle: {
    lineHeight: 22,
  },
  section: {
    marginBottom: Spacing["2xl"],
  },
  sectionTitle: {
    fontFamily: FontFamily.semiBold,
    marginBottom: Spacing.md,
  },
  goalsGrid: {
    gap: Spacing.sm,
  },
  goalItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
  },
  goalIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  goalLabel: {
    flex: 1,
  },
  activityList: {
    gap: Spacing.sm,
  },
  activityItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: Spacing.md,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
  },
  activityContent: {
    flex: 1,
    gap: 2,
  },
  radioOn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
  },
  footer: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
  },
  footerButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  backButton: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: BorderRadius.full,
  },
  continueButton: {
    flex: 1,
  },
});
