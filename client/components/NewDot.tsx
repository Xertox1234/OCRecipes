import React from "react";
import { StyleSheet, View } from "react-native";

import { useTheme } from "@/hooks/useTheme";

/**
 * The small red "something new" dot on the corner of a control. Drawn only:
 * the control's own label carries the news for a screen reader. Its parent
 * decides the corner by being the box the dot sits in. On a rounded parent,
 * `inset` moves the dot in from the box's corner onto the curve itself.
 */
export function NewDot({
  testID,
  inset = -2,
}: {
  testID: string;
  inset?: number;
}) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no"
      pointerEvents="none"
      style={[
        styles.dot,
        {
          top: inset,
          right: inset,
          borderColor: theme.backgroundDefault,
          backgroundColor: theme.error,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  dot: {
    position: "absolute",
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
  },
});
