import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

import { ThemedText } from "@/components/ThemedText";
import { KIT_SPRINGS } from "@/constants/kit-motion";
import { FontFamily, MAX_FONT_SCALE_CONSTRAINED } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { LineDrawing } from "./LineDrawing";
import { kitAnimate, useKitMotion } from "./motion";
import { slideFinishes, slideSideRoom } from "./slide-to-log-utils";
import { useKitHaptics } from "./useKitHaptics";

const HANDLE = 56;
const RAIL = 64;
const INSET = (RAIL - HANDLE) / 2;
/** How far a tap moves the handle, to show that it slides. */
const NUDGE = 18;
const TAP_AGAIN_MS = 3000;

export type SlideToLogState = "ready" | "saving" | "logged";

interface SlideToLogProps {
  /** The parent's, so what was saved is decided in one place. */
  state: SlideToLogState;
  onLog: () => void;
  /** Leave it out once Undo is over. */
  onUndo?: () => void;
  /** Nothing to log, or the last slide is still being taken back. */
  disabled?: boolean;
  /** A finger took the handle, or let it go: don't take it away in between. */
  onSliding?: (sliding: boolean) => void;
  label?: string;
  /** What it does, in full: "Log Greek yoghurt, 150 calories". */
  accessibilityLabel: string;
}

/**
 * Throw the handle to the right to log food; slide it back to undo. Two taps
 * log as well, and a screen reader, switch or keyboard needs only one press.
 */
