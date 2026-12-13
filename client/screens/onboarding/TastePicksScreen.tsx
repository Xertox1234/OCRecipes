// client/screens/onboarding/TastePicksScreen.tsx
import React, { useState, useCallback, useEffect } from "react";
import { View, StyleSheet, Pressable, AccessibilityInfo } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { TastePicksGrid } from "@/components/TastePicksGrid";
import { useTheme } from "@/hooks/useTheme";
import { useTastePickCandidates } from "@/hooks/useTastePicks";
import { useOnboarding } from "@/context/OnboardingContext";
import { getStepLabel } from "@/context/onboarding-steps";
import { useToast } from "@/context/ToastContext";
import { logger } from "@/lib/logger";
import {
  Spacing,
  BorderRadius,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import { Feather } from "@expo/vector-icons";

const MIN_PICKS = 5;
// Fired after updateUser resolves: that swaps the onboarding navigator for
// the main app, and the root-mounted toast carries the moment across.
const ONBOARDING_DONE_MESSAGE = "You're all set — let's get cooking!";
const SUBMIT_ERROR_MESSAGE = "Something went wrong. Please try again.";

export default function TastePicksScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { data, prevStep, currentStep, completeOnboarding } = useOnboarding();
  const toast = useToast();

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const {
    candidates,
    loadMore,
    isError: loadError,
    refetch: refetchCandidates,
  } = useTastePickCandidates(data.dietType);

  const handleToggle = useCallback((recipeId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recipeId)) {
        next.delete(recipeId);
      } else {
        next.add(recipeId);
      }
      return next;
    });
  }, []);

  const handleRetry = useCallback(() => {
    void refetchCandidates();
  }, [refetchCandidates]);

  const handleContinue = useCallback(async () => {
    setIsSubmitting(true);
    try {
      // Profile, then picks, then onboarded — OnboardingContext owns the
      // sequence and its partial-success resync.
      await completeOnboarding([...selectedIds]);
      toast.success(ONBOARDING_DONE_MESSAGE);
    } catch (err) {
      logger.error("handleContinue failed:", err);
      toast.error(SUBMIT_ERROR_MESSAGE);
    } finally {
      setIsSubmitting(false);
    }
  }, [selectedIds, completeOnboarding, toast]);

  const handleSkip = useCallback(async () => {
    setIsSubmitting(true);
    try {
      await completeOnboarding();
      toast.success(ONBOARDING_DONE_MESSAGE);
    } catch (err) {
      logger.error("handleSkip failed:", err);
      toast.error(SUBMIT_ERROR_MESSAGE);
    } finally {
      setIsSubmitting(false);
    }
  }, [completeOnboarding, toast]);

  const isFirstRender = React.useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const msg =
      selectedIds.size >= MIN_PICKS
        ? `${selectedIds.size} selected. Minimum reached.`
        : `${selectedIds.size} of ${MIN_PICKS} selected.`;
    AccessibilityInfo.announceForAccessibility(msg);
  }, [selectedIds.size]);

  // Announce the load-failure state so a screen-reader user focused elsewhere
  // learns the grid was replaced by the retry message.
  useEffect(() => {
    if (loadError) {
      AccessibilityInfo.announceForAccessibility(
        "Couldn't load recipes. Retry available.",
      );
    }
  }, [loadError]);

  const canContinue = selectedIds.size >= MIN_PICKS;
  const chipActive = selectedIds.size >= MIN_PICKS;

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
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
            {getStepLabel(currentStep, data.healthDataConsent)}
          </ThemedText>
        </View>
        <ThemedText type="h3" style={styles.title}>
          Pick recipes you love
        </ThemedText>
        <ThemedText
          type="body"
          style={[styles.subtitle, { color: theme.textSecondary }]}
        >
          We&apos;ll personalize your recommendations. Tap at least {MIN_PICKS}.
        </ThemedText>
        <View
          style={[
            styles.chip,
            {
              backgroundColor: chipActive
                ? theme.accentSolid
                : withOpacity(theme.link, LINK_TEXT_TINT_OPACITY),
            },
          ]}
        >
          <ThemedText
            type="small"
            style={{
              color: chipActive ? theme.buttonText : theme.link,
              fontFamily: FontFamily.semiBold,
            }}
          >
            {chipActive
              ? `${selectedIds.size} selected ✓`
              : `${selectedIds.size} of ${MIN_PICKS} selected`}
          </ThemedText>
        </View>
      </View>

      <View style={styles.grid}>
        {loadError ? (
          <View style={styles.errorContainer}>
            <ThemedText type="body" style={{ color: theme.textSecondary }}>
              Couldn&apos;t load recipes.
            </ThemedText>
            <Pressable
              onPress={handleRetry}
              accessibilityLabel="Retry loading recipes"
              accessibilityRole="button"
              style={styles.textLink}
            >
              <ThemedText type="body" style={{ color: theme.link }}>
                Try again
              </ThemedText>
            </Pressable>
          </View>
        ) : (
          <TastePicksGrid
            candidates={candidates}
            selectedIds={selectedIds}
            onToggle={handleToggle}
            onEndReached={loadMore}
          />
        )}
      </View>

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
          <Button
            onPress={handleContinue}
            disabled={!canContinue || isSubmitting}
            accessibilityLabel={
              canContinue
                ? isSubmitting
                  ? "Saving..."
                  : "Continue"
                : `Select ${MIN_PICKS - selectedIds.size} more to continue`
            }
            style={styles.continueButton}
          >
            {isSubmitting ? "Saving..." : "Continue"}
          </Button>
        </View>
        <Pressable
          onPress={handleSkip}
          disabled={isSubmitting}
          accessibilityLabel="Skip for now"
          accessibilityRole="button"
          style={styles.skipButton}
        >
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            Skip for now
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // ≥44pt tap target for a text link (no hitSlop; see touch-targets tests).
  textLink: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  container: { flex: 1 },
  header: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing["2xl"],
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
  },
  stepIndicator: {
    alignSelf: "flex-start",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  title: {},
  subtitle: { lineHeight: 22 },
  chip: {
    alignSelf: "flex-start",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  grid: { flex: 1 },
  errorContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
  },
  footer: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    gap: Spacing.sm,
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
  continueButton: { flex: 1 },
  skipButton: {
    alignSelf: "center",
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Spacing.xs,
  },
});
