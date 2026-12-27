import React from "react";
import { StyleSheet, View } from "react-native";

import { useTheme } from "@/hooks/useTheme";

/**
 * The small red "something new" dot on the corner of a control. Drawn only:
 * the control's own label carries the news for a screen reader. Its parent
 * decides the corner by being the box the dot sits in.
 */
export function NewDot({ testID }: { testID: string }) {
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
    top: -2,
    right: -2,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
  },
});
