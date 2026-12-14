import React, { useCallback } from "react";
import {
  AccessibilityInfo,
  Alert,
  View,
  ScrollView,
  Image,
  StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import {
  ONBOARDING_FOOTER_FADE_HEIGHT,
  OnboardingFooterFade,
} from "@/components/OnboardingChrome";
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
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // An icon-only tint may run stronger than a text tint (icons need 3:1);
  // on dark the light-mode 0.08 all but vanishes into the background.
  const iconTint = withOpacity(theme.link, isDark ? 0.18 : 0.1);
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
          paddingTop: 0,
          paddingHorizontal: Spacing.xl,
          paddingBottom: Spacing.xl + ONBOARDING_FOOTER_FADE_HEIGHT,
        }}
        showsVerticalScrollIndicator
      >
        {/* The sign-in screen's photo, so Welcome picks up where sign-in
            left off. Decorative: hidden from screen readers. */}
        <View
          style={styles.hero}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Image
            source={require("../../../assets/images/login-hero.jpg")}
            style={styles.heroImage}
            resizeMode="cover"
          />
          {/* Dark mode: dim the photo so it sits in the page, not on it. */}
          {isDark ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: withOpacity(theme.backgroundRoot, 0.35) },
              ]}
            />
          ) : null}
          <LinearGradient
            colors={[
              withOpacity(theme.backgroundRoot, 0),
              withOpacity(theme.backgroundRoot, 0.6),
              theme.backgroundRoot,
            ]}
            locations={[0, 0.55, 1]}
            style={styles.heroFade}
          />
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
          Let&apos;s personalize your experience
        </ThemedText>

        <ThemedText
          type="body"
          style={[styles.subtitle, { color: theme.textSecondary }]}
        >
          A few quick questions so we can tailor recipes and advice to you.
        </ThemedText>

        <View
          style={[
            styles.features,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <FeatureItem
            icon="shield"
            title="Allergy safety"
            description="We'll flag foods that don't fit your dietary needs"
            tint={iconTint}
            theme={theme}
          />
          <FeatureItem
            icon="target"
            title="Goal-focused"
            description="Get recommendations tailored to your health goals"
            tint={iconTint}
            theme={theme}
          />
          <FeatureItem
            icon="book-open"
            title="Smart recipes"
            description="AI-powered recipe suggestions based on your preferences"
            tint={iconTint}
            theme={theme}
          />
        </View>
      </ScrollView>

      <View
        style={[styles.footer, { paddingBottom: insets.bottom + Spacing.xl }]}
      >
        <OnboardingFooterFade />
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
  tint,
  theme,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  description: string;
  tint: string;
  theme: ReturnType<typeof useTheme>["theme"];
}) {
  return (
    <View style={styles.featureItem}>
      <View style={[styles.featureIcon, { backgroundColor: tint }]}>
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

/** About a third of a phone screen; the fade takes its lower 60%. */
const HERO_HEIGHT = 168;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  hero: {
    height: HERO_HEIGHT,
    marginHorizontal: -Spacing.xl,
    marginBottom: -Spacing.xl,
  },
  heroImage: {
    width: "100%",
    height: "100%",
  },
  heroFade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: HERO_HEIGHT * 0.6,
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
    marginBottom: Spacing.md,
  },
  subtitle: {
    textAlign: "center",
    marginBottom: Spacing.md,
  },
  features: {
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  featureItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  featureText: {
    flex: 1,
    gap: 2,
  },
  footer: {
    paddingTop: Spacing.md,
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
