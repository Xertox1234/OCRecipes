import React, { ReactNode, useEffect } from "react";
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
import { FontFamily, Shadows, Spacing } from "@/constants/theme";
import { sendButtonEntrySpring } from "@/constants/animations";
import { useTheme } from "@/hooks/useTheme";
import { useKeyboardPush } from "@/lib/page-place";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useColumnBleed } from "@/hooks/useContentWidth";
import { InlineError } from "@/components/InlineError";
import { SendButton } from "@/components/SendButton";

interface CoachChatBaseProps {
  /** Slot rendered above the message list (header, close button, etc). */
  header?: ReactNode;
  /** The message list (FlatList or ScrollView). Must fill available space. */
  children: ReactNode;
  /** Current text-input value. This and the props below that draw the field
   *  are for a chat without its own `inputBar`. */
  inputText?: string;
  onChangeText?: (text: string) => void;
  /** Called when the user presses send or submits via keyboard. */
  onSend?: () => void;
  /** Whether a stream is active (disables the input). */
  isStreaming?: boolean;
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
  /** Node drawn inside the composer field, before the text (the Coach's
   *  "+", coach sheet slice 3). */
  leadingAdornment?: ReactNode;
  /** Draw the send button (or the input adornment in its place) inside the
   *  field, after the field adornment, instead of beside it. */
  sendInField?: boolean;
  /** Overrides when the send button shows. Defaults to while there is text. */
  showSend?: boolean;
  /** Told when the text field gains or loses focus. */
  onFieldFocusChange?: (focused: boolean) => void;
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
  /** Drawn in place of the input bar, in its spot and with its
   *  `inputBarStyle`; the props about the field are then not used. */
  inputBar?: ReactNode;
  /** When false the entire input bar is hidden. Defaults to true. */
  showInputBar?: boolean;
  /** Pass true when this component is rendered inside a modal to enable
   *  proper focus trapping for screen readers. */
  accessibilityViewIsModal?: boolean;
}

const noop = () => {};

/**
 * Shared structural shell used by both CoachHomeScreen (the full-screen
 * chat) and CoachOverlayContent (modal ScrollView view).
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
  inputText = "",
  onChangeText,
  onSend = noop,
  isStreaming = false,
  canSend: canSendProp,
  placeholder = "Ask your coach...",
  inputAccessibilityLabel = "Message your nutrition coach",
  inputAdornment,
  persistentAdornment,
  fieldAdornment,
  leadingAdornment,
  sendInField = false,
  showSend,
  onFieldFocusChange,
  multilineInput = false,
  submitOnReturn = !multilineInput,
  keyboardVerticalOffset = 0,
  inputBarAlign = "center",
  inputBarStyle,
  streamingError,
  inlineBanner,
  containerStyle,
  inputBar,
  showInputBar = true,
  accessibilityViewIsModal,
}: CoachChatBaseProps) {
  const { theme } = useTheme();
  const keyboardPush = useKeyboardPush();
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

  const showSendButton = showSend ?? inputText.trim().length > 0;
  // The capsule, not the bare input, draws the focus ring and fill.
  const fieldFocus = useFieldFocus();
  const inputFocused = fieldFocus.focused;
  useEffect(() => {
    onFieldFocusChange?.(inputFocused);
  }, [inputFocused, onFieldFocusChange]);

  const sendSlot = showSendButton ? (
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
  );

  return (
    <KeyboardAvoidingView
      style={[styles.container, containerStyle]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={keyboardVerticalOffset + keyboardPush}
      accessibilityViewIsModal={accessibilityViewIsModal}
    >
      {header}

      {/* Message list — fills remaining space. No edge fades (owner
          2026-12-15): a fade always left a half-hidden line or an orphaned
          action row at some scroll position. */}
      <View style={styles.listContainer}>{children}</View>

      {/* Above the input bar, not below it: on the Coach tab the bar is padded
          by the tab bar's height, so anything after it is drawn under the tab
          bar (the daily-limit notice was invisible there, 2026-11-30). */}
      {streamingError ? (
        <InlineError message={streamingError} style={styles.inlineError} />
      ) : null}
      {inlineBanner ?? null}

      {/* Input bar */}
      {inputBar ? <View style={inputBarStyle}>{inputBar}</View> : null}
      {showInputBar && !inputBar && (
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
            // Lighter than the shared ring, and its own edge at rest: the
            // capsule is the screen's biggest field, and the full look read
            // heavy (Batch 2).
            ringWidth={1}
            outline="focus"
            style={[
              styles.field,
              {
                // Lifted off the page (owner 2026-12-15): the card surface
                // with a hairline edge and a soft shadow, not a recessed
                // beige well that read as a form field (cook r20).
                backgroundColor: theme.surface,
                borderColor: theme.border,
                alignItems: inputBarAlign,
              },
              // The Coach's buttons are round: a small inset keeps them off
              // the capsule's edge.
              sendInField && styles.fieldInset,
            ]}
          >
            {leadingAdornment ?? null}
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
            {sendInField ? sendSlot : null}
          </FocusField>
          {persistentAdornment ?? null}
          {sendInField ? null : sendSlot}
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

/** The round buttons in the capsule (44pt) and their inset, as one corner. */
const CAPSULE_RADIUS = 44 / 2 + Spacing.xs;

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContainer: { flex: 1 },
  inputBar: {
    flexDirection: "row",
    gap: Spacing.xs,
  },
  field: {
    flex: 1,
    flexDirection: "row",
    // A one-line pill's radius, not a full one: a full radius grew with the
    // box as a message wrapped, and its curve cut across the round "+" and
    // Send in the bottom corners (owner's Samsung, 2026-12-15). This one
    // follows the 44pt buttons 4pt in, and a one-line box stays a pill.
    borderRadius: CAPSULE_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    paddingRight: Spacing.xs,
    ...Shadows.small,
  },
  fieldInset: { padding: Spacing.xs },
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
