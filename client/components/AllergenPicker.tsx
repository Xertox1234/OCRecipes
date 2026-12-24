import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { stackCardRow } from "@/components/kit/display-utils";
import { SelectableTile } from "@/components/SelectableTile";
import { useTheme } from "@/hooks/useTheme";
import {
  getSeverityBadgeLabel,
  getSeveritySolidBadgeColors,
} from "@/components/allergen-badge-utils";
import {
  Spacing,
  BorderRadius,
  withOpacity,
  FontFamily,
} from "@/constants/theme";
import {
  COMMON_ALLERGENS,
  SEVERITY_OPTIONS,
} from "@/constants/dietary-options";
import type { Allergy } from "@shared/schema";

type Severity = Allergy["severity"];

interface AllergenGridProps {
  allergies: Allergy[];
  /** The allergen waiting for its severity, or null. */
  pendingAllergen: string | null;
  onToggle: (allergenId: string) => void;
  onSeverity: (severity: Severity) => void;
  disabled?: boolean;
}

/**
 * The allergen chips and the severity choice, driven entirely by its props.
 * The dietary-profile form feeds it from `useDietaryProfileForm` (which also
 * opens the choice for the Coach's add-allergen hand-off); `AllergenPicker`
 * below feeds it from local state. The chips tick `selection()` themselves
 * (SelectableTile), so nothing here buzzes.
 */
export function AllergenGrid({
  allergies,
  pendingAllergen,
  onToggle,
  onSeverity,
  disabled,
}: AllergenGridProps) {
  const { theme } = useTheme();
  const pendingName = COMMON_ALLERGENS.find(
    (a) => a.id === pendingAllergen,
  )?.name;

  // The severity choice mounts below the whole grid, far from the chip that
  // opened it, so say so. Both platforms: nothing here is a live region. Keyed
  // on the allergen, so switching to another one re-asks; silent on close.
  const askedRef = useRef<string | null>(null);
  useEffect(() => {
    if (pendingName && askedRef.current !== pendingName) {
      AccessibilityInfo.announceForAccessibility(
        `Choose a severity for ${pendingName}`,
      );
    }
    askedRef.current = pendingName ?? null;
  }, [pendingName]);

  const stacked = stackCardRow(useWindowDimensions().fontScale);

  const severityColor = (severity: Severity | undefined) =>
    severity === "severe"
      ? theme.error
      : severity === "moderate"
        ? theme.warning
        : theme.success;

  return (
    <View>
      <View style={styles.optionsGrid}>
        {COMMON_ALLERGENS.map((allergen) => {
          const allergy = allergies.find((a) => a.name === allergen.id);
          const selected = !!allergy;
          return (
            <SelectableTile
              shape="chip"
              key={allergen.id}
              onPress={() => onToggle(allergen.id)}
              disabled={disabled}
              // The badge is hidden from screen readers, so say the severity here.
              accessibilityLabel={
                allergy
                  ? `${allergen.name}, ${allergy.severity}`
                  : allergen.name
              }
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected, disabled: !!disabled }}
              style={[
                styles.optionChip,
                stacked && selected && styles.optionChipStacked,
                {
                  backgroundColor: selected
                    ? withOpacity(severityColor(allergy?.severity), 0.12)
                    : theme.backgroundDefault,
                  borderColor: selected
                    ? severityColor(allergy?.severity)
                    : theme.border,
                },
              ]}
            >
              <ThemedText
                type="small"
                style={{
                  fontFamily: selected
                    ? FontFamily.semiBold
                    : FontFamily.regular,
                }}
              >
                {allergen.name}
              </ThemedText>
              {allergy && (
                <View
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[
                    styles.severityBadge,
                    {
                      backgroundColor: getSeveritySolidBadgeColors(
                        allergy.severity,
                        theme,
                      ).fill,
                    },
                  ]}
                >
                  <ThemedText
                    type="caption"
                    style={{
                      color: getSeveritySolidBadgeColors(
                        allergy.severity,
                        theme,
                      ).text,
                      fontFamily: FontFamily.semiBold,
                    }}
                  >
                    {getSeverityBadgeLabel(allergy.severity)}
                  </ThemedText>
                </View>
              )}
            </SelectableTile>
          );
        })}
      </View>

      {pendingAllergen && (
        <View
          style={[
            styles.severityModal,
            { backgroundColor: theme.backgroundDefault },
          ]}
        >
          <ThemedText
            type="body"
            accessibilityRole="header"
            style={{ fontFamily: FontFamily.semiBold }}
          >
            Severity for {pendingName}?
          </ThemedText>
          <View
            style={[
              styles.severityOptions,
              stacked && styles.severityOptionsStacked,
            ]}
          >
            {SEVERITY_OPTIONS.map((option) => (
              <SelectableTile
                key={option.value}
                onPress={() => onSeverity(option.value)}
                disabled={disabled}
                accessibilityLabel={`${option.label} for ${pendingName}: ${option.description}`}
                accessibilityRole="button"
                style={[
                  styles.severityOption,
                  !stacked && styles.severityOptionInRow,
                  {
                    backgroundColor: withOpacity(
                      severityColor(option.value),
                      0.08,
                    ),
                    borderColor: severityColor(option.value),
                  },
                ]}
              >
                <ThemedText
                  type="small"
                  style={{ fontFamily: FontFamily.semiBold }}
                >
                  {option.label}
                </ThemedText>
              </SelectableTile>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

interface AllergenPickerProps {
  value: Allergy[];
  onChange: (next: Allergy[]) => void;
  /**
   * The allergen whose severity question is open, or null once it is answered
   * or cancelled. It is not in `value` yet, so a form must not save over it.
   */
  onPendingChange?: (allergenId: string | null) => void;
  disabled?: boolean;
}

/**
 * Allergy chips with a severity choice, for a form that keeps its own list
 * (the family-profile form). Tapping a chosen allergen removes it; tapping a
 * new one asks for the severity, and only then reports the new list. A second
 * tap on that one closes its question.
 */
export function AllergenPicker({
  value,
  onChange,
  onPendingChange,
  disabled,
}: AllergenPickerProps) {
  const [pending, setPending] = useState<string | null>(null);
  const changePending = (next: string | null) => {
    setPending(next);
    onPendingChange?.(next);
  };

  return (
    <AllergenGrid
      allergies={value}
      pendingAllergen={pending}
      disabled={disabled}
      onToggle={(allergenId) => {
        if (value.some((a) => a.name === allergenId)) {
          onChange(value.filter((a) => a.name !== allergenId));
        } else {
          changePending(pending === allergenId ? null : allergenId);
        }
      }}
      onSeverity={(severity) => {
        if (!pending) return;
        onChange([
          ...value.filter((a) => a.name !== pending),
          { name: pending, severity },
        ]);
        changePending(null);
      }}
    />
  );
}

const styles = StyleSheet.create({
  optionsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  optionChip: {
    flexDirection: "row",
    flexWrap: "wrap",
    maxWidth: "100%",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  // At large text the severity goes under the name instead of off the screen;
  // two lines in a full pill would run over its rounded ends.
  optionChipStacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    borderRadius: BorderRadius.card,
  },
  // Sized by its text, so a larger font setting never clips the word.
  severityBadge: {
    minHeight: 18,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  severityModal: {
    marginTop: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  severityOptions: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  // One choice per line at large text: side by side they broke mid-word.
  severityOptionsStacked: { flexDirection: "column" },
  severityOptionInRow: { flex: 1 },
  severityOption: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    alignItems: "center",
  },
});
