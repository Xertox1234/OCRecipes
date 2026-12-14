import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  Shadows,
  withOpacity,
} from "@/constants/theme";
import foodFactsData from "@/data/food-facts.json";

interface FoodFact {
  ingredient: string;
  text: string;
}

// Pre-lowercase keys at module load time to avoid repeated toLowerCase() calls
const factEntries = Object.entries(
  foodFactsData as Record<string, string[]>,
).map(([key, facts]) => ({ key: key.toLowerCase(), facts }));

export function getFactsForIngredients(
  ingredientNames: string[],
  maxFacts = 3,
): FoodFact[] {
  const seen = new Set<string>();
  const results: FoodFact[] = [];

  for (const name of ingredientNames) {
    if (results.length >= maxFacts) break;
    const lower = name.toLowerCase();

    for (const { key, facts } of factEntries) {
      if (results.length >= maxFacts) break;
      if (!lower.includes(key)) continue;

      for (const text of facts) {
        if (results.length >= maxFacts) break;
        if (seen.has(text)) continue;
        seen.add(text);
        results.push({ ingredient: key, text });
      }
    }
  }

  return results;
}

export function FoodFacts({ ingredientNames }: { ingredientNames: string[] }) {
  const { theme, isDark } = useTheme();

  const facts = useMemo(
    () => getFactsForIngredients(ingredientNames),
    [ingredientNames],
  );

  if (facts.length === 0) return null;

  return (
    <View
      style={styles.section}
      role="group"
      accessibilityLabel={`Interesting food facts, ${facts.length} ${facts.length === 1 ? "fact" : "facts"}`}
    >
      <ThemedText style={styles.sectionTitle} accessibilityRole="header">
        Food Facts
      </ThemedText>
      <View
        style={[
          styles.factList,
          { backgroundColor: theme.surface },
          isDark
            ? // Dark: surface sits close to the page; a brighter edge lifts it.
              { borderWidth: 1, borderColor: withOpacity(theme.text, 0.16) }
            : Shadows.small,
        ]}
      >
        {facts.map((fact, i) => (
          <View
            key={i}
            style={[
              styles.factRow,
              i > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: theme.border,
              },
            ]}
            accessible
            accessibilityLabel={`Food fact: ${fact.text}`}
          >
            <Feather
              name="zap"
              size={14}
              color={theme.warning}
              style={styles.factIcon}
              accessible={false}
            />
            <ThemedText style={styles.factText}>{fact.text}</ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: FontFamily.semiBold,
    marginBottom: Spacing.md,
  },
  factList: {
    borderRadius: BorderRadius.card,
    paddingHorizontal: Spacing.md,
  },
  factRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: Spacing.md,
  },
  factIcon: {
    marginRight: Spacing.sm,
    marginTop: 3,
  },
  factText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
});
