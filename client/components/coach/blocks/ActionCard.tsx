import React, { useState, useCallback, useRef, useEffect } from "react";
import { FontFamily } from "@/constants/theme";
import { coachCardButton, coachCardSurface } from "./coach-card-style";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  AccessibilityInfo,
  Platform,
} from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { PressableScale } from "@/components/PressableScale";
import type { ActionCard as ActionCardType } from "@shared/schemas/coach-blocks";

type FeedbackState = "idle" | "loading" | "success" | "error";

interface Props {
  block: ActionCardType;
  onAction?: (action: Record<string, unknown>) => void;
  onPressAsync?: () => Promise<void>;
  /** Tells the chat the button was tapped (Coach roadmap C2). */
  onTap?: (control: "button") => void;
}

const ActionCard = React.memo(function ActionCard({
  block,
  onAction,
  onPressAsync,
  onTap,
}: Props) {
  const { theme } = useTheme();
  const [state, setState] = useState<FeedbackState>("idle");
  const stateRef = useRef<FeedbackState>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setFeedbackState = useCallback((s: FeedbackState) => {
    stateRef.current = s;
    setState(s);
    // Announce state transitions to screen readers. The Pressable below has
    // `accessibilityLiveRegion="polite"` which covers Android; iOS-only here
    // to avoid Android double-announcing. See docs/rules/accessibility.md.
    if (Platform.OS === "ios") {
      if (s === "success") {
        AccessibilityInfo.announceForAccessibility("Done");
      } else if (s === "error") {
        AccessibilityInfo.announceForAccessibility("Failed");
      }
    }
  }, []);

  const handlePress = useCallback(async () => {
    if (stateRef.current !== "idle") return;
    onTap?.("button");
    if (onPressAsync) {
      setFeedbackState("loading");
      try {
        await onPressAsync();
        setFeedbackState("success");
        timerRef.current = setTimeout(() => setFeedbackState("idle"), 1500);
      } catch {
        setFeedbackState("error");
        timerRef.current = setTimeout(() => setFeedbackState("idle"), 1500);
      }
    } else {
      onAction?.(block.action as Record<string, unknown>);
    }
  }, [onPressAsync, onAction, onTap, block.action, setFeedbackState]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const label =
    state === "success"
      ? "Done"
      : state === "error"
        ? "Failed"
        : block.actionLabel;

  // Fills under white text use the solid tones; success/error are text
  // colours and fail contrast under white in dark mode.
  const buttonBg =
    state === "success"
      ? theme.successSolid
      : state === "error"
        ? theme.errorSolid
        : theme.text;
  const buttonFg =
    state === "success" || state === "error"
      ? theme.buttonText
      : theme.backgroundRoot;

  return (
    <View style={[styles.container, coachCardSurface(theme)]}>
      <View style={styles.content}>
        <Text style={[styles.title, { color: theme.text }]}>{block.title}</Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          {block.subtitle}
        </Text>
      </View>
      <PressableScale
        style={[styles.button, { backgroundColor: buttonBg }]}
        onPress={handlePress}
        disabled={state !== "idle"}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        accessibilityState={{ disabled: state !== "idle" }}
      >
        {state === "loading" ? (
          <ActivityIndicator size="small" color={buttonFg} />
        ) : (
          <Text style={[styles.buttonText, { color: buttonFg }]}>{label}</Text>
        )}
      </PressableScale>
    </View>
  );
});

export default ActionCard;

const styles = StyleSheet.create({
  container: {
    padding: 12,
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  content: { flex: 1, marginRight: 12 },
  title: { fontFamily: FontFamily.semiBold, fontSize: 14, fontWeight: "600" },
  subtitle: { fontFamily: FontFamily.regular, fontSize: 12, marginTop: 2 },
  button: { ...coachCardButton.box, minWidth: 64 },
  buttonText: coachCardButton.text,
});
