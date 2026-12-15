import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Chip } from "@/components/Chip";
import { InlineError } from "@/components/InlineError";
import { PickerCreateFooter, PickerSheet } from "@/components/PickerSheet";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import {
  formatGroceryAmount,
  type GroceryAmountFields,
} from "@shared/lib/grocery-amount";
import {
  GROCERY_AMOUNT_CHOICES,
  parseGroceryAmountText,
  type GroceryAmountChoice,
} from "./grocery-amount-utils";

interface GroceryAmountPickerProps {
  /** The row whose amount is being set; null hides the sheet. */
  itemName: string | null;
  /** The row's amount now, to mark the matching choice. */
  current: GroceryAmountFields | null;
  /** A choice or a typed amount. The caller saves it as the usual amount. */
  onPick: (amount: GroceryAmountChoice) => void;
  onClose: () => void;
}

/**
 * The Amount ▾ picker: counts, packs and sizes, or "Type an amount…", which
 * reads the text with the add box's parser. Whatever is picked becomes the
 * item's usual amount (owner ruling E), so the caller sends `remember`.
 */
export function GroceryAmountPicker({
  itemName,
  current,
  onPick,
  onClose,
}: GroceryAmountPickerProps) {
  const { theme } = useTheme();
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [unreadable, setUnreadable] = useState(false);
  // Bumped on each unreadable submit, so the message shakes each time.
  const [rejects, setRejects] = useState(0);

  // Start fresh each time the sheet opens for an item.
  const [prevItem, setPrevItem] = useState(itemName);
  if (itemName !== prevItem) {
    setPrevItem(itemName);
    setTyping(false);
    setText("");
    setUnreadable(false);
  }

  const currentLabel = current
    ? formatGroceryAmount({ ...current, count: current.count ?? 1 })
    : null;

  const submitTyped = () => {
    const amount = parseGroceryAmountText(text);
    if (!amount) {
      setUnreadable(true);
      setRejects((n) => n + 1);
      return;
    }
    onPick(amount);
  };

  return (
    <PickerSheet
      visible={itemName !== null}
      onClose={onClose}
      title="Amount"
      subtitle={itemName ?? undefined}
      isLoading={false}
      accentColor={theme.link}
      footer={
        <>
          <InlineError
            message={unreadable ? "Try an amount like 500 g or 2 jars" : null}
            shakeKey={rejects}
            style={styles.unreadable}
          />
          <PickerCreateFooter
            showInput={typing}
            onShowInput={() => setTyping(true)}
            showNewButton
            newButtonLabel="Type an amount…"
            newButtonAccessibilityLabel="Type an amount"
            inputLabel="Amount"
            placeholder="e.g. 500g x2"
            name={text}
            onChangeName={(value) => {
              setText(value);
              setUnreadable(false);
            }}
            onCreate={submitTyped}
            isCreating={false}
            createAccessibilityLabel="Use this amount"
            accentColor={theme.link}
            fillColor={theme.accentSolid}
          />
        </>
      }
    >
      <ScrollView contentContainerStyle={styles.content}>
        {GROCERY_AMOUNT_CHOICES.map((section) => (
          <View key={section.title} style={styles.section}>
            <ThemedText
              accessibilityRole="header"
              style={[styles.sectionTitle, { color: theme.textSecondary }]}
            >
              {section.title}
            </ThemedText>
            <View style={styles.chips}>
              {section.choices.map((choice) => {
                const label = formatGroceryAmount(choice) ?? "";
                return (
                  <Chip
                    key={label}
                    label={label}
                    variant="outline"
                    selected={label === currentLabel}
                    onPress={() => onPick(choice)}
                  />
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
    </PickerSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.lg,
    gap: Spacing.lg,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
  },
  unreadable: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
  },
});
