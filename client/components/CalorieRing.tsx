import React, { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Stop } from "react-native-svg";
import Animated, {
  useSharedValue,
  useAnimatedProps,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import {
  AbsoluteFill,
  Spacing,
  FontFamily,
  withOpacity,
} from "@/constants/theme";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING_SIZE = 160;
const STROKE_WIDTH = 12;
const RADIUS = (RING_SIZE - STROKE_WIDTH) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface CalorieRingProps {
  consumed: number;
  goal: number;
}

export const CalorieRing = React.memo(function CalorieRing({
  consumed,
  goal,
}: CalorieRingProps) {
  const { theme } = useTheme();
  const progress = useSharedValue(0);

  const targetProgress = goal > 0 ? Math.min(consumed / goal, 1) : 0;

  useEffect(() => {
    progress.value = withTiming(targetProgress, {
      duration: 800,
      easing: Easing.out(Easing.cubic),
    });
  }, [targetProgress, progress]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRCUMFERENCE * (1 - progress.value),
  }));

  return (
    <View
      style={styles.container}
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: goal,
        now: consumed,
        text: `${consumed} of ${goal} calories`,
      }}
      // Macros are announced by the macro bars below the ring.
      accessibilityLabel={`${consumed} of ${goal} calories consumed`}
    >
      <View style={styles.ringWrapper}>
        <Svg width={RING_SIZE} height={RING_SIZE}>
          <Defs>
            <LinearGradient
              id="calorieRingGradient"
              x1="0"
              y1="0"
              x2="1"
              y2="1"
            >
              <Stop offset="0%" stopColor={theme.calorieAccent} />
              <Stop offset="100%" stopColor={theme.accentSolid} />
            </LinearGradient>
          </Defs>
          {/* Track */}
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RADIUS}
            stroke={withOpacity(theme.textSecondary, 0.15)}
            strokeWidth={STROKE_WIDTH}
            fill="none"
          />
          {/* Progress arc */}
          <AnimatedCircle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RADIUS}
            stroke="url(#calorieRingGradient)"
            strokeWidth={STROKE_WIDTH}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            animatedProps={animatedProps}
            transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
          />
        </Svg>
        {/* Center content overlaid on the ring */}
        <View style={styles.centerContent}>
          <MaterialCommunityIcons
            name="fire"
            size={22}
            color={theme.link}
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <ThemedText style={styles.consumedValue}>
            {consumed.toLocaleString()}
          </ThemedText>
          <ThemedText
            style={[styles.goalLabel, { color: theme.textSecondary }]}
          >
            of {goal.toLocaleString()}
          </ThemedText>
        </View>
      </View>
      {/* Macro breakdown below ring */}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    paddingVertical: Spacing.md,
  },
  ringWrapper: {
    width: RING_SIZE,
    height: RING_SIZE,
    justifyContent: "center",
    alignItems: "center",
  },
  centerContent: {
    ...AbsoluteFill,
    justifyContent: "center",
    alignItems: "center",
  },
  consumedValue: {
    fontSize: 32,
    fontFamily: FontFamily.bold,
    lineHeight: 38,
  },
  goalLabel: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
});
