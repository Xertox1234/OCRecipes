// client/camera/components/BarcodeViewfinder.tsx
import React, { useEffect } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { AbsoluteFill } from "@/constants/theme";
import {
  expandTimingConfig,
  reticleHugSpringConfig,
} from "@/constants/animations";
import { getHugTarget, type ViewRect } from "../utils/barcode-framing";
import {
  BARCODE_RETICLE,
  CONFIDENCE_COLORS,
  LABEL_RETICLE,
} from "./ScanReticle-utils";

const CORNER_LEN = 26;
const STROKE = 3;
const LINE_WIDTH = 3;
// Faint guide bars that make the frame read as "a barcode goes here".
const BAR_WIDTHS = [3, 1, 2, 1, 4, 1, 1, 3, 2, 1, 3, 1, 2, 4, 1, 2, 1, 3, 1, 2];
const SCAN_LINE = "#22c55e"; // hardcoded — live-camera overlay, not theme-able
const SCAN_TINT = "rgba(34, 197, 94, 0.18)"; // hardcoded — live-camera overlay

interface Frame {
  cx: SharedValue<number>;
  cy: SharedValue<number>;
  halfWidth: SharedValue<number>;
  halfHeight: SharedValue<number>;
  confidence: SharedValue<number>;
}

interface CornerProps {
  frame: Frame;
  /** Which side of the frame's middle: -1 is left or top, 1 right or bottom. */
  sideX: -1 | 1;
  sideY: -1 | 1;
}

/** One corner, moved by a transform so the frame can follow a live barcode. */
function Corner({ frame, sideX, sideY }: CornerProps) {
  const { cx, cy, halfWidth, halfHeight, confidence } = frame;
  const animated = useAnimatedStyle(() => ({
    borderColor: interpolateColor(
      confidence.value,
      [0, 0.5, 1],
      [...CONFIDENCE_COLORS],
    ),
    transform: [
      {
        translateX:
          cx.value + sideX * halfWidth.value - (sideX > 0 ? CORNER_LEN : 0),
      },
      {
        translateY:
          cy.value + sideY * halfHeight.value - (sideY > 0 ? CORNER_LEN : 0),
      },
    ],
  }));
  const shape =
    sideY < 0
      ? sideX < 0
        ? styles.tl
        : styles.tr
      : sideX < 0
        ? styles.bl
        : styles.br;
  return <Animated.View style={[styles.corner, shape, animated]} />;
}

interface Props {
  /**
   * What the frame is for: a wide barcode (the line sweeps across it), or a
   * tall nutrition label (the line sweeps down it). Barcode by default.
   */
  shape?: "barcode" | "label";
  /** The barcode being held or just read, in view points: the frame closes on it. */
  hug?: ViewRect;
  /** Space kept clear at the bottom (controls): the frame centres above it. */
  bottomInset?: number;
  /** 0 while looking, rising while a code holds, 1 from the lock on. */
  confidence: number;
  /** False while the viewfinder settles: drawn dim, not yet listening. */
  armed: boolean;
  /** The lock is in, or the label is being read: the scan line sweeps. */
  sweeping: boolean;
  /** The read is in: the frame fills green. */
  found: boolean;
  /** How long one sweep across and back takes. */
  sweepMs: number;
  reducedMotion: boolean;
}

/**
 * The Coach's scanner used this until it took the main scanner's frame
 * (ScanReticle); no screen uses it now. Barcode- or label-shaped. Its corners
 * close on the barcode and go white → amber → green while it is held, a scan
 * line sweeps over it once it locks (or while the label is read), and it fills
 * green when the read is in. With Reduce Motion the frame jumps instead of
 * gliding and the sweep becomes a still tint; the pacing stays the same.
 */
