import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { useKitHaptics } from "@/components/kit/useKitHaptics";
import {
  ACCENT_IDS,
  ACCENT_NAMES,
  themeFor,
  type AccentId,
} from "@/constants/accents";
import { Spacing } from "@/constants/theme";
import { usePressScale } from "@/hooks/usePressScale";
import { useTheme } from "@/hooks/useTheme";

interface ColourPickerProps {
  value: AccentId;
  onChange: (id: AccentId) => void;
}

/** The app's colour: seven circles, each a small copy of its mic button. */
export function ColourPicker({ value, onChange }: ColourPickerProps) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.title}>
          <Feather
            name="droplet"
            size={20}
            color={theme.textSecondary}
            accessible={false}
          />
          <ThemedText style={styles.label}>Colour</ThemedText>
        </View>
        <ThemedText style={[styles.name, { color: theme.textSecondary }]}>
          {ACCENT_NAMES[value]}
        </ThemedText>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Colour"
        style={styles.swatches}
      >
        {ACCENT_IDS.map((id) => (
          <Swatch
            key={id}
            id={id}
            chosen={id === value}
            onPress={() => {
              if (id === value) return;
              haptic("detent");
              onChange(id);
            }}
          />
        ))}
      </View>
    </View>
  );
}

function Swatch({
  id,
  chosen,
  onPress,
}: {
  id: AccentId;
  chosen: boolean;
  onPress: () => void;
}) {
  const { theme, colorScheme } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.9);
  // Its own colours, not the chosen set's.
  const { accentSolid, onAccent } = themeFor(colorScheme, id);

  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="radio"
      accessibilityLabel={ACCENT_NAMES[id]}
      accessibilityState={{ selected: chosen, checked: chosen }}
      style={styles.target}
    >
      <Animated.View
        style={[
          styles.ring,
          { borderColor: chosen ? theme.text : "transparent" },
          animatedStyle,
        ]}
      >
        <View
          style={[
            styles.circle,
            { backgroundColor: accentSolid, borderColor: theme.border },
          ]}
        >
          <Feather name="mic" size={14} color={onAccent} accessible={false} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

const TARGET = 44;
const CIRCLE = 32;
const RING = 2;
const GAP = 2;
const RING_SIZE = CIRCLE + 2 * (RING + GAP);

const styles = StyleSheet.create({
  container: {
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: "row",
    // The name drops under "Colour" at large text sizes.
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: Spacing.md,
  },
  title: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  label: {
    fontSize: 15,
  },
  name: {
    fontSize: 14,
  },
  swatches: {
    flexDirection: "row",
    justifyContent: "space-between",
    // The circles, not their targets, reach the row's edges.
    marginHorizontal: -(TARGET - CIRCLE) / 2 + RING,
  },
  target: {
    // Narrower than 44 on a phone under about 374 wide, so all seven stay on
    // one row (42 at 360).
    flex: 1,
    maxWidth: TARGET,
    height: TARGET,
    alignItems: "center",
    justifyContent: "center",
  },
  ring: {
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: RING,
    alignItems: "center",
    justifyContent: "center",
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
