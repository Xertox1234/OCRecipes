import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  View,
  StyleSheet,
  ScrollView,
  Pressable,
} from "react-native";
import type { ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { ThemedText } from "@/components/ThemedText";
import {
  ONBOARDING_FOOTER_FADE_HEIGHT,
  OnboardingFooterFade,
  onboardingSelectedFill,
} from "@/components/OnboardingChrome";
import { scrollToReveal } from "@/components/onboarding-scroll-utils";
import { SelectableTile } from "@/components/SelectableTile";
import { Button } from "@/components/Button";
import { InlineError } from "@/components/InlineError";
import { useHaptics } from "@/hooks/useHaptics";
import { useTheme } from "@/hooks/useTheme";
import {
  getSeverityBadgeLabel,
  getSeveritySolidBadgeColors,
} from "@/components/allergen-badge-utils";
import { useOnboarding } from "@/context/OnboardingContext";
import { missingSeverityMessage } from "@/constants/dietary-options";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";

const COMMON_ALLERGENS = [
  { id: "peanuts", name: "Peanuts", icon: "alert-circle" },
  { id: "tree_nuts", name: "Tree Nuts", icon: "alert-circle" },
  { id: "milk", name: "Dairy/Milk", icon: "droplet" },
  { id: "eggs", name: "Eggs", icon: "circle" },
  { id: "wheat", name: "Wheat/Gluten", icon: "layers" },
  { id: "soy", name: "Soy", icon: "square" },
  { id: "fish", name: "Fish", icon: "anchor" },
  { id: "shellfish", name: "Shellfish", icon: "anchor" },
  { id: "sesame", name: "Sesame", icon: "circle" },
] as const;

const SEVERITY_OPTIONS = [
  { value: "mild", label: "Mild", description: "Slight discomfort" },
  { value: "moderate", label: "Moderate", description: "Noticeable reaction" },
  { value: "severe", label: "Severe", description: "Life-threatening" },
] as const;

export default function AllergiesScreen() {
  const { theme, isDark } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { data, updateData, nextStep, prevStep } = useOnboarding();
  const [selectedAllergen, setSelectedAllergen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  // Enough of the scroll state to bring the severity question into view when
  // it opens under one of the last allergens.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollOffset = useRef(0);
  const viewportHeight = useRef(0);
  const gridTop = useRef(0);
  // Each allergen row's top, measured from the grid.
  const rowTops = useRef<Record<string, number>>({});

  useEffect(() => {
    if (Platform.OS === "ios" && selectedAllergen) {
      const name = COMMON_ALLERGENS.find(
        (a) => a.id === selectedAllergen,
      )?.name;
      AccessibilityInfo.announceForAccessibility(
        `Select severity for ${name} allergy`,
      );
    }
  }, [selectedAllergen]);

  const toggleAllergen = (allergenId: string) => {
    const existing = data.allergies.find((a) => a.name === allergenId);
    if (existing) {
      updateData({
        allergies: data.allergies.filter((a) => a.name !== allergenId),
      });
    } else {
      // A second tap on the same allergen closes its question.
      setSelectedAllergen((open) => (open === allergenId ? null : allergenId));
      setError(null);
    }
  };

  const setSeverity = (severity: "mild" | "moderate" | "severe") => {
    if (selectedAllergen) {
      const filtered = data.allergies.filter(
        (a) => a.name !== selectedAllergen,
      );
      updateData({
        allergies: [...filtered, { name: selectedAllergen, severity }],
      });
      setSelectedAllergen(null);
      setError(null);
    }
  };

  const handleContinue = () => {
    // An allergen without a severity isn't saved yet, so moving on would
    // drop it without a word.
    if (selectedAllergen) {
      setError(missingSeverityMessage(selectedAllergen));
      setShakeKey((k) => k + 1);
      haptics.notification(Haptics.NotificationFeedbackType.Error);
      // To the allergen's own row, not its question: a second tap on the row
      // is the way to cancel.
      const rowTop = rowTops.current[selectedAllergen];
      if (rowTop !== undefined) {
        scrollRef.current?.scrollTo({
          y: Math.max(0, gridTop.current + rowTop - Spacing.md),
          animated: true,
        });
      }
      return;
    }
    nextStep();
  };

  const getAllergenSeverity = (allergenId: string) => {
    return data.allergies.find((a) => a.name === allergenId)?.severity;
  };

  const isAllergenSelected = (allergenId: string) => {
    return data.allergies.some((a) => a.name === allergenId);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      <ScrollView
        ref={scrollRef}
        onScroll={(e) => {
          scrollOffset.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        onLayout={(e) => {
          viewportHeight.current = e.nativeEvent.layout.height;
        }}
        style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingTop: Spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <ThemedText type="h3" style={styles.title}>
            Any Food Allergies?
          </ThemedText>
          <ThemedText
            type="body"
            style={[styles.subtitle, { color: theme.textSecondary }]}
          >
            Select any allergens and we&apos;ll help you avoid them. This is
            important for your safety.
          </ThemedText>
        </View>

        <View
          style={styles.allergensGrid}
          onLayout={(e) => {
            gridTop.current = e.nativeEvent.layout.y;
          }}
        >
          {COMMON_ALLERGENS.map((allergen) => {
            const selected = isAllergenSelected(allergen.id);
            const severity = getAllergenSeverity(allergen.id);
            return (
              <React.Fragment key={allergen.id}>
                <SelectableTile
                  shape="row"
                  onPress={() => toggleAllergen(allergen.id)}
                  onLayout={(e) => {
                    rowTops.current[allergen.id] = e.nativeEvent.layout.y;
                  }}
                  // Selection is spoken by the checkbox's checked state, not the label.
                  accessibilityLabel={`${allergen.name}${selected && severity ? `, severity: ${severity}` : ""}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  style={[
                    styles.allergenItem,
                    {
                      backgroundColor: selected
                        ? onboardingSelectedFill(theme.link, isDark)
                        : theme.backgroundDefault,
                      borderColor: selected ? theme.link : theme.border,
                    },
                  ]}
                >
                  <ThemedText
                    type="body"
                    style={{
                      fontFamily: selected
                        ? FontFamily.semiBold
                        : FontFamily.regular,
                    }}
                  >
                    {allergen.name}
                  </ThemedText>
                  {severity ? (
                    // The check stays beside the severity badge, so a
                    // selected row reads the same with or without a severity.
                    <View style={styles.selectedTrail}>
                      <View
                        style={[
                          styles.severityBadge,
                          {
                            backgroundColor: getSeveritySolidBadgeColors(
                              severity,
                              theme,
                            ).fill,
                          },
                        ]}
                      >
                        <ThemedText
                          type="caption"
                          style={{
                            color: getSeveritySolidBadgeColors(severity, theme)
                              .text,
                            fontFamily: FontFamily.semiBold,
                          }}
                        >
                          {getSeverityBadgeLabel(severity)}
                        </ThemedText>
                      </View>
                      <Feather name="check" size={18} color={theme.link} />
                    </View>
                  ) : selected ? (
                    <Feather name="check" size={18} color={theme.link} />
                  ) : (
                    <View
                      style={[
                        styles.checkbox,
                        { borderColor: theme.textSecondary },
                      ]}
                    />
                  )}
                </SelectableTile>
                {selectedAllergen === allergen.id ? (
                  <View
                    accessibilityLiveRegion="polite"
                    onLayout={(e) => {
                      const { y, height } = e.nativeEvent.layout;
                      const top = gridTop.current + y;
                      const target = scrollToReveal(
                        { top, bottom: top + height },
                        {
                          offset: scrollOffset.current,
                          viewport: viewportHeight.current,
                          bottomInset: ONBOARDING_FOOTER_FADE_HEIGHT,
                        },
                        Spacing.md,
                      );
                      if (target !== null) {
                        scrollRef.current?.scrollTo({
                          y: target,
                          animated: true,
                        });
                      }
                    }}
                    style={[
                      styles.severityModal,
                      { backgroundColor: theme.backgroundDefault },
                    ]}
                  >
                    <ThemedText
                      type="body"
                      style={{
                        fontFamily: FontFamily.semiBold,
                        marginBottom: Spacing.md,
                      }}
                    >
                      How severe is your{" "}
                      {
                        COMMON_ALLERGENS.find((a) => a.id === selectedAllergen)
                          ?.name
                      }{" "}
                      allergy?
                    </ThemedText>
                    <View style={styles.severityOptions}>
                      {SEVERITY_OPTIONS.map((option) => (
                        <SelectableTile
                          shape="row"
                          key={option.value}
                          onPress={() => setSeverity(option.value)}
                          accessibilityLabel={`${option.label}: ${option.description}`}
                          accessibilityRole="button"
                          style={[
                            styles.severityOption,
                            {
                              backgroundColor:
                                option.value === "severe"
                                  ? withOpacity(theme.error, 0.08)
                                  : option.value === "moderate"
                                    ? withOpacity(theme.warning, 0.08)
                                    : withOpacity(theme.success, 0.08),
                              borderColor:
                                option.value === "severe"
                                  ? theme.error
                                  : option.value === "moderate"
                                    ? theme.warning
                                    : theme.success,
                            },
                          ]}
                        >
                          <ThemedText
                            type="body"
                            style={{ fontFamily: FontFamily.semiBold }}
                          >
                            {option.label}
                          </ThemedText>
                          <ThemedText
                            type="caption"
                            style={{ color: theme.textSecondary }}
                          >
                            {option.description}
                          </ThemedText>
                        </SelectableTile>
                      ))}
                    </View>
                  </View>
                ) : null}
              </React.Fragment>
            );
          })}
        </View>
      </ScrollView>

      <View
        style={[styles.footer, { paddingBottom: insets.bottom + Spacing.xl }]}
      >
        <OnboardingFooterFade />
        <InlineError
          message={error}
          shakeKey={shakeKey}
          style={{ marginBottom: Spacing.md }}
        />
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
          <Button onPress={handleContinue} style={styles.continueButton}>
            {data.allergies.length > 0 || selectedAllergen
              ? "Continue"
              : "No Allergies"}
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
  allergensGrid: {
    gap: Spacing.md,
  },
  allergenItem: {
    flexDirection: "row",
    // At large text the severity drops under the name.
    flexWrap: "wrap",
    gap: Spacing.sm,
    alignItems: "center",
    justifyContent: "space-between",
    padding: Spacing.lg,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.xs,
    borderWidth: 2,
  },
  selectedTrail: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  severityBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  severityModal: {
    padding: Spacing.lg,
    borderRadius: BorderRadius.md,
  },
  severityOptions: {
    gap: Spacing.sm,
  },
  severityOption: {
    padding: Spacing.md,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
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
