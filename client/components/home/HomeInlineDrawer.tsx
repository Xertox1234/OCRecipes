import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useCollapsibleHeight } from "@/hooks/useCollapsibleHeight";
import { Spacing, FontFamily, withOpacity } from "@/constants/theme";
import {
  expandTimingConfig,
  collapseTimingConfig,
} from "@/constants/animations";

interface HomeInlineDrawerProps {
  icon: string;
  label: string;
  /** Grey second line, matching ActionRow's subtitled rows. */
  subtitle?: string;
  isOpen: boolean;
  onToggle: () => void;
  maxHeight?: number;
  isLocked?: boolean;
  /** Optional tint for the expanded body — lets a caller (e.g. QuickLogDrawer)
   * preserve its own body background without duplicating the shell. */
  bodyBackgroundColor?: string;
  children: React.ReactNode;
}

export function HomeInlineDrawer({
  icon,
  label,
  subtitle,
  isOpen,
  onToggle,
  maxHeight,
  isLocked,
  bodyBackgroundColor,
  children,
}: HomeInlineDrawerProps) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const { animatedStyle, onContentLayout } = useCollapsibleHeight(
    isOpen,
    reducedMotion,
    maxHeight,
  );

  const chevronRotation = useSharedValue(0);
  useEffect(() => {
    if (reducedMotion) {
      chevronRotation.value = isOpen ? 90 : 0;
    } else {
      chevronRotation.value = withTiming(
        isOpen ? 90 : 0,
        isOpen ? expandTimingConfig : collapseTimingConfig,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shared value is a stable ref
  }, [isOpen, reducedMotion]);

  useEffect(
    () => () => cancelAnimation(chevronRotation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotation.value}deg` }],
  }));

  return (
    <Animated.View>
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [styles.header, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        // The lock icon is accessible={false}; say it in the label instead
        // (PhotoIntentScreen's locked-option wording). A locked row opens the
        // upgrade prompt, never the drawer, so it must not hint "expand".
        accessibilityLabel={isLocked ? `${label}, premium feature` : label}
        accessibilityState={isLocked ? undefined : { expanded: isOpen }}
        accessibilityHint={
          isLocked
            ? "Opens the upgrade screen"
            : `Double tap to ${isOpen ? "collapse" : "expand"} ${label}`
        }
      >
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: withOpacity(theme.link, 0.14) },
          ]}
        >
          <Feather
            name={icon as keyof typeof Feather.glyphMap}
            size={18}
            color={theme.link}
            accessible={false}
          />
        </View>
        <View style={styles.textContainer}>
          <ThemedText type="body" style={styles.label}>
            {label}
          </ThemedText>
          {subtitle ? (
            <ThemedText
              type="small"
              style={{ color: theme.textSecondary }}
              numberOfLines={1}
            >
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {isLocked ? (
          <Feather
            name="lock"
            size={14}
            color={theme.textSecondary}
            accessible={false}
          />
        ) : (
          <Animated.View style={chevronStyle}>
            <Feather
              name="chevron-right"
              size={16}
              color={theme.textSecondary}
              accessible={false}
            />
          </Animated.View>
        )}
      </Pressable>

      <Animated.View style={[animatedStyle, styles.clip]}>
        <View
          style={[
            styles.body,
            bodyBackgroundColor
              ? { backgroundColor: bodyBackgroundColor }
              : null,
          ]}
          onLayout={onContentLayout}
          importantForAccessibility={isOpen ? "yes" : "no-hide-descendants"}
          aria-hidden={!isOpen}
        >
          {children}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    minHeight: 48,
    gap: Spacing.md,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
  },
  textContainer: { flex: 1, gap: 2 },
  label: { fontFamily: FontFamily.medium },
  clip: { overflow: "hidden" },
  body: {
    position: "absolute",
    width: "100%",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    paddingTop: Spacing.sm,
    gap: Spacing.sm,
  },
});
