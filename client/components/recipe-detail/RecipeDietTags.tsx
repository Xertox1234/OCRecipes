import React from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
  LINK_TEXT_TINT_OPACITY,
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
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.tag,
        {
          backgroundColor:
            fill ?? withOpacity(theme.link, LINK_TEXT_TINT_OPACITY),
        },
      ]}
    >
      <ThemedText style={[styles.tagText, { color: theme.link }]}>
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
