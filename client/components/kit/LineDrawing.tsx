import React, { useEffect, useRef } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/hooks/useTheme";
import {
  LINE_BOX,
  LINE_CHANGE_MS,
  lineThrough,
  pieceOf,
  pointsBetween,
  shapePoints,
  type LineShape,
} from "./line-shapes";
import { useKitMotion } from "./motion";

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Once along the whole line. */
const LAP_MS = 1900;
const WAITING_OPACITY = 0.3;

interface LineDrawingProps {
  shape: LineShape;
  /** Something is working: the drawing is faint and a piece runs along it. */
  running?: boolean;
  width: number;
  /** In points on screen, whatever the drawing's size. */
  strokeWidth?: number;
  color?: string;
}

/**
 * One line that draws a thing and changes into the next. A picture only: the
 * words beside it say what is happening.
 */
export function LineDrawing({
  shape,
  running = false,
  width,
  strokeWidth = 3,
  color,
}: LineDrawingProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const from = useSharedValue(shapePoints(shape));
  const to = useSharedValue(shapePoints(shape));
  const ms = useSharedValue(LINE_CHANGE_MS);
  const lap = useSharedValue(0);

  const drawn = useRef(shape);
  useEffect(() => {
    if (drawn.current === shape) return;
    drawn.current = shape;
    scheduleOnUI(
      (next: number[], still: boolean) => {
        "worklet";
        // From where the points are, which may be half way to somewhere else.
        from.set(pointsBetween(from.get(), to.get(), ms.get()));
        to.set(next);
        ms.set(0);
        ms.set(
          withTiming(LINE_CHANGE_MS, {
            duration: still ? 0 : LINE_CHANGE_MS,
            easing: Easing.linear,
          }),
        );
      },
      shapePoints(shape),
      reducedMotion,
    );
  }, [shape, reducedMotion, from, to, ms]);

  const runs = running && !reducedMotion;
  useEffect(() => {
    if (!runs) return;
    lap.set(0);
    lap.set(
      withRepeat(
        withTiming(1, { duration: LAP_MS, easing: Easing.linear }),
        -1,
      ),
    );
    return () => cancelAnimation(lap);
  }, [runs, lap]);

  const wholeProps = useAnimatedProps(() => ({
    d: lineThrough(pointsBetween(from.get(), to.get(), ms.get())),
  }));
  const pieceProps = useAnimatedProps(() => ({
    d: pieceOf(pointsBetween(from.get(), to.get(), ms.get()), lap.get()),
  }));

  const stroke = {
    fill: "none",
    stroke: color ?? theme.control,
    strokeWidth: (strokeWidth * LINE_BOX.width) / width,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg
        width={width}
        height={(width * LINE_BOX.height) / LINE_BOX.width}
        viewBox={`0 0 ${LINE_BOX.width} ${LINE_BOX.height}`}
      >
        <AnimatedPath
          {...stroke}
          strokeOpacity={running ? WAITING_OPACITY : 1}
          animatedProps={wholeProps}
        />
        {runs ? <AnimatedPath {...stroke} animatedProps={pieceProps} /> : null}
      </Svg>
    </View>
  );
}
