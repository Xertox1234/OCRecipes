import React, { useCallback } from "react";
import {
  AccessibilityInfo,
  Alert,
  View,
  ScrollView,
  StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { useTheme } from "@/hooks/useTheme";
import { useOnboarding } from "@/context/OnboardingContext";
import { QUESTION_STEP_COUNT } from "@/context/onboarding-steps";
import {
  Spacing,
  BorderRadius,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
  FontFamily,
} from "@/constants/theme";

export default function WelcomeScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { nextStep, skipOnboarding, isSubmitting } = useOnboarding();

  const handleSkip = useCallback(async () => {
    try {
      await skipOnboarding();
    } catch {
      // Context already logged the error; surface user-visible feedback here.
      AccessibilityInfo.announceForAccessibility(
        "Couldn't skip setup. Please try again.",
      );
      Alert.alert("Something went wrong", "Please try again.");
    }
  }, [skipOnboarding]);

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        style={styles.content}
        contentContainerStyle={{
          paddingTop: Spacing.xl,
          paddingHorizontal: Spacing.xl,
          paddingBottom: Spacing.xl,
        }}
        showsVerticalScrollIndicator
      >
        <View style={styles.iconContainer}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: withOpacity(theme.link, 0.08) },
            ]}
          >
            <Feather name="heart" size={48} color={theme.link} />
          </View>
        </View>

        <View
          style={[
            styles.stepIndicator,
            {
              backgroundColor: withOpacity(theme.link, LINK_TEXT_TINT_OPACITY),
            },
          ]}
        >
          <ThemedText
            type="small"
            style={{ color: theme.link, fontFamily: FontFamily.semiBold }}
          >
            {QUESTION_STEP_COUNT} quick steps
          </ThemedText>
        </View>

        <ThemedText type="h2" style={styles.title}>
          Let&apos;s Personalize Your Experience
        </ThemedText>

        <ThemedText
          type="body"
          style={[styles.subtitle, { color: theme.textSecondary }]}
        >
          Answer a few quick questions so we can give you personalized nutrition
          advice, filter recipes for your dietary needs, and help you reach your
          health goals.
        </ThemedText>

        <View style={styles.features}>
          <FeatureItem
            icon="shield"
            title="Allergy Safety"
            description="We'll flag foods that don't fit your dietary needs"
            theme={theme}
          />
          <FeatureItem
            icon="target"
            title="Goal-Focused"
            description="Get recommendations tailored to your health goals"
            theme={theme}
          />
          <FeatureItem
            icon="book-open"
            title="Smart Recipes"
            description="AI-powered recipe suggestions based on your preferences"
            theme={theme}
          />
        </View>
      </ScrollView>

      <View
        style={[styles.footer, { paddingBottom: insets.bottom + Spacing.xl }]}
      >
        <Button
          onPress={nextStep}
          style={styles.button}
          accessibilityLabel="Get Started"
          accessibilityHint="Begin the personalization questionnaire"
        >
          Get Started
        </Button>
        <Button
          onPress={handleSkip}
          disabled={isSubmitting}
          accessibilityLabel={
            isSubmitting ? "Skipping setup" : "Skip personalization for now"
          }
          style={[styles.skipButton, { backgroundColor: "transparent" }]}
        >
          <ThemedText type="body" style={{ color: theme.textSecondary }}>
            Skip for now
          </ThemedText>
        </Button>
      </View>
    </View>
  );
}

function FeatureItem({
  icon,
  title,
  description,
  theme,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  description: string;
  theme: ReturnType<typeof useTheme>["theme"];
}) {
  return (
    <View style={styles.featureItem}>
      <View
        style={[
          styles.featureIcon,
          { backgroundColor: withOpacity(theme.link, 0.08) },
        ]}
      >
        <Feather name={icon} size={20} color={theme.link} accessible={false} />
      </View>
      <View style={styles.featureText}>
        <ThemedText type="body" style={{ fontFamily: FontFamily.semiBold }}>
          {title}
        </ThemedText>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {description}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  iconContainer: {
    alignItems: "center",
    marginBottom: Spacing.xl,
  },
  iconCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  stepIndicator: {
    alignSelf: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    marginBottom: Spacing.lg,
  },
  title: {
    textAlign: "center",
    marginBottom: Spacing.lg,
  },
  subtitle: {
    textAlign: "center",
    marginBottom: Spacing.xl,
  },
  features: {
    gap: Spacing.lg,
  },
  featureItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  featureIcon: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  featureText: {
    flex: 1,
    gap: 2,
  },
  footer: {
    paddingHorizontal: Spacing.xl,
    gap: Spacing.md,
  },
  button: {
    width: "100%",
  },
  skipButton: {
    width: "100%",
  },
});
