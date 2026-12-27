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
import { liftPath, samePlace, type Rect } from "./send-lift-utils";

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
  const chatRef = useRef<ViewInstance>(null);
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
    const giveUp = () => {
      flying.current = false;
      setLift((prev) => (prev?.id === waiting ? null : prev));
    };
    const look = () => {
      const now = messageRef.current ? placeOf(messageRef.current) : null;
      if (now && samePlace(before, now)) {
        // Taller than the chat: the words would fly over what is above it.
        const top = chatRef.current ? placeOf(chatRef.current).y : 0;
        if (now.y < top) return giveUp();
        setLift((prev) => (prev?.id === waiting ? { ...prev, to: now } : prev));
        return;
      }
      if (Date.now() - started > PLACE_WAIT_MS) return giveUp();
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
    /** What the messages are clipped to. */
    chatRef,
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

  // The words stay laid out where they start: the offset reaches the screen a
  // frame after the layout, and would show them landed first.
  const { x: pathX, y: pathY } = to ? liftPath(from, to) : { x: 0, y: 0 };
  const [textColor, linkColor] = [theme.text, theme.link];
  const travel = useAnimatedStyle(() => ({
    transform: [
      { translateX: pathX * fly.get() },
      { translateY: pathY * fly.get() },
    ],
  }));
  const turn = useAnimatedStyle(() => ({
    color: interpolateColor(fly.get(), [0, 1], [textColor, linkColor]),
  }));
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
          { left: from.x, top: from.y, width: (to ?? from).width },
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
