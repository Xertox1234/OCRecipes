import React from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/Chip";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { allergySeverities } from "@shared/constants/allergens";
import type {
  AllergyCardEdits,
  AllergyCardPayload,
} from "@shared/schemas/coach-write-cards";
import { saveCardTitle } from "./save-card-utils";

interface Props {
  payload: AllergyCardPayload;
  edits: AllergyCardEdits;
  onEdit: (e: AllergyCardEdits) => void;
  /** The card's heading says it already (the new home). */
  titled?: boolean;
}

const SEVERITY_LABEL = {
  mild: "Mild",
  moderate: "Moderate",
  severe: "Severe",
} as const;

/**
 * The allergy card's controls (Coach roadmap T1): the allergen the Coach
 * heard, and the severity, which only the user chooses. The card cannot be
 * saved until one is picked.
 */
export function AllergyWriteCard({ payload, edits, onEdit, titled }: Props) {
  const { theme } = useTheme();
  const question = "How severe is it?";

  return (
    <View>
      {titled ? null : (
        <ThemedText type="body">
          {saveCardTitle("allergy", payload, edits)}
        </ThemedText>
      )}
      <View
        style={titled ? styles.first : styles.group}
        accessibilityRole="radiogroup"
        accessibilityLabel={question}
      >
        {/* The new card's part asks it in its title. Hidden on Android only:
            the labelled group is read there, and iOS drops the group's label. */}
        {titled ? null : (
          <ThemedText
            type="caption"
            style={{ color: theme.textSecondary }}
            importantForAccessibility="no"
          >
            {question}
          </ThemedText>
        )}
        <View style={styles.chips}>
          {allergySeverities.map((severity) => (
            <Chip
              key={severity}
              label={SEVERITY_LABEL[severity]}
              // Grey "filter" chips look switched off beside the other cards.
              variant={titled ? "outline" : "filter"}
              selected={edits.severity === severity}
              accessibilityRole="radio"
              style={styles.chip}
              onPress={() => onEdit({ ...edits, severity })}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: Spacing.sm, gap: Spacing.xs },
  first: { gap: Spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
  chip: { minHeight: 44, justifyContent: "center" },
});
