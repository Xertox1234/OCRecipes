/** What the Today page and the Coach's day card draw alike. */
import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, Stat } from "@/components/kit";
import { FontFamily, Spacing } from "@/constants/theme";
import type { DayLogHead, DayLogRow } from "./day-log-utils";
import { stackCardRow } from "./write-cards/write-card-utils";

export function DayMacros({
  macros,
  tile,
}: {
  macros: DayLogHead["macros"];
  /** Each on a tile, for a filled card. */
  tile?: boolean;
}) {
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View
      style={[styles.macros, stacked && styles.stacked]}
      testID="day-log-macros"
    >
      {macros.map(({ key, ...macro }) => (
        <View key={key} style={[styles.macro, !stacked && styles.share]}>
          <Stat {...macro} accent={key} tile={tile} />
        </View>
      ))}
    </View>
  );
}

/** A meal, with "Log it" or "Undo" beside it. */
export function DayMeal({
  row,
  disabled,
  onSecondary,
  onPress,
}: {
  row: DayLogRow;
  disabled: boolean;
  /** On a filled card. */
  onSecondary?: boolean;
  onPress: (row: DayLogRow, id: number) => void;
}) {
  // Side by side at the accessibility text sizes, the amount and the button
  // left the meal's name one letter wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const id = row.planItemId;
  const logging = row.action === "log";
  return (
    <View style={[styles.row, stacked && styles.stacked]}>
      <View
        accessible
        accessibilityLabel={row.spoken}
        style={stacked ? undefined : styles.meal}
      >
        <View style={stacked ? undefined : styles.share}>
          {row.caption ? (
            <KitText variant="caption">{row.caption}</KitText>
          ) : null}
          <ThemedText type="small" style={styles.strong}>
            {row.name}
          </ThemedText>
        </View>
        {row.calories ? (
          <ThemedText type="small" style={styles.strong}>
            {row.calories}
          </ThemedText>
        ) : null}
      </View>
      {row.action === null || id === null ? null : (
        <Button
          variant={logging ? "outline" : "ghost"}
          size="compact"
          onSecondary={onSecondary}
          haptic="confirm"
          disabled={disabled}
          onPress={() => onPress(row, id)}
          accessibilityLabel={
            logging ? `Log ${row.name}` : `Undo logging ${row.name}`
          }
        >
          {logging ? "Log it" : "Undo"}
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  macros: { flexDirection: "row", gap: Spacing.sm },
  // A row of its own, so the tile's `flex: 1` fills the width, not the height.
  macro: { flexDirection: "row" },
  share: { flex: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 56,
    paddingVertical: Spacing.xs,
  },
  meal: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
});
