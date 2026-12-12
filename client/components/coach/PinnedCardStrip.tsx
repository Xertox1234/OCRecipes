import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useLocalToday } from "@/hooks/useLocalToday";
import { BorderRadius, Spacing } from "@/constants/theme";
import type {
  DayProgressBlock,
  WeekProgressBlock,
} from "@shared/schemas/coach-blocks";
import {
  cardName,
  pinnedDayLine,
  pinnedWeekLine,
  type PinnableBlock,
} from "./card-surface-utils";
import { useDayProgress, useWeekProgress } from "./blocks/useLivingCards";

interface Props {
  block: PinnableBlock;
  /** Opens the full card in the sheet. */
  onOpen: () => void;
  onUnpin: () => void;
}

/**
 * The pinned card (Coach roadmap M1): one line above the message box, read
 * from the same queries as the full card, so it keeps up as the user logs.
 */
export default function PinnedCardStrip({ block, onOpen, onUnpin }: Props) {
  return block.type === "day_progress" ? (
    <DayStrip block={block} onOpen={onOpen} onUnpin={onUnpin} />
  ) : (
    <WeekStrip block={block} onOpen={onOpen} onUnpin={onUnpin} />
  );
}

function DayStrip({
  block,
  onOpen,
  onUnpin,
}: Omit<Props, "block"> & { block: DayProgressBlock }) {
  const { title, rows, live } = useDayProgress(block);
  const today = useLocalToday();
  return (
    <Strip
      line={pinnedDayLine(title, rows)}
      live={live}
      name={cardName(block, today)}
      onOpen={onOpen}
      onUnpin={onUnpin}
    />
  );
}

function WeekStrip({
  block,
  onOpen,
  onUnpin,
}: Omit<Props, "block"> & { block: WeekProgressBlock }) {
  const { title, summary, live } = useWeekProgress(block);
  const today = useLocalToday();
  return (
    <Strip
      line={pinnedWeekLine(title, summary.text)}
      live={live}
      name={cardName(block, today)}
      onOpen={onOpen}
      onUnpin={onUnpin}
    />
  );
}

function Strip({
  line,
  live,
  name,
  onOpen,
  onUnpin,
}: {
  line: string;
  live: boolean;
  name: string;
  onOpen: () => void;
  onUnpin: () => void;
}) {
  const { theme } = useTheme();
  const caption = live ? null : "As of the Coach's reply";
  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: theme.backgroundSecondary,
          borderColor: theme.border,
        },
      ]}
      testID="pinned-card-strip"
    >
      <Ionicons
        name="pin"
        size={14}
        color={theme.textSecondary}
        accessible={false}
      />
      <Pressable
        onPress={onOpen}
        style={({ pressed }) => [styles.body, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Pinned: ${line}${caption ? `. ${caption}` : ""}`}
        accessibilityHint="Opens the full card"
      >
        <ThemedText
          type="small"
          style={{ color: theme.text }}
          // Two lines: at large text sizes one would leave only the title.
          numberOfLines={2}
        >
          {line}
        </ThemedText>
        {caption ? (
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {caption}
          </ThemedText>
        ) : null}
      </Pressable>
      <Pressable
        onPress={onUnpin}
        style={({ pressed }) => [styles.unpin, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Unpin ${name}`}
      >
        <Ionicons
          name="close"
          size={18}
          color={theme.textSecondary}
          accessible={false}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingLeft: Spacing.md,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.xs,
  },
  body: { flex: 1, minHeight: 44, justifyContent: "center" },
  unpin: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
});
