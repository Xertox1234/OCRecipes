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
import { kitAnimate, useKitMotion } from "@/components/kit/motion";
import { useKitHaptics } from "@/components/kit/useKitHaptics";
import { ThemedText } from "@/components/ThemedText";
import { evaluateSwipeThresholdCrossing } from "./swipeable-row-utils";

import { useHaptics } from "@/hooks/useHaptics";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useTheme } from "@/hooks/useTheme";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
  withOpacity,
} from "@/constants/theme";
import { swipeActionThreshold } from "@/constants/animations";

/** Where a row that pops counts, once let go. */
const POP_AT = 100;
/** As `SwipeAction`. */
const ACTION_WIDTH = 80;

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
  /**
   * The label grows with the drag and pops, with a buzz, where letting go
   * counts: 100 instead of 80. The caller buzzes for the action itself.
   */
  pops?: boolean;
}

export function SwipeableRow({
  children,
  rightAction,
  leftAction,
  pops = false,
}: SwipeableRowProps) {
  const haptics = useHaptics();
  const kitHaptic = useKitHaptics();
  // Once let go, the row passes the same place on its way back.
  const letGo = useRef(false);
  const onPop = useCallback(() => {
    if (!letGo.current) kitHaptic("detent");
  }, [kitHaptic]);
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
      if (pops) {
        return (
          <PopAction
            side="right"
            translation={translation}
            action={rightAction}
            onPop={onPop}
          />
        );
      }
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
    [rightAction, pops, onPop],
  );

  const renderLeftActions = useCallback(
    (progress: SharedValue<number>, translation: SharedValue<number>) => {
      if (!leftAction) return null;
      if (pops) {
        return (
          <PopAction
            side="left"
            translation={translation}
            action={leftAction}
            onPop={onPop}
          />
        );
      }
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
    [leftAction, pops, onPop],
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
      rightThreshold={pops ? POP_AT : swipeActionThreshold}
      leftThreshold={pops ? POP_AT : swipeActionThreshold}
      // The action is 80 wide: held back past it, the finger would have gone
      // much further than 100 by the time the row had.
      overshootFriction={pops ? 1 : 8}
      onSwipeableOpenStartDrag={() => {
        letGo.current = false;
      }}
      onSwipeableWillOpen={() => {
        letGo.current = true;
        if (!pops) haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      }}
      onSwipeableWillClose={() => {
        letGo.current = true;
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

/** The fill behind the row, and a label that says when letting go counts. */
function PopAction({
  side,
  translation,
  action,
  onPop,
}: {
  side: "left" | "right";
  translation: SharedValue<number>;
  action: NonNullable<SwipeableRowProps["leftAction"]>;
  onPop: () => void;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const color = action.color ?? theme.buttonText;
  const way = side === "left" ? 1 : -1;
  const popped = useSharedValue(0);
  useAnimatedReaction(
    () => translation.value * way > POP_AT,
    (past, was) => {
      if (was === null || past === was) return;
      popped.value = kitAnimate(past ? 1 : 0, "snappy", reducedMotion);
      scheduleOnRN(onPop);
    },
    [translation, way, reducedMotion, onPop],
  );
  const fill = useAnimatedStyle(() => ({
    width: Math.max(ACTION_WIDTH, translation.value * way),
  }));
  const label = useAnimatedStyle(() => {
    const drawn = Math.min(Math.max(translation.value * way, 0) / POP_AT, 1);
    return {
      transform: [{ scale: 0.6 + 0.4 * drawn + 0.2 * popped.value }],
    };
  });
  return (
    // As wide as the action, which is where the library rests the row.
    <View style={styles.popSpace}>
      <Animated.View
        style={[
          styles.popFill,
          side === "left" ? styles.popLeft : styles.popRight,
          { backgroundColor: action.backgroundColor },
          fill,
        ]}
      >
        <Animated.View style={[styles.popLabel, label]}>
          <Feather
            name={action.icon as keyof typeof Feather.glyphMap}
            size={20}
            color={color}
            accessible={false}
          />
          <ThemedText
            type="caption"
            numberOfLines={1}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
            style={[styles.popWords, { color }]}
          >
            {action.label}
          </ThemedText>
        </Animated.View>
      </Animated.View>
    </View>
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
  popSpace: { width: ACTION_WIDTH },
  popFill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  popLeft: { left: 0 },
  popRight: { right: 0 },
  popLabel: { alignItems: "center", gap: Spacing.xs },
  popWords: { fontFamily: FontFamily.medium },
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
