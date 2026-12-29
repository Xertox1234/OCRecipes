import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";

import { ThemedText, type ThemedTextProps } from "@/components/ThemedText";
import { FontFamily } from "@/constants/theme";
import { formatStat } from "./display-utils";
import { kitAnimate, useKitMotion } from "./motion";
import { countPlaces, openPlace, rollingDigit } from "./rolling-number-utils";

type ThemedTextType = NonNullable<ThemedTextProps["type"]>;

interface RollingNumberProps {
  value: number;
  decimals?: number;
  type?: ThemedTextType;
  color?: string;
  /** Semibold, for a title. */
  strong?: boolean;
  /** Read aloud instead of the number ("1,170 calories left"). */
  spoken?: string;
  /** How far the reader's text size may grow it, as on `ThemedText`. */
  maxScale?: number;
}

/** One place's whole wheel, with a second 0 so 9 can turn to 0. */
const WHEEL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

/** The roll now showing: from one number of units to another. */
type Roll = { from: number; to: number };

/**
 * A number whose digits roll to a new value. Each place is as wide as a "0",
 * so nothing beside it moves unless the number gains or loses a digit. A
 * screen reader hears the number it is going to, once. Below zero shows 0.
 */
export function RollingNumber(props: RollingNumberProps) {
  if (!Number.isFinite(props.value)) {
    const { type, color, strong, spoken, maxScale } = props;
    return (
      <ThemedText
        type={type}
        maxScale={maxScale}
        accessibilityLabel={spoken}
        style={[color ? { color } : null, strong && styles.strong]}
      >
        {formatStat(props.value)}
      </ThemedText>
    );
  }
  return <Rolling {...props} />;
}

function Rolling({
  value,
  decimals = 0,
  type = "body",
  color,
  strong,
  spoken,
  maxScale,
}: RollingNumberProps) {
  const { reducedMotion } = useKitMotion();
  const units = Math.max(0, Math.round(value * Math.pow(10, decimals)));

  // Never fewer than it has shown: a digit that rolls away needs its column.
  const needed = countPlaces(units, decimals);
  const [places, setPlaces] = useState(needed);
  if (needed > places) setPlaces(needed);

  const roll = useSharedValue<Roll>({ from: units, to: units });
  // How far along, not the number itself: a spring goes a little past its
  // end, and a counter must not run past the number and come back.
  const along = useSharedValue(1);

  useEffect(() => {
    scheduleOnUI(() => {
      "worklet";
      const { from, to } = roll.get();
      if (to === units) return;
      roll.set({
        from: from + (to - from) * Math.min(1, along.get()),
        to: units,
      });
      along.set(0);
      along.set(kitAnimate(1, "settle", reducedMotion));
    });
  }, [units, reducedMotion, roll, along]);

  const [zero, setZero] = useState(0);
  const [commaWidth, setCommaWidth] = useState(0);
  const face = strong && styles.strong;
  const ink = [color ? { color } : null, face];

  return (
    <View
      accessible
      accessibilityLabel={
        spoken ?? formatStat(units / 10 ** decimals, decimals)
      }
      style={styles.box}
    >
      <View
        style={styles.row}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {/* Measures a "0" and a comma at the reader's own text size. */}
        <View style={styles.measure} pointerEvents="none">
          <ThemedText
            type={type}
            maxScale={maxScale}
            style={[styles.digit, face]}
            onLayout={(e) => setZero(e.nativeEvent.layout.width)}
          >
            {"0"}
          </ThemedText>
          <ThemedText
            type={type}
            maxScale={maxScale}
            style={face}
            onLayout={(e) => setCommaWidth(e.nativeEvent.layout.width)}
          >
            {","}
          </ThemedText>
        </View>
        {Array.from({ length: places }, (_, i) => {
          const place = places - 1 - i;
          const above = place - decimals;
          const comma = above > 0 && above % 3 === 0;
          return (
            <React.Fragment key={place}>
              <Place
                place={place}
                decimals={decimals}
                width={zero ? zero + (comma ? commaWidth : 0) : undefined}
                roll={roll}
                along={along}
              >
                <View style={zero ? { width: zero } : null}>
                  {/* Gives the window the type's own height. */}
                  <ThemedText
                    type={type}
                    maxScale={maxScale}
                    style={[styles.digit, face, styles.unseen]}
                  >
                    {"0"}
                  </ThemedText>
                  <Wheel place={place} roll={roll} along={along}>
                    <ThemedText
                      type={type}
                      maxScale={maxScale}
                      style={[styles.digit, ink]}
                    >
                      {WHEEL.join("\n")}
                    </ThemedText>
                  </Wheel>
                </View>
                {comma && (
                  <ThemedText type={type} maxScale={maxScale} style={ink}>
                    {","}
                  </ThemedText>
                )}
              </Place>
              {decimals > 0 && above === 0 && (
                <ThemedText type={type} maxScale={maxScale} style={ink}>
                  {"."}
                </ThemedText>
              )}
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
}

interface PlaceProps {
  place: number;
  roll: SharedValue<Roll>;
  along: SharedValue<number>;
  children: React.ReactNode;
}

/** The number showing right now. */
function showing(roll: SharedValue<Roll>, along: SharedValue<number>): number {
  "worklet";
  const { from, to } = roll.get();
  // Exactly `to` at the end, so no digit rests a hair off its line.
  return along.get() >= 1 ? to : from + (to - from) * along.get();
}

/** One digit's column. It opens and closes as the number gains or loses it. */
function Place({
  place,
  decimals,
  width,
  roll,
  along,
  children,
}: PlaceProps & { decimals: number; width: number | undefined }) {
  const style = useAnimatedStyle(() => {
    const open = openPlace(showing(roll, along), place, decimals);
    return width === undefined
      ? { opacity: open }
      : { opacity: open, width: width * open };
  });
  return (
    <Animated.View style={[styles.place, style]}>
      <View style={[styles.row, width ? { width } : null]}>{children}</View>
    </Animated.View>
  );
}

/** The digits 0 to 9 and 0 again, slid so the right one is in the window. */
function Wheel({ place, roll, along, children }: PlaceProps) {
  const style = useAnimatedStyle(() => {
    const { digit, shift } = rollingDigit(showing(roll, along), place);
    // Of the wheel's own height, so large text needs no measuring.
    const up = ((digit + shift) / WHEEL.length) * 100;
    return { transform: [{ translateY: `${-up}%` }] };
  });
  return (
    <Animated.View style={[styles.wheel, style]}>{children}</Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: "flex-start" },
  // Numbers read left to right in every language.
  row: { flexDirection: "row", direction: "ltr" },
  place: { overflow: "hidden" },
  wheel: { position: "absolute", top: 0, left: 0, right: 0 },
  digit: {
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    // Android's extra room above the first line would shift the wheel.
    includeFontPadding: false,
  },
  strong: { fontFamily: FontFamily.semiBold },
  unseen: { opacity: 0 },
  measure: {
    position: "absolute",
    top: 0,
    left: 0,
    // Room for both at any text size; they would wrap in a narrow number.
    width: 400,
    flexDirection: "row",
    opacity: 0,
  },
});
