// client/components/home/GenerateRecipeDrawer.tsx
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { INLINE_MIC_SIZE, InlineMicButton } from "@/components/InlineMicButton";
import { InlineError } from "@/components/InlineError";
import { useVoiceField } from "@/hooks/useVoiceField";
import { FocusTextInput } from "@/components/FocusTextInput";
import { FocusField } from "@/components/FocusField";
import { useFieldFocus } from "@/components/useFieldFocus";
import { LABELLED_INPUT_TEXT } from "@/components/field-focus-utils";
import {
  resolvePlaceholder,
  shouldFloatLabel,
} from "@/components/text-input-utils";
import { Feather } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { GENERATE_IDEA_CHIPS } from "@/components/home/trending-fallback";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
} from "@/constants/theme";
import type { HomeScreenNavigationProp } from "@/types/navigation";

const PROMPT_LABEL = "Recipe idea";
const GO_BUTTON_SIZE = 44;

interface GenerateRecipeDrawerProps {
  /** The drawer stays mounted when collapsed; closing it ends a dictation. */
  isOpen: boolean;
  onUsed: () => void;
}

export function GenerateRecipeDrawer({
  isOpen,
  onUsed,
}: GenerateRecipeDrawerProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const navigation = useNavigation<HomeScreenNavigationProp>();
  const [text, setText] = useState("");
  const promptFocus = useFieldFocus();

  // Voice input REPLACES the field with the dictated words.
  const {
    isListening,
    volume,
    error: speechError,
    toggle: toggleVoice,
    release: releaseVoice,
  } = useVoiceField({ onTranscript: setText, enabled: isOpen });
  const handleVoicePress = () => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
    toggleVoice();
  };

  const generate = (prompt: string) => {
    const p = prompt.trim();
    if (!p) return;
    haptics.selection();
    releaseVoice();
    onUsed();
    navigation.navigate("RecipeChat", { initialMessage: p });
  };

  return (
    <View style={styles.container}>
      <FocusField
        focus={promptFocus}
        label={PROMPT_LABEL}
        // Stops before the mic and the go button.
        labelRight={
          Spacing.sm + INLINE_MIC_SIZE + GO_BUTTON_SIZE + Spacing.xs * 2
        }
        hasValue={text.length > 0}
        style={[
          styles.inputRow,
          {
            backgroundColor: theme.backgroundSecondary,
            borderColor: theme.border,
          },
        ]}
      >
        <FocusTextInput
          focusRing={false}
          onFocus={promptFocus.onFocus}
          onBlur={promptFocus.onBlur}
          style={[styles.input, { color: theme.text }]}
          // The label rests where the placeholder would; it shows once floated.
          placeholder={resolvePlaceholder(
            PROMPT_LABEL,
            "e.g. a quick weeknight curry",
            shouldFloatLabel(promptFocus.focused, text),
          )}
          placeholderTextColor={theme.textSecondary}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => generate(text)}
          returnKeyType="go"
          accessibilityLabel={PROMPT_LABEL}
        />
        <InlineMicButton
          isListening={isListening}
          volume={volume}
          onPress={handleVoicePress}
        />
        <Pressable
          onPress={() => generate(text)}
          accessibilityRole="button"
          accessibilityLabel="Generate recipe"
          style={({ pressed }) => [
            styles.goButton,
            { opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Feather
            name="arrow-right"
            size={20}
            color={theme.link}
            accessible={false}
          />
        </Pressable>
      </FocusField>
      <InlineError message={speechError} />

      <View style={styles.chipsWrap}>
        {GENERATE_IDEA_CHIPS.map((idea) => (
          <Pressable
            key={idea}
            onPress={() => generate(idea)}
            accessibilityRole="button"
            accessibilityLabel={`Generate: ${idea}`}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: withOpacity(
                  theme.link,
                  LINK_TEXT_TINT_OPACITY,
                ),
                borderColor: theme.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <ThemedText
              style={[styles.chipText, { color: theme.link }]}
              numberOfLines={1}
            >
              {idea}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.sm },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: BorderRadius.xs,
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
    gap: Spacing.xs,
  },
  // Labelled field: the value sits under the floated label's row.
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.regular,
    ...LABELLED_INPUT_TEXT,
  },
  goButton: {
    width: GO_BUTTON_SIZE,
    height: GO_BUTTON_SIZE,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
  chip: {
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    minHeight: 44,
    justifyContent: "center",
  },
  chipText: { fontSize: 13, fontFamily: FontFamily.medium },
});
