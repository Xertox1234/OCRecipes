/**
 * Sending: the typed words themselves travel from the message line to where
 * the message sits, turning from `text` to `link` on the way. The message is
 * hidden until they land, and shown in the same step that takes them away.
 * Spec: docs/superpowers/specs/2026-12-25-line-parts.md, SendLift.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, type ViewInstance } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { yourTextStyle } from "@/components/coach/Messages";
import { kitAnimate } from "@/components/kit/motion";
import { AbsoluteFill, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { liftStart, samePlace, type Rect } from "./send-lift-utils";

/** Past this the message just shows. */
const PLACE_WAIT_MS = 300;

interface Lift {
  id: number;
  text: string;
  from: Rect;
  /** Null until the message has its place. */
  to: Rect | null;
}

const placeOf = (view: ViewInstance): Rect => {
  const { x, y, width, height } = view.getBoundingClientRect();
  return { x, y, width, height };
};

/** @param off Reduce Motion or a screen reader: the message just appears. */
export function useSendLift(off: boolean) {
  const [lift, setLift] = useState<Lift | null>(null);
  const wordsRef = useRef<ViewInstance>(null);
  const messageRef = useRef<ViewInstance>(null);
  const count = useRef(0);
  const flying = useRef(false);

  const end = (id?: number) => {
    if (id !== undefined && id !== count.current) return;
    flying.current = false;
    setLift(null);
  };
  /** Just before the words leave the line. One still in the air lands. */
  const begin = (typed: string) => {
    const text = typed.trim();
    if (off || !text || !wordsRef.current) return end();
    const line = placeOf(wordsRef.current);
    count.current += 1;
    flying.current = true;
    setLift({
      id: count.current,
      text,
      from: { ...line, y: line.y + Spacing.md },
      to: null,
    });
  };

  const waiting = lift !== null && lift.to === null ? lift.id : null;
  useEffect(() => {
    if (waiting === null) return undefined;
    const started = Date.now();
    let before: Rect | null = null;
    let frame = 0;
    const look = () => {
      const now = messageRef.current ? placeOf(messageRef.current) : null;
      if (now && samePlace(before, now)) {
        setLift((prev) => (prev?.id === waiting ? { ...prev, to: now } : prev));
        return;
      }
      if (Date.now() - started > PLACE_WAIT_MS) {
        flying.current = false;
        setLift((prev) => (prev?.id === waiting ? null : prev));
        return;
      }
      before = now;
      frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [waiting]);

  return {
    lift,
    wordsRef,
    messageRef,
    begin,
    end,
    /** For the scroll that goes with a send: the landing place holds still. */
    isFlying: () => flying.current,
  };
}

/** Over the whole screen, which `getBoundingClientRect` measures from. */
export function SendLift({
  lift,
  onLanded,
}: {
  lift: Lift;
  onLanded: (id: number) => void;
}) {
  const { theme } = useTheme();
  const { id, text, from, to } = lift;
  const fly = useSharedValue(0);
  const landing = to !== null;
  useEffect(() => {
    if (!landing) return;
    fly.set(
      kitAnimate(1, "morph", false, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(onLanded, id);
      }),
    );
  }, [landing, id, fly, onLanded]);

  const start = to ? liftStart(from, to) : { x: 0, y: 0 };
  const [startX, startY] = [start.x, start.y];
  const [textColor, linkColor] = [theme.text, theme.link];
  const travel = useAnimatedStyle(() => {
    const left = 1 - fly.get();
    return {
      transform: [{ translateX: startX * left }, { translateY: startY * left }],
    };
  });
  const turn = useAnimatedStyle(() => ({
    color: interpolateColor(fly.get(), [0, 1], [textColor, linkColor]),
  }));
  const place = to ?? from;
  return (
    <View
      style={styles.over}
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="send-lift"
    >
      <Animated.View
        style={[
          styles.words,
          { left: place.x, top: place.y, width: place.width },
          travel,
        ]}
      >
        <AnimatedText style={[yourTextStyle, turn]}>{text}</AnimatedText>
      </Animated.View>
    </View>
  );
}

const AnimatedText = Animated.createAnimatedComponent(Text);

const styles = StyleSheet.create({
  over: { ...AbsoluteFill, zIndex: 1 },
  words: { position: "absolute" },
});
