/**
 * A grocery list's items as rows in the Coach (Coach v2 Phase 4, step 6): tap
 * or swipe right to tick, swipe left to remove (in the Coach home, which holds
 * its Undo), and − / + around an amount that opens the picker.
 */
import React, { useContext, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";

import { GroceryAmountPicker } from "@/components/GroceryAmountPicker";
import { SwipeableRow } from "@/components/SwipeableRow";
import { ThemedText } from "@/components/ThemedText";
import { useKitHaptics } from "@/components/kit";
import { groceryStepsFrom, useGroceryAmounts } from "@/hooks/useGroceryAmounts";
import { useToast } from "@/context/ToastContext";
import { useToggleGroceryItem } from "@/hooks/useGroceryList";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useTheme } from "@/hooks/useTheme";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import type { GroceryListItem } from "@shared/schema";
import { CoachGroceryContext } from "./coach-grocery-context";
import { groceryWords } from "./blocks/grocery-list-utils";
import { stackCardRow } from "./blocks/write-cards/write-card-utils";

export const ALL_IN_CART = "Everything is in the cart.";

export default function GroceryRows({
  listId,
  items,
  left,
  inCard = false,
  onTouched,
  onRemove,
}: {
  listId: number;
  items: readonly GroceryListItem[];
  /** Items still to buy on the whole list. */
  left: number;
  /** On a card, which has no fill of its own, as part of the page. */
  inCard?: boolean;
  /** Before any change made here. */
  onTouched?: () => void;
  /** Before this item is taken off the list. */
  onRemove?: (itemId: number) => void;
}) {
  const { theme } = useTheme();
  // Never none: it covers the action behind a row.
  const fill = inCard ? theme.backgroundRoot : theme.surface;
  const haptic = useKitHaptics();
  const toast = useToast();
  const toggle = useToggleGroceryItem({
    onFailed: () => toast.error("Couldn't update the list. Try again."),
  });
  const amounts = useGroceryAmounts(listId);
  const removal = useContext(CoachGroceryContext)?.removal;
  // Swipes are buttons under each row then, and the row itself ticks.
  const { reducedMotion, screenReaderEnabled } = useAccessibility();
  const buttons = reducedMotion || screenReaderEnabled;
  const [sizing, setSizing] = useState<GroceryListItem | null>(null);

  const tick = (item: GroceryListItem) => {
    onTouched?.();
    const isChecked = !item.isChecked;
    if (isChecked && left === 1) {
      haptic("success");
      AccessibilityInfo.announceForAccessibility(ALL_IN_CART);
    } else {
      haptic("confirm");
    }
    toggle.mutate({ listId, itemId: item.id, isChecked });
  };

  return (
    <View style={[styles.rows, { backgroundColor: fill }]}>
      {items.map((item, i) => (
        <View
          key={item.id}
          style={i > 0 && [styles.divided, { borderTopColor: theme.border }]}
        >
          <SwipeableRow
            pops
            leftAction={
              buttons
                ? undefined
                : {
                    icon: item.isChecked ? "rotate-ccw" : "check",
                    label: item.isChecked ? "Put back" : "Got it",
                    backgroundColor: theme.successSolid,
                    onAction: () => tick(item),
                  }
            }
            rightAction={
              removal && {
                icon: "trash-2",
                label: "Remove",
                spokenLabel: `Remove ${item.name}`,
                backgroundColor: theme.errorSolid,
                onAction: () => {
                  onTouched?.();
                  onRemove?.(item.id);
                  haptic("confirm");
                  removal.removeItem(listId, item);
                },
              }
            }
          >
            <Row
              item={item}
              fill={fill}
              onTick={() => tick(item)}
              onStep={(direction) => {
                onTouched?.();
                amounts.step(item, direction);
              }}
              onSize={() => {
                onTouched?.();
                setSizing(item);
              }}
            />
          </SwipeableRow>
        </View>
      ))}
      <GroceryAmountPicker
        itemName={sizing?.name ?? null}
        current={sizing}
        onPick={(amount) => {
          if (sizing) amounts.pick(sizing, amount);
          setSizing(null);
        }}
        onClose={() => setSizing(null)}
      />
    </View>
  );
}

