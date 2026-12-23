// The controls row's buttons, shared by every guided scanner so they look and
// answer the same. Each screen decides which to show and what they do.
import React from "react";
import { Pressable, StyleSheet, Text, TouchableOpacity } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useHaptics } from "@/hooks/useHaptics";
import { CameraColors, FontFamily } from "@/constants/theme";

const ICON_COLOR = "#FFFFFF"; // hardcoded — camera overlay

export function TorchButton({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  const haptics = useHaptics();
  return (
    <TouchableOpacity
      style={styles.iconBtn}
      onPress={() => {
        haptics.selection();
        onToggle();
      }}
      accessibilityLabel="Flashlight"
      accessibilityRole="switch"
      accessibilityState={{ checked: enabled }}
    >
      <Feather
        name={enabled ? "zap" : "zap-off"}
        size={20}
        color={ICON_COLOR}
        accessible={false}
      />
    </TouchableOpacity>
  );
}

export function TypeNumberButton({ onPress }: { onPress: () => void }) {
  const haptics = useHaptics();
  return (
    <TouchableOpacity
      style={styles.iconBtn}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      accessibilityLabel="Type the barcode number"
      accessibilityRole="button"
    >
      <Feather name="hash" size={20} color={ICON_COLOR} accessible={false} />
    </TouchableOpacity>
  );
}

export function SkipButton({
  onPress,
  label = "Skip",
  hint,
  disabled = false,
}: {
  onPress: () => void;
  /** What a screen reader says; the button always reads "Skip". */
  label?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const haptics = useHaptics();
  return (
    <TouchableOpacity
      style={[styles.skipBtn, disabled && styles.disabled]}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <Text style={styles.skipText}>Skip</Text>
    </TouchableOpacity>
  );
}

export function ShutterButton({
  armed,
  onPress,
  label = "Take photo",
  hint,
  busy = false,
}: {
  /** Whether a press takes a photo now. */
  armed: boolean;
  onPress: () => void;
  label?: string;
  hint: string;
  busy?: boolean;
}) {
  return (
    <Pressable
      style={[
        styles.shutter,
        armed && styles.shutterArmed,
        busy && styles.disabled,
      ]}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      // Mirrors the armed state into the a11y tree from the SAME `armed` the
      // yellow border reads, so the two can't diverge. Set explicitly rather
      // than via `disabled`: the screens deliberately gate capture on a
      // synchronous ref because `disabled` lags behind fast input, and a real
      // `disabled` would also swallow the press before the screen could
      // explain it.
      accessibilityState={{ disabled: !armed, ...(busy && { busy }) }}
      accessibilityHint={hint}
    />
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  skipBtn: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: CameraColors.overlayMedium,
    alignItems: "center",
    justifyContent: "center",
  },
  skipText: {
    color: CameraColors.text,
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
  },
  shutter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#FFF", // hardcoded — camera overlay
    borderWidth: 4,
    borderColor: "rgba(255,255,255,0.3)",
  },
  shutterArmed: {
    borderColor: "#FFD60A", // hardcoded — matches FocusRing's focus-ring yellow (Task 6)
    shadowColor: "#FFD60A", // hardcoded — same focus-ring yellow, for the shadow glow
    shadowOpacity: 0.6,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  disabled: { opacity: 0.4 },
});
