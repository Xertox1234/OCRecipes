import React from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useSuccessPop } from "@/hooks/useSuccessAnimation";
import { useToast } from "@/context/ToastContext";
import {
  useRecipeCommunityStats,
  useSetRecipeTried,
} from "@/hooks/useRecipeCommunity";
import {
  triedBarCaption,
  triedButtonA11yLabel,
  triedButtonLabel,
} from "@/components/recipe-community-stats-utils";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";

interface Props {
  recipeId: number;
}

/**
 * "I tried it" toggle for a public community recipe, shown as a card after
 * the last step (the pinned bar now holds Start Cooking). Shares the stats
 * cache entry with RecipeCommunityStats and renders only while that request
 * succeeds (a 404 refetch — recipe made private — hides it).
 */
export function RecipeTriedBar({ recipeId }: Props) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const toast = useToast();
  const stats = useRecipeCommunityStats(recipeId, true);
  const { mutate: setTried } = useSetRecipeTried(recipeId);
  const { trigger: triggerPop, animatedStyle: popStyle } = useSuccessPop(1.2);

  if (!stats.isSuccess) return null;
  const { triedCount, triedByMe } = stats.data;

  const onPress = () => {
    const next = !triedByMe;
    // The pop fires its own Success haptic — one buzz per mark.
    if (next) triggerPop();
    else haptics.impact();
    // No live region covers this change, so announce on both platforms.
    AccessibilityInfo.announceForAccessibility(
      next ? "Marked as tried" : "Removed from tried",
    );
    setTried(next, {
      onError: () => toast.error("Couldn't save — try again"),
    });
  };

  const fg = triedByMe ? theme.buttonText : theme.link;

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundSecondary }]}>
      <View>
        <ThemedText
          accessibilityRole="header"
          style={[styles.title, { color: theme.text }]}
        >
          Cooked it?
        </ThemedText>
        <ThemedText
          type="small"
          style={{ color: theme.textSecondary }}
          accessible={false}
        >
          {triedBarCaption(triedCount)}
        </ThemedText>
      </View>
      <Animated.View style={popStyle}>
        <PressableScale
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={triedButtonA11yLabel(triedCount)}
          accessibilityState={{ selected: triedByMe }}
          style={[
            styles.button,
            triedByMe
              ? {
                  backgroundColor: theme.accentSolid,
                  borderColor: theme.accentSolid,
                }
              : {
                  backgroundColor: theme.backgroundRoot,
                  borderColor: theme.link,
                },
          ]}
        >
          <Feather name="check" size={16} color={fg} accessible={false} />
          <ThemedText style={[styles.buttonText, { color: fg }]}>
            {triedButtonLabel(triedByMe)}
          </ThemedText>
        </PressableScale>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.xl,
    padding: Spacing.lg,
    borderRadius: BorderRadius.card,
    gap: Spacing.md,
  },
  title: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    minHeight: 48,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  buttonText: {
    fontFamily: FontFamily.semiBold,
  },
});
