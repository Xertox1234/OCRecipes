/**
 * The Coach's grocery list (Coach v2 Phase 4, step 6): how much is in the cart
 * and the first items still to buy. The new Coach home draws it for a
 * `grocery_list` block, whose saved items stand in until the live list loads.
 */
import React, { useContext, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";
import { coachCardSurface } from "./coach-card-style";
import { CoachGroceryContext } from "../coach-grocery-context";
import GroceryUndoLine from "../GroceryUndoLine";
import GroceryRows, { ALL_IN_CART } from "../GroceryRows";
import { cardItems, groceryWords, moreItems } from "./grocery-list-utils";
import { useGroceryListView, useSayFailed } from "./useLivingCards";
import { stackCardRow } from "./write-cards/write-card-utils";

const FAILED = "Your list didn't load.";
const DELETED = "This list was deleted.";
const NEXT_ITEMS_MS = 1500;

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
  const { head, items, status, failed, retry } = useGroceryListView(
    listId,
    snapshot,
  );
  // The items here when one was last touched (`cardItems`).
  const [held, setHeld] = useState<number[]>([]);
  const home = useContext(CoachGroceryContext);
  const openRef = useRef<ViewInstance>(null);
  useSayFailed(status, status === "deleted" ? DELETED : FAILED);
  // Every row held is ticked: name the ones to move on to, after a moment to
  // put a wrong tap right.
  const next =
    items && held.length > 0 && cardItems(items, held).every((i) => i.isChecked)
      ? cardItems(items)
          .map((i) => i.name)
          .join(", ")
      : "";
  useEffect(() => {
    if (!next) return;
    const timer = setTimeout(() => {
      setHeld([]);
      AccessibilityInfo.announceForAccessibility(`Next: ${next}`);
    }, NEXT_ITEMS_MS);
    return () => clearTimeout(timer);
  }, [next]);
  const card = [styles.card, coachCardSurface(theme)];

  if (status === "deleted") {
    return (
      <View style={card}>
        <KitText>{DELETED}</KitText>
      </View>
    );
  }

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onSecondary onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!head) {
    return status === "failed" ? (
      <View style={card}>
        <KitText>{FAILED}</KitText>
        {tryAgain}
      </View>
    ) : (
      <SkeletonCard label="Loading your grocery list" lines={3} />
    );
  }

  const live = items && cardItems(items, held);
  const saved = live ? [] : cardItems(snapshot?.items ?? []);
  const shown = live ?? saved;
  const more = moreItems(head, shown);
  return (
    <View style={card} testID="grocery-list">
      <View style={[styles.head, stacked && styles.stacked]}>
        <ThemedText
          type="h4"
          accessibilityRole="header"
          style={stacked ? undefined : styles.share}
        >
          {head.title}
        </ThemedText>
        {head.total > 0 ? (
          <KitText variant="secondary">
            {`${head.bought} of ${head.total} in the cart`}
          </KitText>
        ) : null}
      </View>
      {live && live.length > 0 ? (
        <GroceryRows
          listId={listId}
          items={live}
          left={head.total - head.bought}
          onTouched={() => {
            setHeld(live.map((item) => item.id));
            home?.removal.dismissUndo();
          }}
        />
      ) : null}
      {saved.length > 0 ? (
        <View style={[styles.rows, { backgroundColor: theme.surface }]}>
          {saved.map((item, i) => (
            <SavedItem
              key={item.id}
              item={item}
              first={i === 0}
              stacked={stacked}
            />
          ))}
        </View>
      ) : null}
      {shown.length === 0 ? (
        <KitText>
          {head.total > 0 ? ALL_IN_CART : "This list is empty."}
        </KitText>
      ) : more ? (
        <KitText variant="secondary">{more}</KitText>
      ) : null}
      {status === "reply" ? (
        <KitText variant="caption">{"As of the Coach's reply"}</KitText>
      ) : null}
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      <GroceryUndoLine listId={listId} />
      {tryAgain}
      {home ? (
        <Button
          ref={openRef}
          size="compact"
          onPress={() => {
            // Not to read its next items out from behind the full list.
            setHeld([]);
            home.open(listId, openRef);
          }}
        >
          Open the full list
        </Button>
      ) : null}
    </View>
  );
}

/** Not to be changed: the list may be different by now. */
function SavedItem({
  item,
  first,
  stacked,
}: {
  item: GroceryListBlock["snapshot"]["items"][number];
  first: boolean;
  stacked: boolean;
}) {
  const { theme } = useTheme();
  const { amount, spoken } = groceryWords(item);
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={[
        styles.item,
        !first && [styles.divided, { borderTopColor: theme.border }],
        stacked && styles.stacked,
      ]}
    >
      <ThemedText style={stacked ? undefined : styles.share}>
        {item.name}
      </ThemedText>
      {amount ? (
        <ThemedText
          type="small"
          style={[styles.strong, { color: theme.textSecondary }]}
        >
          {amount}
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
