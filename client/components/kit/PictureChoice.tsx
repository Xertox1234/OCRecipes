import React from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { FallbackImage } from "@/components/FallbackImage";
import { ThemedText } from "@/components/ThemedText";
import { usePressScale } from "@/hooks/usePressScale";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { resolveImageUrl } from "@/lib/query-client";
import { stackCardRow } from "./display-utils";
import { useKitHaptics } from "./useKitHaptics";

export interface PictureOption {
  title: string;
  imageUrl: string | null;
  /** Under the name, in the same order on every card. */
  facts: { label: string; value: string; spoken?: string }[];
}

interface PictureChoiceProps {
  /** What is being picked, read as the group's name. */
  label: string;
  options: PictureOption[];
  /** Which one is picked, by its place. */
  selected: number;
  onChange: (next: number) => void;
}

/** More than this side by side leaves no room for a fact and its value. */
const MAX_BESIDE = 2;

/** Pick one of two or three things by picture. A radio group. */
export function PictureChoice({
  label,
  options,
  selected,
  onChange,
}: PictureChoiceProps) {
  const large = stackCardRow(useWindowDimensions().fontScale);
  const stacked = large || options.length > MAX_BESIDE;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.group, stacked && styles.groupStacked]}
    >
      {options.map((option, i) => (
        <PictureCard
          key={i}
          option={option}
          picked={i === selected}
          // The picture is beside the facts only where they have the room.
          layout={!stacked ? "beside" : large ? "tall" : "flat"}
          onPress={() => onChange(i)}
        />
      ))}
    </View>
  );
}

function PictureCard({
  option,
  picked,
  layout,
  onPress,
}: {
  option: PictureOption;
  picked: boolean;
  layout: "beside" | "tall" | "flat";
  onPress: () => void;
}) {
  const { theme, isDark } = useTheme();
  const haptic = useKitHaptics();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.98);
  const flat = layout === "flat";
  return (
    <Pressable
      onPress={() => {
        haptic("detent");
        onPress();
      }}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="radio"
      accessibilityState={{ selected: picked, checked: picked }}
      accessibilityLabel={[
        option.title,
        ...option.facts.map((f) => f.spoken ?? `${f.label} ${f.value}`),
      ].join(", ")}
      style={layout === "beside" && styles.beside}
    >
      <Animated.View
        style={[
          styles.card,
          flat && styles.cardFlat,
          layout === "beside" && styles.fill,
          {
            // In dark mode `surface` is the Coach card's own fill (see Stat).
            backgroundColor: isDark ? theme.backgroundTertiary : theme.surface,
            borderColor: picked ? theme.link : "transparent",
          },
          animatedStyle,
        ]}
      >
        <FallbackImage
          source={{ uri: resolveImageUrl(option.imageUrl) }}
          style={flat ? styles.pictureFlat : styles.picture}
          accessibilityIgnoresInvertColors
        />
        <View style={[styles.words, flat && styles.fill]}>
          <View style={styles.name}>
            <ThemedText type="small" style={[styles.strong, styles.fill]}>
              {option.title}
            </ThemedText>
            {picked ? (
              <Feather
                name="check"
                size={16}
                color={theme.link}
                accessible={false}
                importantForAccessibility="no-hide-descendants"
              />
            ) : null}
          </View>
          {option.facts.map((f) => (
            <View key={f.label} style={styles.fact}>
              <ThemedText type="caption" style={{ color: theme.textSecondary }}>
                {f.label}
              </ThemedText>
              <ThemedText type="caption" style={styles.strong}>
                {f.value}
              </ThemedText>
            </View>
          ))}
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: "row", gap: Spacing.sm },
  groupStacked: { flexDirection: "column" },
  beside: { flex: 1 },
  fill: { flex: 1 },
  card: {
    borderWidth: 2,
    borderRadius: BorderRadius.card,
    overflow: "hidden",
  },
  cardFlat: { flexDirection: "row" },
  picture: { width: "100%", height: 84 },
  pictureFlat: { width: 96, alignSelf: "stretch", minHeight: 84 },
  words: { padding: Spacing.sm, gap: 2 },
  name: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  fact: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: Spacing.sm,
  },
});
