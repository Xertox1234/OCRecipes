import React from "react";
import { StyleSheet, View, Pressable } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { PressableScale } from "@/components/PressableScale";
import { useTheme } from "@/hooks/useTheme";
import { useColumnBleed } from "@/hooks/useContentWidth";
import {
  AbsoluteFill,
  Spacing,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { resolveImageUrl } from "@/lib/query-client";
import { getTierLabel } from "@/components/verification-badge-utils";

interface ProfileCardProps {
  displayName: string;
  username: string;
  avatarUrl: string | null;
  compositeScore: number;
  isUploadingAvatar: boolean;
  onAvatarPress: () => void;
  onGearPress: () => void;
}

export const ProfileCard = React.memo(function ProfileCard({
  displayName,
  username,
  avatarUrl,
  compositeScore,
  isUploadingAvatar,
  onAvatarPress,
  onGearPress,
}: ProfileCardProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  // Tablet: the card's tint spans the window (ProfileScreen widens its header);
  // the extra padding keeps the content in the centred column.
  const bleed = useColumnBleed();
  const tierLabel = getTierLabel(compositeScore);

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top + Spacing.md,
          paddingHorizontal: Spacing.lg + bleed,
        },
      ]}
    >
      {/* Gear button — floating top-right */}
      <Pressable
        onPress={onGearPress}
        accessibilityLabel="Settings"
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.gearButton,
          {
            // Centred on the avatar row.
            top: insets.top + Spacing.md + (AVATAR_SIZE - 44) / 2,
            right: Spacing.lg + bleed,
            backgroundColor: withOpacity(theme.textSecondary, 0.08),
          },
          pressed && { opacity: 0.7 },
        ]}
      >
        <Feather name="settings" size={20} color={theme.textSecondary} />
      </Pressable>

      <View style={styles.row}>
        {/* Avatar */}
        <PressableScale
          scaleTo={0.95}
          onPress={onAvatarPress}
          accessibilityLabel="Profile photo. Tap to change"
          accessibilityRole="button"
          accessibilityHint="Opens photo picker"
          style={[styles.avatar, { backgroundColor: theme.backgroundTertiary }]}
        >
          {avatarUrl && resolveImageUrl(avatarUrl) ? (
            <Image
              source={{ uri: resolveImageUrl(avatarUrl)! }}
              style={styles.avatarImage}
              contentFit="cover"
            />
          ) : (
            <Feather name="user" size={28} color={theme.textSecondary} />
          )}
          {isUploadingAvatar && (
            <View
              style={[
                styles.avatarOverlay,
                { backgroundColor: withOpacity(theme.text, 0.3) },
              ]}
            >
              <Feather name="loader" size={16} color={theme.buttonText} />
            </View>
          )}
        </PressableScale>

        {/* Name, badge and handle */}
        <View style={styles.info}>
          <ThemedText
            numberOfLines={1}
            style={styles.name}
            accessibilityLabel={
              compositeScore > 0
                ? `${displayName || username}, ${tierLabel}`
                : displayName || username
            }
          >
            {displayName || username}
          </ThemedText>
          {displayName || compositeScore > 0 ? (
            <ThemedText
              numberOfLines={1}
              style={[styles.handle, { color: theme.textSecondary }]}
            >
              {displayName ? `@${username}` : null}
              {displayName && compositeScore > 0 ? " · " : null}
              {compositeScore > 0 ? (
                <ThemedText style={[styles.handle, { color: theme.link }]}>
                  {tierLabel}
                </ThemedText>
              ) : null}
            </ThemedText>
          ) : null}
        </View>
      </View>
    </View>
  );
});

const AVATAR_SIZE = 64;

/** The card's height below the safe-area inset: top padding, avatar, bottom
 *  padding. ProfileScreen adds the inset to size its collapsing header. */
export const PROFILE_CARD_BODY_HEIGHT = Spacing.md + AVATAR_SIZE + Spacing.lg;

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  gearButton: {
    position: "absolute",
    right: Spacing.lg,
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.lg,
    marginRight: 48, // Clear gear button
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    justifyContent: "center",
    alignItems: "center",
    overflow: "hidden",
  },
  avatarImage: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
  },
  avatarOverlay: {
    ...AbsoluteFill,
    justifyContent: "center",
    alignItems: "center",
  },
  info: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: FontFamily.bold,
  },
  handle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: FontFamily.medium,
  },
});
