import React from "react";
import { FontFamily } from "@/constants/theme";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { coachCardSurface } from "./coach-card-style";
import type { SuggestionList as SuggestionListType } from "@shared/schemas/coach-blocks";

interface Props {
  block: SuggestionListType;
  onAction?: (action: Record<string, unknown>) => void;
  /** Tells the chat which item was tapped (Coach roadmap C2). */
  onTap?: (control: "item", itemIndex: number) => void;
}

const SuggestionList = React.memo(function SuggestionList({
  block,
  onAction,
  onTap,
}: Props) {
  const { theme } = useTheme();
  return (
    <View style={[styles.container, coachCardSurface(theme)]}>
      {block.items.map((item, i) => {
        const divider = i < block.items.length - 1 && {
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
        };
        const label = `${item.title}. ${item.subtitle}`;
        const text = (
          <View style={styles.itemContent}>
            <Text style={[styles.itemTitle, { color: theme.text }]}>
              {item.title}
            </Text>
            <Text style={[styles.itemSubtitle, { color: theme.textSecondary }]}>
              {item.subtitle}
            </Text>
          </View>
        );
        const action = item.action;
        // A row without an action is an information line, not an
        // unavailable control: a disabled button read as "dimmed".
        if (!action) {
          return (
            <View
              key={i}
              style={[styles.item, divider]}
              accessible
              accessibilityLabel={label}
            >
              {text}
            </View>
          );
        }
        return (
          <Pressable
            key={i}
            style={({ pressed }) => [
              styles.item,
              divider,
              pressed && { opacity: 0.7 },
            ]}
            onPress={() => {
              onTap?.("item", i);
              onAction?.(action as Record<string, unknown>);
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
          >
            {text}
            <Text style={[styles.arrow, { color: theme.link }]}>
              {"\u2192"}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
});

export default SuggestionList;

const styles = StyleSheet.create({
  container: { marginTop: 8, overflow: "hidden" },
  item: { flexDirection: "row", alignItems: "center", padding: 10 },
  itemContent: { flex: 1 },
  itemTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    fontWeight: "600",
  },
  itemSubtitle: { fontFamily: FontFamily.regular, fontSize: 11, marginTop: 2 },
  arrow: { fontFamily: FontFamily.regular, fontSize: 12 },
});
