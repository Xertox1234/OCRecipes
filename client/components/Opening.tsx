import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, useColorScheme, useWindowDimensions } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import {
  OPENING,
  leaveAt,
  openingFrame,
  progress,
  type OpeningFrame,
} from "@/components/opening-utils";
import { LOGO_BOWL, LOGO_COLOURS, LOGO_LINES } from "@/constants/logo";
import { REDUCED_FADE_MS } from "@/constants/kit-motion";

/** Whatever happens, the app shows after this. */
const GIVE_UP_MS = 10_000;
/** And this long after it is ready, if the animation never reports back. */
const READY_GIVE_UP_MS = 3_000;

// The native picture is 200 wide (`imageWidth` in app.json); the logo's box is 100.
const MARK = 200;
const UNIT = MARK / 100;
/** The middle of the bowl, and how far a landing line pushes it, in the logo's box. */
const BOWL_MIDDLE = 69;
const DIP = 4.5;

const FIRST_LEAVE = OPENING.writeStart + OPENING.loop;
const HOME_START = OPENING.homeStart - FIRST_LEAVE;
const HOME_END = OPENING.homeEnd - FIRST_LEAVE;
const REDUCED_END = REDUCED_FADE_MS / 1000;

const STILL: OpeningFrame = openingFrame(0, Infinity);

/** One line of writing. */
function Line({
  line: { x, y, width, height, radius },
  colour,
  written,
  dropped,
  frame,
}: {
  line: (typeof LOGO_LINES)[number];
  colour: string;
  written: "topLine" | "secondLine";
  dropped: "topDrop" | "secondDrop";
  frame: SharedValue<OpeningFrame>;
}) {
  const style = useAnimatedStyle(() => {
    const amount = frame.get()[written];
    const drop = frame.get()[dropped];
    return {
      // Never narrower than its round ends: it shrinks to a dot, then goes.
      width: Math.max(height, width * amount) * UNIT,
      opacity: amount > 0 && drop < 1 ? 1 : 0,
      transform: [
        { translateX: drop * (50 - x - width / 2) * UNIT },
        { translateY: drop * drop * drop * (60 - y) * UNIT },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        styles.line,
        {
          left: x * UNIT,
          top: y * UNIT,
          height: height * UNIT,
          borderRadius: radius * UNIT,
          backgroundColor: colour,
        },
        style,
      ]}
    />
  );
}

function Bowl({ colour }: { colour: string }) {
  return (
    <Svg width={MARK} height={MARK} viewBox="0 0 100 100">
      <Path d={LOGO_BOWL} fill={colour} />
    </Svg>
  );
}

/**
 * The moving opening. It takes over from the native splash picture in the same
 * place and size, writes until the app is ready, then becomes the page.
 */
export function Opening({
  ready,
  pageColour,
  onDone,
}: {
  ready: boolean;
  pageColour: string;
  onDone: () => void;
}) {
  // The phone's setting, not the app's: the native picture follows the phone.
  const colours =
    LOGO_COLOURS[useColorScheme() === "dark" ? "iconDark" : "icon"];
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [pageShown, setPageShown] = useState(false);

  const done = useRef(false);
  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDone();
  }, [onDone]);

  useEffect(() => {
    const timer = setTimeout(finish, GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [finish]);

  const isReady = useSharedValue(false);
  useEffect(() => {
    if (!ready) return undefined;
    isReady.set(true);
    const timer = setTimeout(finish, READY_GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [ready, isReady, finish]);

  const frame = useSharedValue<OpeningFrame>(STILL);
  const leave = useSharedValue(Infinity);
  const told = useSharedValue<"nothing" | "shown" | "done">("nothing");
  // Not the frame's own `timeSinceFirstFrame`: that starts again at 0 whenever
  // this component renders, and the opening would play twice.
  const startedAt = useSharedValue(-1);
  const clock = useFrameCallback(({ timestamp }) => {
    if (startedAt.get() < 0) startedAt.set(timestamp);
    const t = (timestamp - startedAt.get()) / 1000;
    if (isReady.get() && leave.get() === Infinity) {
      leave.set(reducedMotion ? t : leaveAt(t));
    }
    const since = t - leave.get();
    frame.set(
      reducedMotion
        ? { ...STILL, fade: progress(since, 0, REDUCED_END) }
        : openingFrame(t, leave.get()),
    );
    if (told.get() === "nothing" && since >= (reducedMotion ? 0 : HOME_START)) {
      told.set("shown");
      scheduleOnRN(setPageShown, true);
    }
    if (
      told.get() === "shown" &&
      since >= (reducedMotion ? REDUCED_END : HOME_END)
    ) {
      told.set("done");
      scheduleOnRN(finish);
    }
  }, false);

  const started = useRef(false);
  const takeOver = () => {
    if (started.current) return;
    started.current = true;
    SplashScreen.hide();
    clock.setActive(true);
  };

  // Big enough that the flat top of the bowl clears the top of any screen.
  const fullSize = Math.max(width, height) / 13 / UNIT;
  const coverStyle = useAnimatedStyle(() => ({
    opacity: 1 - frame.get().fade,
  }));
  const bowlStyle = useAnimatedStyle(() => {
    const { dip, grow } = frame.get();
    return {
      transform: [
        {
          translateY:
            (dip * DIP * (1 - grow) - grow * (BOWL_MIDDLE - 50)) * UNIT,
        },
        { scale: 1 + (fullSize - 1) * grow },
      ],
    };
  });
  // The bowl has become the page's colour early in its growth.
  const pageBowlStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, frame.get().grow / 0.08),
  }));
  // Then the first bowl goes, or it shows as a thin line around the page's.
  const firstBowlStyle = useAnimatedStyle(() => ({
    opacity: frame.get().grow < 0.08 ? 1 : 0,
  }));

  return (
    <Animated.View
      testID="opening"
      onLayout={takeOver}
      pointerEvents={pageShown ? "none" : "auto"}
      // Android fades each layer by itself without this, and the bowl and the
      // colour behind it show through the page.
      needsOffscreenAlphaCompositing
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.cover,
        { backgroundColor: colours.background ?? undefined },
        coverStyle,
      ]}
    >
      <Animated.View style={styles.mark}>
        <Line
          line={LOGO_LINES[0]}
          colour={colours.lines}
          written="topLine"
          dropped="topDrop"
          frame={frame}
        />
        <Line
          line={LOGO_LINES[1]}
          colour={colours.lines}
          written="secondLine"
          dropped="secondDrop"
          frame={frame}
        />
        <Animated.View style={[styles.bowl, bowlStyle]}>
          <Animated.View style={firstBowlStyle}>
            <Bowl colour={colours.bowl} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, pageBowlStyle]}>
            <Bowl colour={pageColour} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  mark: {
    width: MARK,
    height: MARK,
  },
  line: {
    position: "absolute",
  },
  bowl: {
    position: "absolute",
    top: 0,
    left: 0,
    width: MARK,
    height: MARK,
    transformOrigin: ["50%", `${BOWL_MIDDLE}%`, 0],
  },
});
