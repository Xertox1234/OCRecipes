import React from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { OnboardingFooterFade } from "@/components/OnboardingChrome";
import { Button } from "@/components/Button";
import { useTheme } from "@/hooks/useTheme";
import { useOnboarding } from "@/context/OnboardingContext";
import {
  BorderRadius,
  Spacing,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import { AI_RECIPIENT_NAMES } from "@shared/lib/ai-sharing";

/**
 * Privacy Policy URL. Overridable at build time via `EXPO_PUBLIC_PRIVACY_POLICY_URL`
 * (Expo inlines `EXPO_PUBLIC_*` env vars at bundle time); falls back to the
 * production marketing-site URL.
 */
const PRIVACY_POLICY_URL =
  process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL ?? "https://ocrecipes.com/privacy";

const DATA_CATEGORIES = [
  {
    icon: "alert-circle" as const,
    title: "Allergies & severity",
    description:
      "So we can flag foods that are unsafe for you and warn you when scanning.",
  },
  {
    icon: "activity" as const,
    title: "Health conditions & medications",
    description:
      "Including any GLP-1 use, to tailor nutrition guidance to you.",
  },
  {
    icon: "user" as const,
    title: "Body metrics & activity",
    description:
      "Age, height, weight, and activity level to estimate calorie and macro targets.",
  },
  {
    icon: "target" as const,
    title: "Diet type & goals",
    description:
      "The diet you follow and your goal, to personalize meal plans and recipe ideas.",
  },
];

export default function HealthDataConsentScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { answerConsent, prevStep } = useOnboarding();

  const handleAgree = () => {
    // Record the user's intent locally. The authoritative consent timestamp is
    // stamped server-side from `new Date()` when the profile is saved at the
    // end of onboarding — clients never supply or backdate `healthDataConsentAt`.
    answerConsent(true);
  };

  const handleSkip = () => {
    // No consent, no health data: the health questions are skipped and the
    // server refuses health fields without the consent. The user can agree
    // later, when they add health details in Profile.
    answerConsent(false);
  };

  const handleOpenPrivacy = () => {
    void Linking.openURL(PRIVACY_POLICY_URL);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingTop: Spacing.xl }]}
        showsVerticalScrollIndicator
      >
        <View style={styles.header}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: withOpacity(theme.success, 0.08) },
            ]}
          >
            <Feather
              name="shield"
              size={40}
              color={theme.success}
              accessible={false}
            />
          </View>
          <ThemedText type="h3" style={styles.title}>
            Your Health Details, Your Choice
          </ThemedText>
          <ThemedText
            type="body"
            style={[styles.subtitle, { color: theme.textSecondary }]}
          >
            Before we ask about allergies, conditions, and goals, here&apos;s
            what we collect and why.
          </ThemedText>
        </View>

        <View
          style={[
            styles.purposeBox,
            {
              backgroundColor: withOpacity(theme.success, 0.08),
              borderColor: withOpacity(theme.success, 0.2),
            },
          ]}
        >
          <ThemedText
            type="body"
            accessibilityRole="header"
            style={{ fontFamily: FontFamily.semiBold }}
          >
            Why we ask
          </ThemedText>
          <ThemedText
            type="small"
            style={{ color: theme.textSecondary, marginTop: Spacing.xs }}
          >
            To personalize nutrition recommendations and AI coaching. With AI
            features on, the details a feature needs (such as allergies, goals,
            weight and activity level) go to the AI companies that run it:{" "}
            {AI_RECIPIENT_NAMES}. Your health data is never sold or shared with
            advertisers. You can update it in your Profile, or withdraw this
            consent in Settings, any time.
          </ThemedText>
        </View>

        <View
          accessibilityRole="summary"
          accessibilityLabel="Categories of health data we collect"
          style={styles.categoriesList}
        >
          {DATA_CATEGORIES.map((category) => (
            <View
              key={category.title}
              style={[
                styles.categoryRow,
                { backgroundColor: theme.backgroundDefault },
              ]}
            >
              <View
                style={[
                  styles.categoryIcon,
                  { backgroundColor: withOpacity(theme.success, 0.08) },
                ]}
              >
                <Feather
                  name={category.icon}
                  size={20}
                  color={theme.success}
                  accessible={false}
                />
              </View>
              <View style={styles.categoryText}>
                <ThemedText
                  type="body"
                  style={{ fontFamily: FontFamily.semiBold }}
                >
                  {category.title}
                </ThemedText>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {category.description}
                </ThemedText>
              </View>
            </View>
          ))}
        </View>

        <Pressable
          onPress={handleOpenPrivacy}
          accessibilityRole="link"
          accessibilityLabel="Read our Privacy Policy"
          accessibilityHint="Opens the Privacy Policy in your browser"
          hitSlop={{ top: 11, bottom: 11, left: 11, right: 11 }}
          style={styles.privacyLink}
        >
          <Feather
            name="external-link"
            size={16}
            color={theme.link}
            accessible={false}
          />
          <ThemedText
            type="body"
            style={{
              color: theme.link,
              fontFamily: FontFamily.semiBold,
              marginLeft: Spacing.xs,
            }}
          >
            Read our Privacy Policy
          </ThemedText>
        </Pressable>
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
            <Feather
              name="arrow-left"
              size={24}
              color={theme.text}
              accessible={false}
            />
          </Pressable>
          <Button
            onPress={handleAgree}
            style={styles.agreeButton}
            accessibilityLabel="I agree to share my health data"
            accessibilityHint="Records your consent and continues onboarding"
          >
            I Agree
          </Button>
        </View>
        <Pressable
          onPress={handleSkip}
          accessibilityLabel="Not now, skip health data sharing"
          accessibilityHint="Continues onboarding without recording consent; you can fill in health details later from your Profile"
          accessibilityRole="button"
          style={styles.skipButton}
        >
          <ThemedText type="body" style={{ color: theme.textSecondary }}>
            Not now
          </ThemedText>
        </Pressable>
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
    alignItems: "center",
    marginBottom: Spacing["2xl"],
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.lg,
  },
  title: {
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  subtitle: {
    textAlign: "center",
    lineHeight: 22,
  },
  categoriesList: {
    gap: Spacing.md,
    marginBottom: Spacing.xl,
  },
  categoryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.md,
    padding: Spacing.lg,
    borderRadius: BorderRadius.sm,
  },
  categoryIcon: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryText: {
    flex: 1,
    gap: 2,
  },
  purposeBox: {
    padding: Spacing.lg,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    marginBottom: Spacing.xl,
  },
  privacyLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Spacing.sm,
  },
  footer: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    gap: Spacing.md,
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
  agreeButton: {
    flex: 1,
  },
  skipButton: {
    alignSelf: "center",
    // ≥44pt tap target (body text + sm padding was ~36pt).
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
});
