import React from "react";
import { View, StyleSheet, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { SelectableTile } from "@/components/SelectableTile";
import { Button } from "@/components/Button";
import { useTheme } from "@/hooks/useTheme";
import { useOnboarding } from "@/context/OnboardingContext";
import { getStepLabel } from "@/context/onboarding-steps";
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
    accent: "accentPink",
  },
  {
    id: "gain_muscle",
    name: "Build Muscle",
    icon: "trending-up",
    accent: "accentGreen",
  },
  {
    id: "maintain",
    name: "Maintain Weight",
    icon: "minus",
    accent: "accentBlue",
  },
  {
    id: "eat_healthier",
    name: "Eat Healthier",
    icon: "heart",
    accent: "accentAmber",
  },
  {
    id: "manage_condition",
    name: "Manage Condition",
    icon: "activity",
    accent: "accentPurple",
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
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { data, updateData, nextStep, prevStep, currentStep } = useOnboarding();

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
        contentContainerStyle={[styles.content, { paddingTop: Spacing["3xl"] }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View
            style={[
              styles.stepIndicator,
              { backgroundColor: withOpacity(theme.success, 0.08) },
            ]}
          >
            <ThemedText
              type="small"
              style={{ color: theme.success, fontFamily: FontFamily.semiBold }}
            >
              {getStepLabel(currentStep)}
            </ThemedText>
          </View>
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
              const goalColor = theme[goal.accent];
              return (
                <SelectableTile
                  key={goal.id}
                  onPress={() => selectGoal(goal.id)}
                  accessibilityLabel={goal.name}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.goalItem,
                    {
                      backgroundColor: selected
                        ? withOpacity(goalColor, 0.08)
                        : theme.backgroundDefault,
                      borderColor: selected ? goalColor : theme.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.goalIcon,
                      { backgroundColor: withOpacity(goalColor, 0.12) },
                    ]}
                  >
                    <Feather
                      name={goal.icon as keyof typeof Feather.glyphMap}
                      size={24}
                      color={goalColor}
                    />
                  </View>
                  <ThemedText
                    type="small"
                    style={{
                      fontFamily: selected
                        ? FontFamily.semiBold
                        : FontFamily.regular,
                      textAlign: "center",
                    }}
                  >
                    {goal.name}
                  </ThemedText>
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
                        ? withOpacity(theme.success, 0.08)
                        : theme.backgroundDefault,
                      borderColor: selected ? theme.success : theme.border,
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
                    <Feather
                      name="check-circle"
                      size={22}
                      color={theme.success}
                    />
                  ) : (
                    <View
                      style={[styles.radio, { borderColor: theme.border }]}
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
  stepIndicator: {
    alignSelf: "flex-start",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    marginBottom: Spacing.lg,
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
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    justifyContent: "center",
  },
  goalItem: {
    flexBasis: "30%",
    flexGrow: 1,
    maxWidth: "32%",
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    alignItems: "center",
    gap: Spacing.sm,
  },
  goalIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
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
