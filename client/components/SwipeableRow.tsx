import React, { useRef, useCallback } from "react";
import { View, Pressable, StyleSheet } from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  useAnimatedReaction,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { SwipeAction } from "./SwipeAction";
import { ThemedText } from "@/components/ThemedText";
import { evaluateSwipeThresholdCrossing } from "./swipeable-row-utils";

import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { swipeActionThreshold } from "@/constants/animations";

interface SwipeableRowProps {
  children: React.ReactNode;
  /** Right swipe action (revealed when swiping left) */
  rightAction?: {
    icon: string;
    label: string;
    /** For the inline button, when `label` alone does not say which row. */
    spokenLabel?: string;
    backgroundColor: string;
    /** Icon and label on the fill; white unless the fill is the accent. */
    color?: string;
    onAction: () => void;
  };
  /** Left swipe action (revealed when swiping right) */
  leftAction?: {
    icon: string;
    label: string;
    spokenLabel?: string;
    backgroundColor: string;
    color?: string;
    onAction: () => void;
  };
}

export function SwipeableRow({
  children,
  rightAction,
  leftAction,
}: SwipeableRowProps) {
  const haptics = useHaptics();
  const { reducedMotion, screenReaderEnabled } = useAccessibility();
  const swipeableRef = useRef<SwipeableMethods>(null);

  const handleSwipeableOpen = useCallback(
    (direction: "left" | "right") => {
      if (direction === "left" && rightAction) {
        rightAction.onAction();
      } else if (direction === "right" && leftAction) {
        leftAction.onAction();
      }
      swipeableRef.current?.close();
    },
    [rightAction, leftAction],
  );

  const renderRightActions = useCallback(
    (progress: SharedValue<number>, translation: SharedValue<number>) => {
      if (!rightAction) return null;
      return (
        <RightActionContainer
          progress={progress}
          translation={translation}
          action={rightAction}
          onPress={() => {
            rightAction.onAction();
            swipeableRef.current?.close();
          }}
        />
      );
    },
    [rightAction],
  );

  const renderLeftActions = useCallback(
    (progress: SharedValue<number>, translation: SharedValue<number>) => {
      if (!leftAction) return null;
      return (
        <LeftActionContainer
          progress={progress}
          translation={translation}
          action={leftAction}
          onPress={() => {
            leftAction.onAction();
            swipeableRef.current?.close();
          }}
        />
      );
    },
    [leftAction],
  );

  // Show inline action buttons instead of the swipe when reduced motion is on,
  // or when a screen reader is on — a one-finger swipe navigates there, so the
  // gesture is unreachable, and custom accessibilityActions would need the
  // caller's child to be the focused element.
  if (reducedMotion || screenReaderEnabled) {
    const hasActions = leftAction || rightAction;
    if (!hasActions) return <View>{children}</View>;

    return (
      <View>
        {children}
        <ReducedMotionActions
          leftAction={leftAction}
          rightAction={rightAction}
        />
      </View>
    );
  }

  return (
    <ReanimatedSwipeable
      ref={swipeableRef}
      renderRightActions={rightAction ? renderRightActions : undefined}
      renderLeftActions={leftAction ? renderLeftActions : undefined}
      rightThreshold={swipeActionThreshold}
      leftThreshold={swipeActionThreshold}
      overshootFriction={8}
      onSwipeableWillOpen={(direction) => {
        haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      }}
      onSwipeableOpen={handleSwipeableOpen}
    >
      {children}
    </ReanimatedSwipeable>
  );
}

function ReducedMotionActions({
  leftAction,
  rightAction,
}: Pick<SwipeableRowProps, "leftAction" | "rightAction">) {
  const haptics = useHaptics();
  const { theme } = useTheme();

  const actions = [leftAction, rightAction].filter(Boolean) as NonNullable<
    SwipeableRowProps["rightAction"]
  >[];

  return (
    <View style={styles.reducedMotionRow}>
      {actions.map((action) => (
        <Pressable
          key={action.label}
          onPress={() => {
            haptics.impact(Haptics.ImpactFeedbackStyle.Light);
            action.onAction();
          }}
          accessibilityRole="button"
          accessibilityLabel={action.spokenLabel ?? action.label}
          style={({ pressed }) => [
            styles.reducedMotionButton,
            {
              backgroundColor: withOpacity(action.backgroundColor, 0.12),
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Feather
            name={action.icon as keyof typeof Feather.glyphMap}
            size={14}
            color={theme.text}
            accessible={false}
          />
          <ThemedText
            style={[
              styles.reducedMotionLabel,
              // The fill is a solid (errorSolid is 3.87:1 as text on its own
              // tint); the tint alone carries the tone here.
              { color: theme.text },
            ]}
          >
            {action.label}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

/** Fires a light tick once when a drag first crosses `swipeActionThreshold`. */
function useSwipeThresholdHaptic(
  translation: SharedValue<number>,
  direction: "left" | "right",
) {
  const haptics = useHaptics();
  const hasFiredThreshold = useSharedValue(false);

  const triggerThresholdHaptic = useCallback(() => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
  }, [haptics]);

  useAnimatedReaction(
    () => translation.value,
    (current) => {
      const { shouldFireHaptic, nextFired } = evaluateSwipeThresholdCrossing(
        current,
        swipeActionThreshold,
        direction,
        hasFiredThreshold.value,
      );
      hasFiredThreshold.value = nextFired;
      if (shouldFireHaptic) {
        scheduleOnRN(triggerThresholdHaptic);
      }
    },
    [direction, triggerThresholdHaptic],
  );
}

function RightActionContainer({
  progress,
  translation,
  action,
  onPress,
}: {
  progress: SharedValue<number>;
  translation: SharedValue<number>;
  action: NonNullable<SwipeableRowProps["rightAction"]>;
  onPress: () => void;
}) {
  useSwipeThresholdHaptic(translation, "right");
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: Math.min(progress.value, 1),
  }));

  return (
    <Animated.View style={[styles.actionContainer, animatedStyle]}>
      <SwipeAction
        icon={action.icon}
        label={action.label}
        backgroundColor={action.backgroundColor}
        color={action.color}
        onPress={onPress}
      />
    </Animated.View>
  );
}

function LeftActionContainer({
  progress,
  translation,
  action,
  onPress,
}: {
  progress: SharedValue<number>;
  translation: SharedValue<number>;
  action: NonNullable<SwipeableRowProps["leftAction"]>;
  onPress: () => void;
}) {
  useSwipeThresholdHaptic(translation, "left");
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: Math.min(progress.value, 1),
  }));

  return (
    <Animated.View style={[styles.actionContainer, animatedStyle]}>
      <SwipeAction
        icon={action.icon}
        label={action.label}
        backgroundColor={action.backgroundColor}
        color={action.color}
        onPress={onPress}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  actionContainer: {
    justifyContent: "center",
  },
  reducedMotionRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  reducedMotionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    minHeight: 44,
  },
  reducedMotionLabel: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
});
