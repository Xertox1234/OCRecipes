import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useLocalToday } from "@/hooks/useLocalToday";
import { Spacing } from "@/constants/theme";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import {
  cardName,
  cardSurfaces,
  type CardSurfacesContext,
} from "./card-surface-utils";

interface Props {
  /** A card that can open (`cardSurfaces(block).open`). */
  block: CoachBlock;
  /** The saved message the card is in, and its place there. */
  messageId: number;
  blockIndex: number;
  /** This card is the one pinned now. */
  pinned: boolean;
  /** The chat's stable callbacks (`useCoachCardSurfaces`). */
  onOpen: CardSurfacesContext["onOpen"];
  onTogglePin: CardSurfacesContext["onTogglePin"];
}

/**
 * Open and Pin under a saved Coach card (roadmap M1). Drawn by the message
 * row around the card, so no card component knows about them.
 */
function CardSurfaceControls({
  block,
  messageId,
  blockIndex,
  pinned,
  onOpen,
  onTogglePin,
}: Props) {
  const { theme } = useTheme();
  const name = cardName(block, useLocalToday());
  const canPin = cardSurfaces(block).pin;
  const color = theme.link;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onOpen(messageId, blockIndex, block)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Open ${name}`}
        hitSlop={4}
      >
        <Ionicons
          name="expand-outline"
          size={14}
          color={color}
          accessible={false}
        />
        <ThemedText type="small" style={{ color }}>
          Open
        </ThemedText>
      </Pressable>
      {canPin ? (
        <Pressable
          onPress={() => onTogglePin(messageId, blockIndex, block)}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={
            pinned ? `Unpin ${name}` : `Pin ${name} above the message box`
          }
          hitSlop={4}
        >
          <Ionicons
            name={pinned ? "pin" : "pin-outline"}
            size={14}
            color={color}
            accessible={false}
          />
          <ThemedText type="small" style={{ color }}>
            {pinned ? "Pinned" : "Pin"}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

export default React.memo(CardSurfaceControls);

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 44,
  },
  pressed: { opacity: 0.6 },
});
