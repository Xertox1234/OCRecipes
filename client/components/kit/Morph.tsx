/**
 * Morph (Coach v2 kit): grows one view into another in place, such as a
 * receipt opening into its card or a recipe preview into the full recipe.
 * The box springs to the new height (`morph` spring) while the content
 * cross-fades; under Reduce Motion it only cross-fades. Change `stage` to
 * morph. Mounting and unmounting (a row scrolling in or out of the list)
 * do not animate; only a stage change does.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import React from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { morphTransitions, useKitMotion } from "./motion";

export function Morph({
  stage,
  children,
  style,
}: {
  /** Which view is showing; a new value morphs to the new children. */
  stage: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { reducedMotion } = useKitMotion();
  const t = morphTransitions(reducedMotion);
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      <Animated.View layout={t.layout} style={[styles.box, style]}>
        <Animated.View key={stage} entering={t.entering} exiting={t.exiting}>
          {children}
        </Animated.View>
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

const styles = StyleSheet.create({ box: { overflow: "hidden" } });
