import React from "react";
import { Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated from "react-native-reanimated";

import { BorderRadius, withOpacity } from "@/constants/theme";
import { useHaptics } from "@/hooks/useHaptics";
import { useSuccessPop } from "@/hooks/useSuccessAnimation";
import { useTheme } from "@/hooks/useTheme";

/** The heart under a generated recipe. The parent saves first when needed. */
export function RecipeHeart({
  title,
  isSaved,
  isSaving,
  isFavourited,
  onPress,
}: {
  title: string;
  isSaved: boolean;
  isSaving: boolean;
  isFavourited: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { trigger, animatedStyle } = useSuccessPop(1.4);
  return (
    <Pressable
      onPress={() => {
        // A saved recipe's heart flips at tap (optimistic toggle), so it pops —
        // the pop fires its own Success haptic. An unsaved one saves first and
        // the save is the Success moment, so it keeps the light tap.
        if (isSaved && !isFavourited) trigger();
        else haptics.impact(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      disabled={isSaving}
      style={[
        styles.button,
        { backgroundColor: withOpacity(theme.text, 0.06) },
      ]}
      accessibilityRole="button"
      accessibilityLabel={
        isFavourited
          ? `Remove ${title} from favourites`
          : `Add ${title} to favourites`
      }
      accessibilityState={{ selected: isFavourited, disabled: isSaving }}
    >
      <Animated.View style={animatedStyle}>
        <Ionicons
          name={isFavourited ? "heart" : "heart-outline"}
          size={20}
          color={isFavourited ? theme.error : theme.text}
          accessible={false}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.button,
    alignItems: "center",
    justifyContent: "center",
  },
});
