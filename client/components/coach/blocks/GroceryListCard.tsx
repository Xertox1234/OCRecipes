/**
 * The Coach's grocery list: one row with how much is in the cart, which opens
 * to the first items still to buy and to what is in the cart. The new Coach
 * home draws it for a `grocery_list` block, whose saved items stand in until
 * the live list loads. Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 8.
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
import {
  Button,
  ExpandCard,
  KitText,
  Row,
  SkeletonCard,
  Stack,
  type ExpandCardPart,
} from "@/components/kit";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import type { GroceryListBlock } from "@shared/schemas/coach-blocks";
import { CardPressContext } from "../card-press-context";
import { CoachGroceryContext } from "../coach-grocery-context";
import GroceryUndoLine from "../GroceryUndoLine";
import GroceryRows, { ALL_IN_CART } from "../GroceryRows";
import { cardItems, groceryWords, moreToBuy } from "./grocery-list-utils";
import { sayAsOfReply } from "./living-caption-utils";
import { useGroceryListView, useSayFailed } from "./useLivingCards";
import { stackCardRow } from "./write-cards/write-card-utils";

const FAILED = "Your list didn't load.";
const DELETED = "This list was deleted.";
const EMPTY = "This list is empty.";
const NEXT_ITEMS_MS = 1500;
const NONE: number[] = [];

interface Props {
  listId: number;
  /** The items saved with the Coach's reply. */
  snapshot?: GroceryListBlock["snapshot"];
  /** On the newest reply; an older one is drawn once it was opened. */
  live?: boolean;
  cardKey?: string;
  rowRef?: React.Ref<ViewInstance>;
  /** The local day of the reply. */
  saidOn?: string;
}

