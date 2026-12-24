import React, { useState } from "react";
import { StyleSheet, View, ScrollView, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { TextInput } from "@/components/TextInput";
import { Chip } from "@/components/Chip";
import { InlineError } from "@/components/InlineError";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { parseDecimalInput } from "@/lib/number-input";
import { Spacing, FontFamily } from "@/constants/theme";
import { pressSpringConfig } from "@/constants/animations";
import { OPTION_MATCH_TOLERANCE } from "@/components/nutrition/nutrition-detail-utils";

interface ServingOption {
  label: string;
  grams: number;
}

interface ServingControlsProps {
  servingOptions: ServingOption[];
  servingSizeGrams: number | null;
  setServingSizeGrams: (grams: number) => void;
  servingQuantity: number;
  setServingQuantity: (quantity: number) => void;
  showCustomInput: boolean;
  setShowCustomInput: (show: boolean) => void;
  customGramsInput: string;
  setCustomGramsInput: (input: string) => void;
  /**
   * `grams` is nullable because a serving of unknown weight is a real state —
   * see the hook's implementation, which scales the per-serving baseline by
   * quantity when no gram basis exists.
   */
  recalculateNutrition: (grams: number | null, quantity: number) => void;
}

const CUSTOM_GRAMS_ERROR = "Enter an amount above 0 g";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function StepperButton({
  icon,
  onPress,
  accessibilityLabel,
}: {
  icon: "minus" | "plus";
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      style={[
        styles.stepperButton,
        // Raised surface + outline: the old tint sat a shade off the
        // page and read as disabled.
        { backgroundColor: theme.surface, borderColor: theme.border },
        animatedStyle,
      ]}
      onPressIn={() => {
        if (!reducedMotion) {
          scale.set(withSpring(0.95, pressSpringConfig));
        }
      }}
      onPressOut={() => {
        if (!reducedMotion) {
          scale.set(withSpring(1, pressSpringConfig));
        }
      }}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
    >
      <Feather name={icon} size={18} color={theme.text} accessible={false} />
    </AnimatedPressable>
  );
}

export const ServingControls = React.memo(function ServingControls({
  servingOptions,
  servingSizeGrams,
  setServingSizeGrams,
  servingQuantity,
  setServingQuantity,
  showCustomInput,
  setShowCustomInput,
  customGramsInput,
  setCustomGramsInput,
  recalculateNutrition,
}: ServingControlsProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const [customGramsError, setCustomGramsError] = useState<string | null>(null);

  const commitCustomGrams = () => {
    // Nothing typed yet is not a refusal.
    if (customGramsInput.trim() === "") return;
    const parsed = parseDecimalInput(customGramsInput);
    if (parsed !== null && parsed > 0) {
      setCustomGramsError(null);
      setServingSizeGrams(parsed);
      recalculateNutrition(parsed, servingQuantity);
      return;
    }
    haptics.notification(Haptics.NotificationFeedbackType.Error);
    setCustomGramsError(CUSTOM_GRAMS_ERROR);
  };

  return (
    <View style={styles.container}>
      {/* Serving Size — left out when no gram amount can be scaled to */}
      {servingOptions.length > 0 ? (
        <View style={styles.servingSection}>
          <ThemedText type="small" style={styles.servingSectionLabel}>
            Serving Size
          </ThemedText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.servingChips}
            accessibilityRole="radiogroup"
            accessibilityLabel="Serving size"
          >
            {servingOptions.map((opt) => {
              const isActive =
                !showCustomInput &&
                servingSizeGrams !== null &&
                Math.abs(servingSizeGrams - opt.grams) < OPTION_MATCH_TOLERANCE;
              return (
                <Chip
                  key={opt.grams}
                  label={opt.label}
                  variant="tab"
                  selected={isActive}
                  style={styles.servingChip}
                  onPress={() => {
                    // The hidden field's refusal goes with it, so reopening
                    // Custom starts clean.
                    setCustomGramsError(null);
                    setShowCustomInput(false);
                    setServingSizeGrams(opt.grams);
                    recalculateNutrition(opt.grams, servingQuantity);
                  }}
                  accessibilityLabel={`Set serving to ${opt.label}`}
                  accessibilityRole="radio"
                />
              );
            })}
            {/* Custom option */}
            <Chip
              label="Custom"
              variant="tab"
              selected={showCustomInput}
              style={styles.servingChip}
              onPress={() => {
                setShowCustomInput(true);
              }}
              accessibilityLabel="Enter custom serving size"
              accessibilityRole="radio"
            />
          </ScrollView>

          {showCustomInput ? (
            <View style={styles.customInputRow}>
              <TextInput
                containerStyle={styles.customInput}
                value={customGramsInput}
                onChangeText={setCustomGramsInput}
                onBlur={commitCustomGrams}
                // The InlineError below announces the message; repeating it as
                // this field's errorMessage made VoiceOver read it twice.
                error={customGramsError !== null}
                placeholder="grams"
                keyboardType="decimal-pad"
                returnKeyType="done"
                accessibilityLabel="Custom serving size in grams"
              />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                g
              </ThemedText>
            </View>
          ) : null}
          {showCustomInput ? (
            <InlineError
              message={customGramsError}
              style={styles.customInputError}
            />
          ) : null}
        </View>
      ) : null}

      {/* Servings quantity */}
      <View style={styles.quantityRow}>
        <ThemedText type="small" style={styles.servingSectionLabel}>
          Servings
        </ThemedText>
        <View style={styles.quantityStepper}>
          <StepperButton
            icon="minus"
            onPress={() => {
              const next = Math.max(0.5, servingQuantity - 0.5);
              setServingQuantity(next);
              // Unconditional: `recalculateNutrition` now handles a null serving
              // weight by scaling the per-serving baseline. The old truthiness
              // guard existed because passing null computed `(null / 100) * qty`
              // — zero — so it skipped instead, freezing the values while the
              // counter climbed. `servings` is never applied server-side, so a
              // frozen card logs one serving while the stepper reads two.
              recalculateNutrition(servingSizeGrams, next);
              haptics.selection();
            }}
            accessibilityLabel="Decrease serving quantity"
          />
          <ThemedText style={styles.quantityValue}>
            {servingQuantity % 1 === 0
              ? servingQuantity
              : servingQuantity.toFixed(1)}
          </ThemedText>
          <StepperButton
            icon="plus"
            onPress={() => {
              const next = servingQuantity + 0.5;
              setServingQuantity(next);
              // Unconditional — see the decrement handler above.
              recalculateNutrition(servingSizeGrams, next);
              haptics.selection();
            }}
            accessibilityLabel="Increase serving quantity"
          />
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    marginBottom: Spacing["2xl"],
  },
  servingSection: {
    marginBottom: Spacing.xl,
  },
  servingSectionLabel: {
    fontFamily: FontFamily.medium,
    marginBottom: Spacing.sm,
  },
  servingChips: {
    flexDirection: "row",
    gap: Spacing.sm,
    paddingRight: Spacing.sm,
  },
  servingChip: {
    minHeight: 44,
  },
  customInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  customInput: {
    flex: 1,
  },
  customInputError: {
    marginTop: Spacing.sm,
  },
  quantityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  quantityStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  quantityValue: {
    fontSize: 18,
    fontFamily: FontFamily.semiBold,
    minWidth: 32,
    textAlign: "center",
  },
});