export function SlideToLog({
  state,
  onLog,
  onUndo,
  disabled = false,
  onSliding,
  label = "Slide to log",
  accessibilityLabel,
}: SlideToLogProps) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  const { reducedMotion } = useKitMotion();
  const canUndo = state === "logged" && onUndo !== undefined;
  const live = !disabled && (state === "ready" || canUndo);

  const [travel, setTravel] = useState(0);
  /** Goes up with each finished slide, so one the parent turns down goes home. */
  const [slides, setSlides] = useState(0);
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const dragging = useSharedValue(false);
  /** This touch slid the handle, so the press that ends it is not a tap. */
  const slidThisTouch = useSharedValue(false);
  const home = state === "ready" ? 0 : travel;

  useEffect(() => {
    // While dragging, the gesture owns the handle.
    if (dragging.get()) return;
    x.set(kitAnimate(home, "settle", reducedMotion));
  }, [home, slides, reducedMotion, x, dragging]);

  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const disarm = () => {
    clearTimeout(timer.current);
    setArmed(false);
  };

  const before = useRef(state);
  useEffect(() => {
    if (before.current === state) return;
    before.current = state;
    if (state === "saving") {
      AccessibilityInfo.announceForAccessibility("Saving");
    } else if (state === "logged") {
      haptic("success");
      AccessibilityInfo.announceForAccessibility("Logged");
    }
  }, [state, haptic]);

  /** The whole job at once: log it, or take it back. */
  const finish = () => {
    if (!live) return;
    disarm();
    if (state === "ready") onLog();
    else if (canUndo) onUndo();
  };
  const slid = () => {
    setSlides((n) => n + 1);
    finish();
  };
  const sliding = (now: boolean) => onSliding?.(now);
  /** A finger is on it. A keyboard's press comes with no touch at all. */
  const touched = useRef(false);
  const lift = () => {
    // After the press that this touch ends with.
    setTimeout(() => (touched.current = false), 0);
  };
  const press = () => {
    if (touched.current) tap();
    else finish();
  };
  const tap = () => {
    if (slidThisTouch.get()) {
      slidThisTouch.set(false);
      return;
    }
    if (state !== "ready" || armed) {
      finish();
      return;
    }
    haptic("tap");
    setArmed(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setArmed(false), TAP_AGAIN_MS);
    if (!reducedMotion) {
      x.set(
        withSequence(
          kitAnimate(NUDGE, "snappy", false),
          kitAnimate(0, "settle", false),
        ),
      );
    }
  };

  const pan = usePanGesture({
    enabled: live && travel > 0,
    // Up and down belongs to the chat until a sideways drag has begun.
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onBegin: () => slidThisTouch.set(false),
    onActivate: (e) => {
      dragging.set(true);
      slidThisTouch.set(true);
      start.set(x.get() - e.translationX);
      scheduleOnRN(disarm);
      scheduleOnRN(sliding, true);
    },
    onUpdate: (e) => {
      x.set(Math.min(travel, Math.max(0, start.get() + e.translationX)));
    },
    onDeactivate: (e) => {
      dragging.set(false);
      scheduleOnRN(sliding, false);
      // Cancelled is the phone taking the touch, not a person letting go.
      const done =
        !e.canceled &&
        (state === "ready"
          ? slideFinishes(x.get(), e.velocityX, travel)
          : canUndo && slideFinishes(travel - x.get(), -e.velocityX, travel));
      const to = done ? travel - home : home;
      x.set(
        reducedMotion
          ? to
          : withSpring(to, { ...KIT_SPRINGS.settle, velocity: e.velocityX }),
      );
      if (done) scheduleOnRN(slid);
    },
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const next = Math.max(0, e.nativeEvent.layout.width - RAIL);
    // In place at once on first layout, not sliding in from the start.
    if (!dragging.get()) x.set(state === "ready" ? 0 : next);
    setTravel(next);
  };

  // Held inside the rail, where a hard throw would push it out.
  const handleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.min(travel, Math.max(0, x.get())) }],
  }));
  const fillStyle = useAnimatedStyle(() => ({
    width: Math.min(travel, Math.max(0, x.get())) + RAIL,
  }));

  const words = {
    ready: armed ? "Tap again to log" : label,
    saving: "Saving…",
    logged: canUndo ? "Slide back to undo" : "Logged",
  }[state];
  const spoken = {
    ready: accessibilityLabel,
    saving: accessibilityLabel,
    logged: canUndo ? "Logged. Undo" : "Logged",
  }[state];

  return (
    <GestureDetector gesture={pan}>
      <Pressable
        onLayout={onLayout}
        onPressIn={() => (touched.current = true)}
        onPressOut={lift}
        onPress={press}
        disabled={!live}
        // A press from a screen reader does the job at once. iPhones send it
        // as a tap of its own, Android as the "activate" action.
        onAccessibilityTap={finish}
        accessibilityActions={
          Platform.OS === "android" ? [{ name: "activate" }] : undefined
        }
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "activate") finish();
        }}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityState={{ disabled: !live, busy: state === "saving" }}
        style={[
          styles.rail,
          {
            backgroundColor: theme.backgroundTertiary,
            marginHorizontal: slideSideRoom(Platform.OS),
          },
          disabled && styles.off,
        ]}
      >
        <Animated.View
          style={[
            styles.fill,
            { backgroundColor: theme.accentWash },
            fillStyle,
          ]}
        />
        <View style={styles.words}>
          <ThemedText
            type="body"
            numberOfLines={2}
            maxScale={MAX_FONT_SCALE_CONSTRAINED}
            style={styles.word}
          >
            {words}
          </ThemedText>
        </View>
        <Animated.View
          style={[
            styles.handle,
            { backgroundColor: theme.control },
            handleStyle,
          ]}
        >
          <LineDrawing
            shape={state === "logged" ? "tick" : "arrow"}
            width={34}
            color={theme.onControl}
          />
        </Animated.View>
      </Pressable>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // The handle counts from the left in every language.
  rail: {
    minHeight: RAIL,
    borderRadius: RAIL / 2,
    justifyContent: "center",
    overflow: "hidden",
    direction: "ltr",
  },
  off: { opacity: 0.4 },
  fill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: RAIL / 2,
  },
  // Clear of the handle at either end.
  words: { paddingHorizontal: RAIL + INSET, paddingVertical: INSET },
  word: { fontFamily: FontFamily.semiBold, textAlign: "center" },
  handle: {
    position: "absolute",
    left: INSET,
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