export default function GroceryListCard({
  listId,
  snapshot,
  live: newest = true,
  cardKey,
  rowRef,
  saidOn,
}: Props) {
  const { head, items, status, failed, retry } = useGroceryListView(
    listId,
    snapshot,
  );
  const today = useLocalToday();
  // The items here when one was last touched (`cardItems`).
  const [held, setHeld] = useState(NONE);
  // Put back from "Got it" a moment ago: still there, so none slides under
  // the next tap.
  const [putBack, setPutBack] = useState(NONE);
  const home = useContext(CoachGroceryContext);
  const onPressed = useContext(CardPressContext);
  const openRef = useRef<ViewInstance>(null);
  const undoRef = useRef<ViewInstance>(null);
  // The item last removed here, not on another card of the same list or in the
  // full one.
  const removedHere = useRef<number | null>(null);
  const onRemove = (itemId: number) => {
    removedHere.current = itemId;
  };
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
      setHeld(NONE);
      AccessibilityInfo.announceForAccessibility(`Next: ${next}`);
    }, NEXT_ITEMS_MS);
    return () => clearTimeout(timer);
  }, [next]);
  useEffect(() => {
    if (putBack.length === 0) return;
    const timer = setTimeout(() => setPutBack(NONE), NEXT_ITEMS_MS);
    return () => clearTimeout(timer);
  }, [putBack]);

  // Under the card, it would come up behind the message line.
  const undo = home?.removal.undo;
  const undoHere = undo?.listId === listId ? undo : null;
  useEffect(() => {
    if (!undoHere?.items.some((item) => item.id === removedHere.current))
      return;
    removedHere.current = null;
    if (undoRef.current) onPressed?.(undoRef.current, undoRef.current);
  }, [undoHere, onPressed]);

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (status === "deleted") {
    return <ExpandCard title={DELETED} parts={[]} rowRef={rowRef} />;
  }
  if (!head) {
    return status === "failed" ? (
      <ExpandCard
        title={FAILED}
        parts={[]}
        rowRef={rowRef}
        actions={tryAgain}
      />
    ) : (
      <SkeletonCard label="Loading your grocery list" lines={3} />
    );
  }

  const left = head.total - head.bought;
  const toBuy = items && cardItems(items, held);
  const saved = toBuy ? [] : cardItems(snapshot?.items ?? []);
  const more = moreToBuy(
    head,
    toBuy ? toBuy.filter((item) => !item.isChecked).length : saved.length,
  );
  const inCart = items?.filter(
    (item) => item.isChecked || putBack.includes(item.id),
  );
  const parts: ExpandCardPart[] =
    head.total === 0
      ? []
      : [
          {
            id: "to-buy",
            title: "To buy",
            count: String(left),
            content: (
              <>
                {toBuy && toBuy.length > 0 ? (
                  <GroceryRows
                    inCard
                    listId={listId}
                    items={toBuy}
                    left={left}
                    onRemove={onRemove}
                    onTouched={() => {
                      setHeld(toBuy.map((item) => item.id));
                      home?.removal.dismissUndo();
                    }}
                  />
                ) : null}
                {saved.length > 0 ? <SavedItems items={saved} /> : null}
                {(toBuy ?? saved).length === 0 && left === 0 ? (
                  <KitText>{ALL_IN_CART}</KitText>
                ) : null}
                {more ? <KitText variant="secondary">{more}</KitText> : null}
              </>
            ),
          },
          {
            id: "got-it",
            title: "Got it",
            count: String(head.bought),
            // The reply saved only what was still to buy.
            state: items ? "ready" : failed ? "failed" : "loading",
            onRetry: retry,
            content: inCart ? (
              <>
                {/* Also with no rows: it holds the choices of an amount. */}
                <GroceryRows
                  inCard
                  listId={listId}
                  items={inCart}
                  left={left}
                  onRemove={onRemove}
                  onTouched={() => {
                    setHeld(NONE);
                    setPutBack(inCart.map((item) => item.id));
                    home?.removal.dismissUndo();
                  }}
                />
                {inCart.length === 0 ? (
                  <KitText>Nothing is in the cart yet.</KitText>
                ) : null}
              </>
            ) : null,
          },
        ];

  const caption =
    status === "stale"
      ? "This may be out of date."
      : status === "reply" &&
          (failed || (saidOn !== undefined && sayAsOfReply(saidOn, today)))
        ? "As of the Coach's reply"
        : null;
  return (
    <View testID="grocery-list">
      <ExpandCard
        title={head.title}
        detail={
          head.total === 0
            ? EMPTY
            : `${head.bought} of ${head.total} in the cart`
        }
        parts={parts}
        cardKey={cardKey}
        start={newest ? "row" : "headings"}
        rowRef={rowRef}
        onOpenChange={onPressed ?? undefined}
        aboveActions={
          caption || undoHere ? (
            <Stack gap="xs">
              {caption ? <KitText variant="caption">{caption}</KitText> : null}
              <View ref={undoRef} collapsable={false}>
                <GroceryUndoLine listId={listId} />
              </View>
            </Stack>
          ) : null
        }
        actions={
          tryAgain || home ? (
            <Row wrap>
              {tryAgain}
              {home ? (
                <Button
                  ref={openRef}
                  size="compact"
                  onPress={() => {
                    // Not to read its next items out from behind the full list.
                    setHeld(NONE);
                    home.open(listId, openRef);
                  }}
                >
                  Open the full list
                </Button>
              ) : null}
            </Row>
          ) : null
        }
      />
    </View>
  );
}

/** Not to be changed: the list may be different by now. */
function SavedItems({
  items,
}: {
  items: GroceryListBlock["snapshot"]["items"];
}) {
  // Beside each other at the accessibility text sizes, a name and its amount
  // would each be a few letters wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View>
      {items.map((item, i) => (
        <SavedItem
          key={item.id}
          item={item}
          first={i === 0}
          stacked={stacked}
        />
      ))}
    </View>
  );
}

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
  share: { flex: 1 },
  stacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: Spacing.xs,
  },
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
