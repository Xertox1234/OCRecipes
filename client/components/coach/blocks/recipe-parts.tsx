/** The ingredients and the steps, as a recipe card's parts show them. */
import React from "react";
import { StyleSheet, View } from "react-native";

import { KitText, type ExpandCardPart } from "@/components/kit";
import { Spacing } from "@/constants/theme";

export const ingredientsPart = (lines: readonly string[]): ExpandCardPart => ({
  id: "ingredients",
  title: "Ingredients",
  count: String(lines.length),
  content: (
    <>
      {lines.map((line, i) => (
        <View key={i} style={styles.line}>
          <KitText>{line}</KitText>
        </View>
      ))}
    </>
  ),
});

export const stepsPart = (steps: readonly string[]): ExpandCardPart => ({
  id: "steps",
  title: "Steps",
  count: String(steps.length),
  content: (
    <>
      {steps.map((step, i) => (
        <View
          key={i}
          style={[styles.line, styles.step]}
          accessible
          accessibilityLabel={`Step ${i + 1}. ${step}`}
        >
          <KitText variant="secondary">{`${i + 1}`}</KitText>
          <View style={styles.share}>
            <KitText>{step}</KitText>
          </View>
        </View>
      ))}
    </>
  ),
});

const styles = StyleSheet.create({
  line: { paddingVertical: Spacing.xs },
  step: { flexDirection: "row", gap: Spacing.sm },
  share: { flex: 1 },
});