function Row({
  item,
  fill,
  onTick,
  onStep,
  onSize,
}: {
  item: GroceryListItem;
  fill: string;
  onTick: () => void;
  onStep: (direction: 1 | -1) => void;
  onSize: () => void;
}) {
  const { theme } = useTheme();
  // Beside each other at the accessibility text sizes, a name and its amount
  // would each be a few letters wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const ticked = item.isChecked ?? false;
  const { amount, spoken } = groceryWords(item);
  const can = groceryStepsFrom(item);
  return (
    <Pressable
      onPress={onTick}
      style={[styles.row, { backgroundColor: fill }]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: ticked }}
      accessibilityLabel={spoken}
      // The row is one stop for a screen reader: its buttons are actions.
      accessibilityActions={
        ticked
          ? []
          : [
              ...(can.more ? [{ name: "more", label: "More" }] : []),
              ...(can.less ? [{ name: "less", label: "Less" }] : []),
              {
                name: "amount",
                label: amount ? "Change amount" : "Set amount",
              },
            ]
      }
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === "more") onStep(1);
        else if (actionName === "less") onStep(-1);
        else if (actionName === "amount") onSize();
      }}
    >
      <View
        style={[
          styles.circle,
          ticked
            ? {
                borderColor: theme.successSolid,
                backgroundColor: theme.successSolid,
              }
            : { borderColor: theme.textSecondary },
        ]}
      >
        {ticked ? (
          <Feather
            name="check"
            size={14}
            color={theme.buttonText}
            accessible={false}
          />
        ) : null}
      </View>
      <View style={[styles.words, stacked && styles.stacked]}>
        <ThemedText
          style={[
            !stacked && styles.share,
            ticked && [styles.ticked, { color: theme.textSecondary }],
          ]}
        >
          {item.name}
        </ThemedText>
        {ticked ? (
          amount ? (
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {amount}
            </ThemedText>
          ) : null
        ) : (
          <View
            style={[
              styles.pill,
              {
                borderColor: theme.border,
                backgroundColor: theme.backgroundRoot,
              },
            ]}
          >
            {amount ? (
              <StepButton
                icon="minus"
                label={`Less ${item.name}`}
                disabled={!can.less}
                onPress={() => onStep(-1)}
              />
            ) : null}
            <Pressable
              onPress={onSize}
              style={styles.amount}
              accessibilityRole="button"
              accessibilityLabel={
                amount
                  ? `Change amount for ${item.name}, ${amount}`
                  : `Set amount for ${item.name}`
              }
            >
              <ThemedText type="small" style={[styles.strong, styles.centered]}>
                {amount ?? "Amount"}
              </ThemedText>
            </Pressable>
            {amount ? (
              <StepButton
                icon="plus"
                label={`More ${item.name}`}
                disabled={!can.more}
                onPress={() => onStep(1)}
              />
            ) : null}
          </View>
        )}
      </View>
    </Pressable>
  );
}

function StepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "minus" | "plus";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    // Not `disabled`: a disabled Pressable lets the touch through to the row,
    // which ticks the item.
    <Pressable
      onPress={disabled ? () => {} : onPress}
      style={styles.step}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Feather
        name={icon}
        size={16}
        color={disabled ? withOpacity(theme.text, 0.3) : theme.text}
        accessible={false}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rows: { borderRadius: BorderRadius.xs, overflow: "hidden" },
  divided: { borderTopWidth: StyleSheet.hairlineWidth },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 56,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  circle: {
    width: 24,
    height: 24,
    borderRadius: BorderRadius.full,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  words: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingRight: Spacing.xs,
  },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  share: { flex: 1 },
  ticked: { textDecorationLine: "line-through" },
  pill: {
    // At the largest text the amount wraps, so + is never pushed off the row.
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  step: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  amount: {
    flexShrink: 1,
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: Spacing.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  centered: { textAlign: "center" },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
