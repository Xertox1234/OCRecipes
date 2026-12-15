import React, { ReactNode } from "react";
import {
  StyleSheet,
  View,
  KeyboardAvoidingView,
  Platform,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { FocusTextInput } from "@/components/FocusTextInput";
import { FocusField } from "@/components/FocusField";
import { useFieldFocus } from "@/components/useFieldFocus";
import {
  FieldCounter,
  CHAT_MESSAGE_MAX_LENGTH,
  counterTone,
} from "@/components/FieldCounter";
import Animated, { ZoomIn } from "react-native-reanimated";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { LinearGradient } from "expo-linear-gradient";
import { sendButtonEntrySpring } from "@/constants/animations";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useColumnBleed } from "@/hooks/useContentWidth";
import { InlineError } from "@/components/InlineError";
import { SendButton } from "@/components/SendButton";

interface CoachChatBaseProps {
  /** Slot rendered above the message list (header, close button, etc). */
  header?: ReactNode;
  /** The message list (FlatList or ScrollView). Must fill available space. */
  children: ReactNode;
  /** Current text-input value. */
  inputText: string;
  onChangeText: (text: string) => void;
  /** Called when the user presses send or submits via keyboard. */
  onSend: () => void;
  /** Whether a stream is active (disables the input). */
  isStreaming: boolean;
  /** When false the send button is visually dimmed and disabled. Defaults to inputText.trim().length > 0. */
  canSend?: boolean;
  /** Placeholder text for the text input. */
  placeholder?: string;
  /** Accessibility label for the text input. */
  inputAccessibilityLabel?: string;
  /** Node rendered inside the input bar to the right of the TextInput when
   *  the send button is hidden (e.g. a mic button). */
  inputAdornment?: ReactNode;
  /** Node drawn inside the composer field, after the text, whether or not
   *  the send button shows (e.g. the camera and voice buttons). */
  fieldAdornment?: ReactNode;
  /** Node rendered beside the TextInput whether or not the send button
   *  shows (e.g. a dictation mic that fills the box and must stay reachable
   *  to stop once the words land). */
  persistentAdornment?: ReactNode;
  /** Whether the TextInput should support multiple lines. Defaults to false. */
  multilineInput?: boolean;
  /** Return sends even when the input is multiline. Defaults to sending only
   *  when single-line (a multiline Return inserts a newline). */
  submitOnReturn?: boolean;
  /** keyboardVerticalOffset for KeyboardAvoidingView. Defaults to 0. */
  keyboardVerticalOffset?: number;
  /** Vertical alignment of items inside the input bar. Use "flex-end" when
   *  multilineInput is true so the send button stays bottom-aligned. */
  inputBarAlign?: "center" | "flex-end";
  /** Extra style for the input bar (e.g. paddingBottom for safe-area). */
  inputBarStyle?: StyleProp<ViewStyle>;
  /** Inline error message shown below the input bar. */
  streamingError?: string | null;
  /** Inline banner shown below the input bar in place of (or alongside) the error. */
  inlineBanner?: ReactNode;
  /** Additional style for the outer KAV container. */
  containerStyle?: StyleProp<ViewStyle>;
  /** When false the entire input bar is hidden. Defaults to true. */
  showInputBar?: boolean;
  /** Height of the fade at the list's top edge. Defaults to 20pt; the caller's
   *  list top padding must match it, so the first message at rest is unfaded. */
  topFadeHeight?: number;
  /** Height of the fade above the composer. Defaults to 16pt; as with the top
   *  fade, the caller's list bottom padding should match it. */
  bottomFadeHeight?: number;
  /** Pass true when this component is rendered inside a modal to enable
   *  proper focus trapping for screen readers. */
  accessibilityViewIsModal?: boolean;
}

/**
 * Shared structural shell used by both CoachChat (full-screen FlatList view)
 * and CoachOverlayContent (modal ScrollView view).
 *
 * Provides:
 *  - KeyboardAvoidingView wrapper
 *  - Optional header slot
 *  - Message list area (children)
 *  - Input bar (TextInput + send button, optional adornment)
 *  - InlineError banner below the input bar
 */
