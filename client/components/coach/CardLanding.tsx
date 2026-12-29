/**
 * A card arriving in the place its outline held (`OneLine`): the outline is
 * drawn here again for a moment while the card fades in over it, because the
 * line itself goes in the same step that brings the saved copy.
 */
import React, { useEffect, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { cardOutline } from "@/components/kit/card-outline";
import { useKitMotion } from "@/components/kit/motion";
import { oneLineMotion } from "@/constants/animations";
import { useTheme } from "@/hooks/useTheme";
import { outlineHeight, type OutlineSize } from "./blocks/pending-card-utils";

export function CardLanding({
  from,
  children,
}: {
  /** The outline it had; read once, as it is first drawn. */
  from: OutlineSize | null;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const { fontScale } = useWindowDimensions();
  const [size, setSize] = useState(reducedMotion ? null : from);
  const landing = size !== null;
  const shown = useSharedValue(landing ? 0 : 1);
  useEffect(() => {
    if (!landing) return;
    shown.set(withTiming(1, { duration: oneLineMotion.landMs }));
    const timer = setTimeout(() => setSize(null), oneLineMotion.landMs);
    return () => clearTimeout(timer);
  }, [landing, shown]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    <View>
      {size ? (
        <View
          testID="landing-outline"
          pointerEvents="none"
          style={[
            styles.outline,
            cardOutline(theme),
            { height: outlineHeight(size, fontScale) },
          ]}
        />
      ) : null}
      <Animated.View style={fade}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  outline: { position: "absolute", top: 0, left: 0, right: 0 },
});