export function BarcodeViewfinder({
  shape = "barcode",
  hug,
  bottomInset = 0,
  confidence,
  armed,
  sweeping,
  found,
  sweepMs,
  reducedMotion,
}: Props) {
  const isLabel = shape === "label";
  const window = useWindowDimensions();
  const hugging = hug !== undefined;
  // A label, or a barcode lying on its side: the line runs down the frame.
  const sweepsDown = isLabel || (hug !== undefined && hug.height > hug.width);
  // The camera and this overlay fill the window, so its middle is theirs.
  const { cx, cy, width, height } = hug
    ? getHugTarget(hug)
    : {
        cx: window.width / 2,
        cy: (window.height - bottomInset) / 2,
        ...(isLabel ? LABEL_RETICLE : BARCODE_RETICLE),
      };
  const frameX = useSharedValue(cx);
  const frameY = useSharedValue(cy);
  const halfWidth = useSharedValue(width / 2);
  const halfHeight = useSharedValue(height / 2);
  const conf = useSharedValue(0);
  const frame = {
    cx: frameX,
    cy: frameY,
    halfWidth,
    halfHeight,
    confidence: conf,
  };
  const presence = useSharedValue(0.35);
  const sweep = useSharedValue(0);

  // The short fades below stay under Reduce Motion on purpose; the sweep
  // becomes a still tint, and the frame jumps instead of moving.
  useEffect(() => {
    conf.set(withTiming(confidence, { duration: 120 }));
  }, [conf, confidence]);

  // Closing on a barcode is a spring, which carries its speed as the code
  // moves; every other change of place or shape is a short glide. While the
  // fill or the sweep shows, the corners jump with the box that holds it.
  const filled = sweeping || found;
  useEffect(() => {
    const move = (value: number) => {
      if (reducedMotion || filled) return value;
      return hugging
        ? withSpring(value, reticleHugSpringConfig)
        : withTiming(value, expandTimingConfig);
    };
    frameX.set(move(cx));
    frameY.set(move(cy));
    halfWidth.set(move(width / 2));
    halfHeight.set(move(height / 2));
  }, [
    frameX,
    frameY,
    halfWidth,
    halfHeight,
    cx,
    cy,
    width,
    height,
    hugging,
    filled,
    reducedMotion,
  ]);

  useEffect(() => {
    presence.set(withTiming(armed ? 1 : 0.35, { duration: 250 }));
  }, [presence, armed]);

  const animateSweep = sweeping && !reducedMotion;
  useEffect(() => {
    if (!animateSweep) {
      cancelAnimation(sweep);
      sweep.set(0);
      return;
    }
    sweep.set(0);
    sweep.set(
      withRepeat(
        withTiming(1, {
          duration: sweepMs / 2,
          easing: Easing.inOut(Easing.quad),
        }),
        2,
        true,
      ),
    );
  }, [animateSweep, sweep, sweepMs]);

  const frameStyle = useAnimatedStyle(() => ({ opacity: presence.value }));
  const lineStyle = useAnimatedStyle(() => ({
    transform: sweepsDown
      ? [{ translateY: sweep.value * (height - LINE_WIDTH) }]
      : [{ translateX: sweep.value * (width - LINE_WIDTH) }],
  }));

  const tinted = found || (sweeping && reducedMotion);

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Animated.View style={[StyleSheet.absoluteFill, frameStyle]}>
        {/* Where the frame comes to rest. It holds the fill and the sweep,
            and the corners keep to it while either shows. */}
        <View
          testID="barcode-viewfinder-area"
          style={[
            styles.area,
            { left: cx - width / 2, top: cy - height / 2, width, height },
          ]}
        >
          {tinted && (
            <View
              testID="barcode-viewfinder-tint"
              style={[StyleSheet.absoluteFill, styles.tint]}
            />
          )}
          {/* A guide for an empty frame: a real barcode replaces it. */}
          {!isLabel && !hugging && (
            <View style={styles.bars}>
              {BAR_WIDTHS.map((w, i) => (
                <View key={i} style={[styles.bar, { width: w }]} />
              ))}
            </View>
          )}
          {animateSweep && (
            <Animated.View
              testID="barcode-viewfinder-sweep"
              style={[sweepsDown ? styles.lineDown : styles.line, lineStyle]}
            />
          )}
        </View>
        <Corner frame={frame} sideX={-1} sideY={-1} />
        <Corner frame={frame} sideX={1} sideY={-1} />
        <Corner frame={frame} sideX={-1} sideY={1} />
        <Corner frame={frame} sideX={1} sideY={1} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: {
    position: "absolute",
  },
  tint: {
    backgroundColor: SCAN_TINT,
    borderRadius: 6,
  },
  bars: {
    ...AbsoluteFill,
    flexDirection: "row",
    alignItems: "stretch",
    justifyContent: "space-evenly",
    paddingHorizontal: 28,
    paddingVertical: 34,
    opacity: 0.16,
  },
  bar: {
    backgroundColor: "#FFFFFF", // hardcoded — live-camera overlay
  },
  line: {
    position: "absolute",
    top: 10,
    bottom: 10,
    left: 0,
    width: LINE_WIDTH,
    borderRadius: LINE_WIDTH,
    backgroundColor: SCAN_LINE,
    shadowColor: SCAN_LINE,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  lineDown: {
    position: "absolute",
    left: 10,
    right: 10,
    top: 0,
    height: LINE_WIDTH,
    borderRadius: LINE_WIDTH,
    backgroundColor: SCAN_LINE,
    shadowColor: SCAN_LINE,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  corner: {
    position: "absolute",
    top: 0,
    left: 0,
    width: CORNER_LEN,
    height: CORNER_LEN,
  },
  tl: {
    borderTopWidth: STROKE,
    borderLeftWidth: STROKE,
    borderTopLeftRadius: 6,
  },
  tr: {
    borderTopWidth: STROKE,
    borderRightWidth: STROKE,
    borderTopRightRadius: 6,
  },
  bl: {
    borderBottomWidth: STROKE,
    borderLeftWidth: STROKE,
    borderBottomLeftRadius: 6,
  },
  br: {
    borderBottomWidth: STROKE,
    borderRightWidth: STROKE,
    borderBottomRightRadius: 6,
  },
});
