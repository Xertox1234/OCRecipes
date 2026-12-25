import React, { type Ref } from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { ThemedText } from "@/components/ThemedText";
import { LOGO_BOWL, LOGO_COLOURS, LOGO_LINES } from "@/constants/logo";
import { useTheme } from "@/hooks/useTheme";

const NAME_SIZE = 24;
const MARK_SIZE = NAME_SIZE * 1.15;
const GAP = NAME_SIZE * 0.2;
// The Coach's side menu has 222pt for the logo on a 320pt screen: 216 at 1.4.
const MAX_SCALE = 1.4;

/** The drawing alone, `size` high. Decorative: screen readers skip it. */
export function LogoMark({ size }: { size: number }) {
  const { colorScheme } = useTheme();
  const { bowl, lines } = LOGO_COLOURS[colorScheme];
  return (
    <Svg
      width={(size * 80) / 74}
      height={size}
      viewBox="10 14 80 74"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {LOGO_LINES.map(({ x, y, width, height, radius }) => (
        <Rect
          key={y}
          x={x}
          y={y}
          width={width}
          height={height}
          rx={radius}
          fill={lines}
        />
      ))}
      <Path d={LOGO_BOWL} fill={bowl} />
    </Svg>
  );
}

/** The drawing and the name: one heading, read as "OCRecipes". */
export function Logo({
  ref,
  style,
}: {
  ref?: Ref<ViewInstance>;
  style?: StyleProp<ViewStyle>;
}) {
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, MAX_SCALE);
  return (
    <View
      ref={ref}
      accessible
      accessibilityRole="header"
      accessibilityLabel="OCRecipes"
      style={[styles.row, { gap: GAP * scale }, style]}
    >
      <LogoMark size={MARK_SIZE * scale} />
      <ThemedText maxScale={MAX_SCALE} numberOfLines={1} style={styles.name}>
        OCRecipes
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  name: {
    fontFamily: "Lexend_600SemiBold",
    fontSize: NAME_SIZE,
    lineHeight: 30,
    letterSpacing: NAME_SIZE * -0.045,
  },
});
