/**
 * The Coach's grocery list (Coach v2 Phase 4, step 6): how much is in the cart
 * and the first items still to buy. The new Coach home draws it for a
 * `grocery_list` block, whose saved items stand in until the live list loads.
 */
import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";
import { coachCardSurface } from "./coach-card-style";
import { moreItems, type GroceryRow } from "./grocery-list-utils";
import { useGroceryListView, useSayFailed } from "./useLivingCards";
import { stackCardRow } from "./write-cards/write-card-utils";

const FAILED = "Your list didn't load.";

interface Props {
  listId: number;
  /** The items saved with the Coach's reply. */
  snapshot?: GroceryListBlock["snapshot"];
}

export default function GroceryListCard({ listId, snapshot }: Props) {
  const { theme } = useTheme();
  // Beside each other at the accessibility text sizes, a name and its amount
  // would each be a few letters wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const { list, status, failed, retry } = useGroceryListView(listId, snapshot);
  useSayFailed(status, FAILED);
  const card = [styles.card, coachCardSurface(theme)];

  if (status === "deleted") {
    return (
      <View style={card}>
        <KitText>This list was deleted.</KitText>
      </View>
    );
  }

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onSecondary onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!list) {
    return status === "failed" ? (
      <View style={card}>
        <KitText>{FAILED}</KitText>
        {tryAgain}
      </View>
    ) : (
      <SkeletonCard label="Loading your grocery list" lines={3} />
    );
  }

  const more = moreItems(list);
  return (
    <View style={card} testID="grocery-list">
      <View style={[styles.head, stacked && styles.stacked]}>
        <ThemedText
          type="h4"
          accessibilityRole="header"
          style={stacked ? undefined : styles.share}
        >
          {list.title}
        </ThemedText>
        {list.total > 0 ? (
          <KitText variant="secondary">
            {`${list.bought} of ${list.total} in the cart`}
          </KitText>
        ) : null}
      </View>
      {list.rows.length > 0 ? (
        <View style={[styles.rows, { backgroundColor: theme.surface }]}>
          {list.rows.map((row, i) => (
            <View
              key={row.id}
              style={
                i > 0 && [styles.divided, { borderTopColor: theme.border }]
              }
            >
              <Item row={row} stacked={stacked} />
            </View>
          ))}
        </View>
      ) : (
        <KitText>
          {list.total > 0
            ? "Everything is in the cart."
            : "This list is empty."}
        </KitText>
      )}
      {list.rows.length > 0 && more ? (
        <KitText variant="secondary">{more}</KitText>
      ) : null}
      {status === "reply" ? (
        <KitText variant="caption">{"As of the Coach's reply"}</KitText>
      ) : null}
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      {tryAgain}
    </View>
  );
}

function Item({ row, stacked }: { row: GroceryRow; stacked: boolean }) {
  const { theme } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={row.spoken}
      style={[styles.item, stacked && styles.stacked]}
    >
      <ThemedText style={stacked ? undefined : styles.share}>
        {row.name}
      </ThemedText>
      {row.amount ? (
        <ThemedText
          type="small"
          style={[styles.strong, { color: theme.textSecondary }]}
        >
          {row.amount}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.lg, gap: Spacing.md, marginTop: Spacing.sm },
  head: { flexDirection: "row", alignItems: "baseline", gap: Spacing.sm },
  share: { flex: 1 },
  stacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: Spacing.xs,
  },
  rows: { borderRadius: BorderRadius.xs, overflow: "hidden" },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 56,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
