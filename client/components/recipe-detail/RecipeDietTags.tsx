import React from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";

interface RecipeDietTagsProps {
  tags: string[];
  /** Pill fill when the tags sit on a `backgroundSecondary` card, where the
   *  default tint leaves the label under AA. */
  fill?: string;
}

export function RecipeDietTags({ tags, fill }: RecipeDietTagsProps) {
  return (
    <View style={styles.tagRow}>
      {tags.map((tag) => (
        <TagPill key={tag} tag={tag} fill={fill} />
      ))}
    </View>
  );
}

function TagPill({ tag, fill }: { tag: string; fill?: string }) {
  const { theme, isDark } = useTheme();

  return (
    <View
      style={[
        styles.tag,
        {
          backgroundColor:
            // Neutral: the allergen chips above carry the colour.
            fill ?? withOpacity(theme.text, isDark ? 0.12 : 0.06),
        },
      ]}
    >
      {/* A caller's own fill (the Coach chat card) keeps the link-coloured
          label it had; the detail screen's neutral tag gets grey text. */}
      <ThemedText
        style={[
          styles.tagText,
          { color: fill ? theme.link : theme.textSecondary },
        ]}
      >
        {tag}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  tagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    marginBottom: Spacing.xl,
  },
  tag: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.tag,
  },
  tagText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
});
