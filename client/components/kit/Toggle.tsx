import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { kitAnimate, useKitMotion } from "./motion";
import { useKitHaptics } from "./useKitHaptics";

const WIDTH = 60;
const HEIGHT = 34;
const KNOB = 28;
const KNOB_PRESSED = 34;
const INSET = (HEIGHT - KNOB) / 2;

interface ToggleProps {
  label: string;
  /** A second line under the label. */
  hint?: string;
  value: boolean;
  /**
   * Return the save's promise and the switch goes over at once, then back if
   * it fails. Saying why is the caller's job, and so is `value` once it's saved.
   */
  onChange: (next: boolean) => void | Promise<void>;
  disabled?: boolean;
  /** Why it can't be used now, shown and spoken in place of the hint. */
  disabledReason?: string;
  /** Takes no presses while something saves, without dimming. */
  busy?: boolean;
  /** `onChange` gives the vibration, as when a press opens the upgrade page. */
  quiet?: boolean;
  icon?: React.ComponentProps<typeof Feather>["name"];
  testID?: string;
}

/** A labelled on/off row. All of it is the switch. */
export function Toggle({
  label,
  hint,
  value,
  onChange,
  disabled,
  disabledReason,
  busy,
  quiet,
  icon,
  testID,
}: ToggleProps) {
  const { theme } = useTheme();
  const haptic = useKitHaptics();
  const { reducedMotion } = useKitMotion();

  /** What a save still under way will make it. */
  const [saving, setSaving] = useState<boolean | null>(null);
  const latest = useRef(0);
  const on = saving ?? value;

  const press = () => {
    const next = !on;
    if (!quiet) haptic(next ? "confirm" : "tap");
    const save = onChange(next);
    const mine = ++latest.current;
    if (!save) {
      setSaving(null);
      return;
    }
    setSaving(next);
    // Saved or not, `value` is the truth again; an older save has no say.
    const settle = () => {
      if (latest.current === mine) setSaving(null);
    };
    save.then(settle, settle);
  };

  const along = useSharedValue(on ? 1 : 0);
  const held = useSharedValue(0);
  useEffect(() => {
    along.set(kitAnimate(on ? 1 : 0, "settle", reducedMotion));
  }, [on, along, reducedMotion]);
  const hold = (to: 0 | 1) => held.set(kitAnimate(to, "snappy", reducedMotion));

  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      along.get(),
      [0, 1],
      [theme.controlOff, theme.control],
    ),
  }));
  const knobStyle = useAnimatedStyle(() => {
    const at = Math.min(1, Math.max(0, along.get()));
    const width = KNOB + (KNOB_PRESSED - KNOB) * held.get();
    return {
      width,
      transform: [{ translateX: at * (WIDTH - INSET * 2 - width) }],
    };
  });

  const off = !!disabled || !!disabledReason;
  const second = disabledReason ?? hint;
  return (
    <Pressable
      testID={testID}
      onPress={press}
      onPressIn={() => hold(1)}
      onPressOut={() => hold(0)}
      disabled={off || !!busy}
      accessibilityRole="switch"
      accessibilityLabel={
        disabledReason ? `${label}, ${disabledReason}` : label
      }
      accessibilityHint={disabledReason ? undefined : hint}
      accessibilityState={{
        checked: on,
        disabled: off || !!busy,
        busy: !!busy,
      }}
      style={[styles.row, off && !disabledReason && styles.disabled]}
    >
      {icon ? (
        <Feather
          name={icon}
          size={20}
          color={theme.textSecondary}
          accessible={false}
        />
      ) : null}
      <View style={styles.text}>
        <ThemedText type="body">{label}</ThemedText>
        {second ? (
          <ThemedText type="caption" style={{ color: theme.textSecondary }}>
            {second}
          </ThemedText>
        ) : null}
      </View>
      <Animated.View
        style={[
          styles.track,
          // The reason stays readable, so only the switch dims.
          disabledReason ? styles.disabled : null,
          trackStyle,
        ]}
      >
        <Animated.View
          style={[styles.knob, { backgroundColor: theme.onControl }, knobStyle]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  disabled: { opacity: 0.4 },
  text: { flex: 1 },
  // The knob counts from the left in every language.
  track: {
    width: WIDTH,
    height: HEIGHT,
    borderRadius: HEIGHT / 2,
    padding: INSET,
    direction: "ltr",
  },
  knob: { height: KNOB, borderRadius: KNOB / 2 },
});
