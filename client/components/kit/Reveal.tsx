import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { kitAnimate, useKitMotion } from "./motion";

interface RevealProps {
  open: boolean;
  /** Fully open, so a screen reader can be sent inside. */
  onOpened?: () => void;
  children: React.ReactNode;
}

/**
 * Space that opens and closes with `settle`. Its real height changes, so what
 * is below travels with it. Its children are mounted from the moment it opens
 * until it has closed. Don't nest one in another: the outer would trail behind.
 */
export function Reveal({ open, onOpened, children }: RevealProps) {
  const { reducedMotion } = useKitMotion();
  const [mounted, setMounted] = useState(open);
  // Inside a space 0 high, the phone measures its children as 0 too, so they
  // are laid out apart from it. One that starts open stays in the flow until
  // it has closed: taken out while open, its space would drop shut.
  const [apart, setApart] = useState(!open);
  if (open && !mounted) {
    setMounted(true);
    setApart(true);
  }
  // One that starts open has its natural height until it first closes, so it
  // is never drawn empty. Never the other way: Reanimated keeps an old height.
  const [free, setFree] = useState(open);
  if (free && !open) setFree(false);
  const [full, setFull] = useState(0);
  const height = useSharedValue(0);
  // The latest one, so a new `onOpened` doesn't start the opening again.
  const opened = useRef(onOpened);
  useEffect(() => {
    opened.current = onOpened;
  }, [onOpened]);

  // From an effect, not `onLayout`: a write before the first commit is lost.
  useEffect(() => {
    if (free) {
      height.set(full);
      return;
    }
    if (open && full === 0) return;
    const finish = () => {
      if (open) opened.current?.();
      else setMounted(false);
    };
    height.set(
      kitAnimate(open ? full : 0, "settle", reducedMotion, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(finish);
      }),
    );
  }, [free, full, height, open, reducedMotion]);

  const style = useAnimatedStyle(() =>
    free ? {} : { height: Math.max(0, height.get()) },
  );

  if (!mounted) return null;
  return (
    <Animated.View
      style={[styles.clip, style]}
      pointerEvents={open ? "auto" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
    >
      <View
        collapsable={false}
        style={apart && styles.apart}
        onLayout={(e) => {
          const next = e.nativeEvent.layout.height;
          if (next > 0) setFull(next);
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  apart: { position: "absolute", top: 0, left: 0, right: 0 },
});
