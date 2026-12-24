import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import { stackCardRow } from "./display-utils";
import { Picture } from "./Picture";

interface ListRowProps {
  title: string;
  /** A quieter second line. */
  detail?: string;
  /** At the end of the row: "Tomorrow", "Have it". */
  value?: string;
  /** "good" is green; the words still have to say it. */
  valueTone?: "plain" | "good";
  /** Null shows the empty picture; leave it out for a row without one. */
  pictureUrl?: string | null;
  /** Read aloud instead of the words shown ("calories" for "cal"). */
  spoken?: string;
  /** A button at the end; its own stop for screen readers. */
  action?: React.ReactNode;
  /** The first row of a list has no line above it. */
  first?: boolean;
}

/** One line of a list. Its words are one stop for screen readers. */
export function ListRow({
  title,
  detail,
  value,
  valueTone = "plain",
  pictureUrl,
  spoken,
  action,
  first,
}: ListRowProps) {
  const { theme } = useTheme();
  // Beside each other at the accessibility text sizes, each part would be a
  // few letters wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View
      style={[
        styles.row,
        !first && [styles.divided, { borderTopColor: theme.border }],
        stacked && styles.stacked,
      ]}
    >
      <View
        accessible
        accessibilityLabel={
          spoken ?? [title, detail, value].filter(Boolean).join(", ")
        }
        style={[styles.words, !stacked && styles.share]}
      >
        {pictureUrl === undefined ? null : (
          <Picture url={pictureUrl} size="thumb" />
        )}
        <View style={[styles.lines, stacked && styles.stackedLines]}>
          <View style={!stacked && styles.share}>
            <ThemedText type="small" style={styles.title}>
              {title}
            </ThemedText>
            {detail ? (
              <ThemedText type="caption" style={{ color: theme.textSecondary }}>
                {detail}
              </ThemedText>
            ) : null}
          </View>
          {value ? (
            <ThemedText
              type="small"
              style={[
                styles.value,
                valueTone === "good" && { color: theme.successOnSecondary },
              ]}
            >
              {value}
            </ThemedText>
          ) : null}
        </View>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 52,
    paddingVertical: Spacing.xs,
  },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  words: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  lines: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  stackedLines: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 0,
  },
  share: { flex: 1 },
  title: { fontFamily: FontFamily.medium, fontWeight: "500" },
  value: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
