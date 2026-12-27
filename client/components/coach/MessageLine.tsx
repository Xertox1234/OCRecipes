/**
 * The bottom of the Coach chat: words straight on the page, the scan icon
 * and one round button. The button is the mic until something is typed, and
 * then Send; the two roll past each other.
 * Spec: docs/superpowers/specs/2026-12-24-line-redesign-design.md, section 5.
 */
import React, { useEffect, useState, type ReactNode, type Ref } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewInstance,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";

import type { LineButton } from "@/components/coach/message-line-utils";
import {
  CHAT_MESSAGE_MAX_LENGTH,
  FieldCounter,
  counterTone,
} from "@/components/FieldCounter";
import { FocusTextInput } from "@/components/FocusTextInput";
import { kitAnimate, useKitMotion } from "@/components/kit/motion";
import { AbsoluteFill, FontFamily, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";

const ROUND = 60;
/** The message's own, so the words lift off as they are. */
const LINE_HEIGHT = 24;
const MAX_LINES = 5;
/** Beside two buttons, longer words would break in the middle past this. */
export const LINE_MAX_SCALE = 2;

export function MessageLine({
  value,
  onChangeText,
  onSend,
  busy,
  button,
  leaving = false,
  placeholder,
  onFocusChange,
  scan,
  mic,
  bloom,
  wordsRef,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  /** A turn is under way: nothing goes, but the next words can be typed. */
  busy: boolean;
  /** From `lineButton`. */
  button: LineButton;
  /** The words just sent are still over the line (`SendLift`). */
  leaving?: boolean;
  placeholder: string;
  onFocusChange: (focused: boolean) => void;
  scan: ReactNode;
  /** The mic, filling the round button; null when this phone has none. */
  mic: ReactNode;
  /** Behind the round button, and wider than it (`TalkBloom`). */
  bloom?: ReactNode;
  /** Where the typed words are, for the lift into the chat. */
  wordsRef?: Ref<ViewInstance>;
}) {
  const { theme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const { reducedMotion } = useKitMotion();
  const [typing, setTyping] = useState(false);
  const sends = button === "send";
  const canSend = sends && !busy && value.trim().length > 0;
  const send = () => {
    if (canSend) onSend();
  };
  const onFocused = (focused: boolean) => {
    setTyping(focused);
    onFocusChange(focused);
  };

  // iOS measures a field just emptied by the words it had, and again only when
  // something about it changes: held to one line first, then let go.
  const empty = value === "";
  const [wasEmpty, setWasEmpty] = useState(empty);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setWasEmpty(empty));
    return () => cancelAnimationFrame(frame);
  }, [empty]);
  const lines = empty && !wasEmpty ? 1 : MAX_LINES;

  const roll = useSharedValue(sends ? 1 : 0);
  useEffect(() => {
    roll.set(kitAnimate(sends ? 1 : 0, "snappy", reducedMotion));
  }, [sends, reducedMotion, roll]);
  const micStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -ROUND * roll.get() }],
  }));
  const sendStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: ROUND * (1 - roll.get()) }],
  }));

  return (
    <View style={styles.line}>
      <View style={styles.words}>
        <View ref={wordsRef} collapsable={false}>
          <FocusTextInput
            focusRing={false}
            style={[
              styles.input,
              {
                color: theme.text,
                maxHeight:
                  LINE_HEIGHT * lines * Math.min(fontScale, LINE_MAX_SCALE) +
                  2 * Spacing.md,
              },
            ]}
            value={value}
            onChangeText={onChangeText}
            onSubmitEditing={send}
            onFocus={() => onFocused(true)}
            onBlur={() => onFocused(false)}
            placeholder={placeholder}
            // Not seen under the words that are leaving.
            placeholderTextColor={leaving ? "transparent" : theme.textSecondary}
            selectionColor={theme.control}
            cursorColor={theme.control}
            maxFontSizeMultiplier={LINE_MAX_SCALE}
            multiline
            submitBehavior="submit"
            returnKeyType="send"
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            accessibilityLabel="Message your Coach"
          />
        </View>
      </View>
      {scan}
      <View>
        {bloom}
        <View style={[styles.round, { backgroundColor: theme.accentSolid }]}>
          <Layer shown={!sends} style={micStyle}>
            {mic}
          </Layer>
          <Layer shown={sends} style={sendStyle}>
            <Pressable
              onPress={send}
              disabled={!canSend}
              style={({ pressed }) => [
                styles.send,
                pressed && styles.pressed,
                !canSend && styles.dimmed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !canSend }}
            >
              <Feather
                name="arrow-up"
                size={26}
                color={theme.onAccent}
                accessible={false}
              />
            </Pressable>
          </Layer>
        </View>
      </View>
      <FieldCounter
        overlay
        length={value.length}
        max={CHAT_MESSAGE_MAX_LENGTH}
        visible={
          typing &&
          counterTone(value.length, CHAT_MESSAGE_MAX_LENGTH) !== "normal"
        }
      />
    </View>
  );
}

/** One of the two faces of the round button; the other can't be touched. */
function Layer({
  shown,
  style,
  children,
}: {
  shown: boolean;
  style: React.ComponentProps<typeof Animated.View>["style"];
  children: ReactNode;
}) {
  return (
    <Animated.View
      style={[AbsoluteFill, style]}
      pointerEvents={shown ? "auto" : "none"}
      aria-hidden={!shown}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "flex-end", gap: Spacing.xs },
  words: { flex: 1, minHeight: ROUND, justifyContent: "center" },
  input: {
    paddingVertical: Spacing.md,
    paddingHorizontal: 0,
    fontFamily: FontFamily.medium,
    fontWeight: "500",
    fontSize: 16,
    lineHeight: LINE_HEIGHT,
  },
  round: {
    width: ROUND,
    height: ROUND,
    borderRadius: ROUND / 2,
    overflow: "hidden",
  },
  send: { flex: 1, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7 },
  dimmed: { opacity: 0.4 },
});