export function CoachChatBase({
  header,
  children,
  inputText,
  onChangeText,
  onSend,
  isStreaming,
  canSend: canSendProp,
  placeholder = "Ask your coach...",
  inputAccessibilityLabel = "Message your nutrition coach",
  inputAdornment,
  persistentAdornment,
  fieldAdornment,
  multilineInput = false,
  submitOnReturn = !multilineInput,
  keyboardVerticalOffset = 0,
  inputBarAlign = "center",
  inputBarStyle,
  streamingError,
  inlineBanner,
  containerStyle,
  showInputBar = true,
  accessibilityViewIsModal,
  topFadeHeight = Spacing.xl,
  bottomFadeHeight = Spacing.lg,
}: CoachChatBaseProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const bleed = useColumnBleed();
  // Tablet: the bar's tint and top line run to the window edges while the input
  // row stays in the column (negative margin out, the same amount back as padding).
  const flatBar = StyleSheet.flatten([
    { padding: Spacing.sm },
    inputBarStyle,
  ]) as ViewStyle;
  const barBleedStyle: ViewStyle | null =
    bleed > 0
      ? {
          marginHorizontal: -bleed,
          paddingHorizontal:
            Number(flatBar.paddingHorizontal ?? flatBar.padding ?? Spacing.sm) +
            bleed,
        }
      : null;

  const canSend =
    canSendProp !== undefined
      ? canSendProp
      : inputText.trim().length > 0 && !isStreaming;

  const showSendButton = inputText.trim().length > 0;
  // The capsule, not the bare input, draws the focus ring and fill.
  const fieldFocus = useFieldFocus();
  const inputFocused = fieldFocus.focused;

  return (
    <KeyboardAvoidingView
      style={[styles.container, containerStyle]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={keyboardVerticalOffset}
      accessibilityViewIsModal={accessibilityViewIsModal}
    >
      {header}

      {/* Message list — fills remaining space. Its last lines fade into the
          composer instead of being cut flat at the bar's edge. */}
      <View style={styles.listContainer}>
        {children}
        {/* The top edge fades too: a line scrolled half out of view under the
            header dissolves instead of showing sliced glyph tops. Each fade
            ends in a solid band at its edge: a plain gradient is see-through
            until its very end, which left a half-cut line showing (Batch 2,
            owner 2026-12-14). The gradient part must stay longer than a line,
            or the band cuts a line before it has faded. */}
        <LinearGradient
          pointerEvents="none"
          colors={[
            theme.backgroundDefault,
            theme.backgroundDefault,
            withOpacity(theme.backgroundDefault, 0),
          ]}
          locations={TOP_FADE_LOCATIONS}
          testID="list-top-fade"
          style={[styles.listTopFade, { height: topFadeHeight }]}
        />
        {showInputBar ? (
          <LinearGradient
            pointerEvents="none"
            colors={[
              withOpacity(theme.backgroundDefault, 0),
              theme.backgroundDefault,
              theme.backgroundDefault,
            ]}
            locations={BOTTOM_FADE_LOCATIONS}
            testID="list-bottom-fade"
            style={[styles.listFade, { height: bottomFadeHeight }]}
          />
        ) : null}
      </View>

      {/* Above the input bar, not below it: on the Coach tab the bar is padded
          by the tab bar's height, so anything after it is drawn under the tab
          bar (the daily-limit notice was invisible there, 2026-11-30). */}
      {streamingError ? (
        <InlineError message={streamingError} style={styles.inlineError} />
      ) : null}
      {inlineBanner ?? null}

      {/* Input bar */}
      {showInputBar && (
        <View
          style={[
            styles.inputBar,
            {
              // The page itself: the pill floats on it, no slab of its own.
              backgroundColor: theme.backgroundDefault,
              alignItems: inputBarAlign,
              padding: Spacing.sm,
            },
            inputBarStyle,
            barBleedStyle,
          ]}
        >
          {/* One capsule (owner 2026-12-14): the text and the field
              adornment (camera, voice) share one field and one focus ring. */}
          <FocusField
            testID="coach-composer-field"
            focus={fieldFocus}
            // Lighter than the shared 1.5pt: the capsule is the screen's
            // biggest field, and the full ring read heavy (Batch 2).
            ringWidth={1}
            style={[
              styles.field,
              {
                backgroundColor: theme.backgroundSecondary,
                alignItems: inputBarAlign,
              },
            ]}
          >
            <FocusTextInput
              focusRing={false}
              style={[styles.input, { color: theme.text }]}
              placeholder={placeholder}
              placeholderTextColor={theme.textSecondary}
              value={inputText}
              onChangeText={onChangeText}
              onSubmitEditing={onSend}
              returnKeyType="send"
              multiline={multilineInput}
              blurOnSubmit={submitOnReturn}
              editable={!isStreaming}
              accessibilityLabel={inputAccessibilityLabel}
              maxLength={CHAT_MESSAGE_MAX_LENGTH}
              onFocus={fieldFocus.onFocus}
              onBlur={fieldFocus.onBlur}
            />
            {fieldAdornment ?? null}
          </FocusField>
          {persistentAdornment ?? null}
          {showSendButton ? (
            // Pops in as it replaces the input adornment (mic) on first keystroke.
            <Animated.View
              testID="coach-send-slot"
              entering={
                reducedMotion
                  ? undefined
                  : ZoomIn.springify()
                      .damping(sendButtonEntrySpring.damping)
                      .mass(sendButtonEntrySpring.mass)
                      .stiffness(sendButtonEntrySpring.stiffness)
              }
            >
              <SendButton onPress={onSend} canSend={canSend} iconSize={16} />
            </Animated.View>
          ) : (
            (inputAdornment ?? null)
          )}
          <FieldCounter
            overlay
            length={inputText.length}
            max={CHAT_MESSAGE_MAX_LENGTH}
            visible={
              inputFocused &&
              counterTone(inputText.length, CHAT_MESSAGE_MAX_LENGTH) !==
                "normal"
            }
          />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

/** Each fade is solid at its edge, so no line reads sliced there, then thins to
 *  clear over more than one 23pt Coach line. Top: solid for 20% (11pt of the
 *  Coach tab's 56pt fade, 45pt of gradient). Bottom: solid for the 30% next to
 *  the composer (28pt of gradient in 40pt). */
const TOP_FADE_LOCATIONS = [0, 0.2, 1] as const;
const BOTTOM_FADE_LOCATIONS = [0, 0.7, 1] as const;

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContainer: { flex: 1 },
  // Height comes from `bottomFadeHeight`.
  listFade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  // Height comes from `topFadeHeight`, matched by the caller's list padding.
  listTopFade: { position: "absolute", left: 0, right: 0, top: 0 },
  inputBar: {
    flexDirection: "row",
    gap: Spacing.xs,
  },
  field: {
    flex: 1,
    flexDirection: "row",
    borderRadius: BorderRadius.full,
    paddingRight: Spacing.xs,
  },
  input: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    // A single line centres on the capsule's 44pt icon buttons.
    paddingVertical: Spacing.md,
    fontSize: 14,
    fontFamily: FontFamily.regular,
  },
  inlineError: {
    marginHorizontal: Spacing.sm,
    marginBottom: Spacing.sm,
    padding: Spacing.sm,
  },
});
