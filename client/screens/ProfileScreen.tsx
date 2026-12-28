import React, { useRef, useState } from "react";
import { StyleSheet, View, Pressable, AccessibilityInfo } from "react-native";
import { Image } from "expo-image";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  FadeInDown,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import { EmptyState } from "@/components/EmptyState";
import { UpgradeModal } from "@/components/UpgradeModal";
import {
  ProfileCard,
  PROFILE_CARD_BODY_HEIGHT,
} from "@/components/profile/ProfileCard";
import { MiniWidgetRow } from "@/components/profile/MiniWidgetRow";
import { LibraryGrid } from "@/components/profile/LibraryGrid";
import { ProfileWeekCard } from "@/components/weekly-report/YourWeekCard";
import { InlineSettings } from "@/components/profile/InlineSettings";
import { useProfileData } from "@/hooks/useProfileData";
import { useThemePreference } from "@/context/ThemeContext";
import { useFamilySwitch } from "@/hooks/useFamilySwitch";
import { useScrollLinkedHeader } from "@/hooks/useScrollLinkedHeader";
import { useColumnBleed } from "@/hooks/useContentWidth";
import { resolveImageUrl } from "@/lib/query-client";
import { Colors, Spacing, FontFamily, withOpacity } from "@/constants/theme";

type Theme = (typeof Colors)["light"] | (typeof Colors)["dark"];

const PROFILE_HEADER_COLLAPSED = 52;
const PROFILE_COLLAPSE_THRESHOLD = 80;

const STAGGER_DELAY = 80;

export default function ProfileScreen() {
  const {
    theme,
    reducedMotion,
    user,
    themePreference,
    showUpgradeModal,
    isUploadingAvatar,
    widgetData,
    libraryCounts,
    verificationData,
    isInitialLoading,
    isError,
    isRateLimited,
    refetch,
    handleThemeToggle,
    handleAvatarPress,
    handleGearPress,
    handleLockedPress,
    handleCaloriePress,
    handleDietaryProfile,
    handleCloseUpgradeModal,
  } = useProfileData();
  const { accent, setAccent } = useThemePreference();

  // The free-plan press reuses the locked-tile prompt (Warning haptic, upgrade modal).
  const family = useFamilySwitch({ onLocked: handleLockedPress });

  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  // The card draws under the status bar, so its full height includes the
  // inset; a fixed height clipped the avatar on notched phones.
  const headerExpandedHeight = insets.top + PROFILE_CARD_BODY_HEIGHT;
  const bleed = useColumnBleed();
  // State, not a ref: it is read during render (getEntering). Flipping it after
  // mount re-renders once, which is inert — Reanimated reads `entering` only
  // when a view is constructed, so already-mounted views keep their animation.
  const [hasAnimated, setHasAnimated] = useState(false);

  const { scrollHandler, scrollY, headerAnimatedStyle, isBarVisible } =
    useScrollLinkedHeader({
      expandedHeight: headerExpandedHeight,
      collapsedHeight: PROFILE_HEADER_COLLAPSED,
      collapseThreshold: PROFILE_COLLAPSE_THRESHOLD,
      reducedMotion,
    });

  // The collapsed bar slides in from above instead of cross-fading: a fade left
  // it translucent mid-scroll so the widget cards showed through it (QA #63).
  // It stays fully opaque, so content passes cleanly underneath.
  // A point more than its height: rounded to pixels, its line could stay.
  const barHeight =
    insets.top + PROFILE_HEADER_COLLAPSED + StyleSheet.hairlineWidth + 1;
  const collapsedBarSlideStyle = useAnimatedStyle(() => {
    if (reducedMotion) return { transform: [{ translateY: -barHeight }] };
    return {
      transform: [
        {
          translateY: interpolate(
            scrollY.value,
            [PROFILE_COLLAPSE_THRESHOLD * 0.5, PROFILE_COLLAPSE_THRESHOLD],
            [-barHeight, 0],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  // Gate entrance animations — play only on first mount
  const getEntering = (index: number) => {
    if (hasAnimated || reducedMotion) return undefined;
    return FadeInDown.delay(index * STAGGER_DELAY).duration(400);
  };

  // Mark animated after first render
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- must flip after the first commit: the mount render's views take their entering animation at construction; set during render, they would never animate
    setHasAnimated(true);
  }, []);

  // Announce the error transition for screen readers (cross-platform — the
  // EmptyState container has no live region, so announceForAccessibility carries
  // both VoiceOver and TalkBack with no double-announce). Skip the mount render
  // so a screen that opens already-errored does not announce on top of focus.
  const didMountRef = useRef(false);
  React.useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (isError) {
      AccessibilityInfo.announceForAccessibility(
        "Couldn't load your profile. Try again.",
      );
    }
  }, [isError]);

  if (!user) return null;

  if (isInitialLoading) {
    return <ProfileSkeleton theme={theme} />;
  }

  // Error gate: the primary widget/library queries failed and there is nothing
  // to show. Surface a retry affordance instead of an empty profile.
  if (isError) {
    return (
      <View
        style={[
          styles.root,
          styles.errorRoot,
          { backgroundColor: theme.backgroundRoot, paddingTop: insets.top },
        ]}
      >
        <EmptyState
          variant="temporary"
          icon="alert-circle"
          title="Couldn't load your profile"
          description={
            isRateLimited
              ? "You're refreshing a lot. Wait a moment, then try again."
              : "Something went wrong fetching your profile data. Check your connection and try again."
          }
          actionLabel="Try Again"
          onAction={refetch}
        />
      </View>
    );
  }

  const displayName = user.displayName || user.username;

  return (
    <View style={[styles.root, { backgroundColor: theme.backgroundRoot }]}>
      {/* Compact collapsed header bar */}
      <Animated.View
        style={[
          styles.collapsedBar,
          collapsedBarSlideStyle,
          {
            paddingTop: insets.top,
            // The page colour: content slides under one continuous surface
            // instead of a darker band with a seam.
            backgroundColor: theme.backgroundRoot,
            borderBottomColor: theme.border,
            // Tablet: the bar's tint runs edge to edge, its content stays in the column.
            left: -bleed,
            right: -bleed,
          },
        ]}
        pointerEvents={isBarVisible ? "auto" : "none"}
        // pointerEvents="none" does NOT remove the bar from the a11y tree —
        // hide it explicitly or screen readers focus an invisible button.
        accessibilityElementsHidden={!isBarVisible}
        importantForAccessibility={
          isBarVisible ? "auto" : "no-hide-descendants"
        }
      >
        <View
          style={[
            styles.collapsedBarContent,
            { paddingHorizontal: Spacing.lg + bleed },
          ]}
        >
          {user.avatarUrl && resolveImageUrl(user.avatarUrl) ? (
            <Image
              source={{ uri: resolveImageUrl(user.avatarUrl)! }}
              style={styles.collapsedAvatar}
              contentFit="cover"
            />
          ) : (
            <View
              style={[
                styles.collapsedAvatarPlaceholder,
                { backgroundColor: theme.backgroundTertiary },
              ]}
            >
              <Feather name="user" size={12} color={theme.textSecondary} />
            </View>
          )}
          <ThemedText
            style={[styles.collapsedName, { color: theme.text }]}
            numberOfLines={1}
          >
            {displayName}
          </ThemedText>
          <Pressable
            onPress={handleGearPress}
            accessibilityLabel="Settings"
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.collapsedGear,
              { backgroundColor: withOpacity(theme.textSecondary, 0.08) },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Feather name="settings" size={16} color={theme.textSecondary} />
          </Pressable>
        </View>
      </Animated.View>

      <Animated.ScrollView
        // Tablet: the scroller spans the window so the profile card's tint can
        // reach the edges; the padding puts every other section back in the column.
        style={{ marginHorizontal: -bleed }}
        contentContainerStyle={{
          paddingBottom: tabBarHeight + Spacing.lg,
          paddingHorizontal: bleed,
        }}
        scrollEventThrottle={16}
        onScroll={scrollHandler}
      >
        {/* 1. Profile Card */}
        <Animated.View
          entering={getEntering(0)}
          style={[
            styles.expandableHeader,
            { marginHorizontal: -bleed },
            headerAnimatedStyle,
          ]}
          // Inverse of the collapsed bar: when the bar takes over, the faded
          // header is visually gone but still in the a11y tree — hide it.
          accessibilityElementsHidden={isBarVisible}
          importantForAccessibility={
            isBarVisible ? "no-hide-descendants" : "auto"
          }
        >
          <ProfileCard
            displayName={user.displayName || ""}
            username={user.username}
            avatarUrl={user.avatarUrl || null}
            compositeScore={verificationData?.compositeScore ?? 0}
            isUploadingAvatar={isUploadingAvatar}
            onAvatarPress={handleAvatarPress}
            onGearPress={handleGearPress}
          />
        </Animated.View>

        {/* 1b. Coach weekly report — newest week, while it's fresh */}
        <ProfileWeekCard style={styles.weekSection} />

        {/* 2. Mini Widget Row */}
        {widgetData && (
          <Animated.View entering={getEntering(1)} style={styles.widgetSection}>
            <MiniWidgetRow
              widgets={widgetData}
              onCaloriePress={handleCaloriePress}
            />
          </Animated.View>
        )}

        {/* 3. Library Grid */}
        {libraryCounts && (
          <Animated.View
            entering={getEntering(2)}
            style={styles.librarySection}
          >
            <LibraryGrid
              counts={libraryCounts}
              onLockedPress={handleLockedPress}
            />
          </Animated.View>
        )}

        {/* 4. Inline Settings */}
        <Animated.View entering={getEntering(3)} style={styles.settingsSection}>
          {/* "Preferences", not "Settings": the gear already carries that
              name, and two "Settings" stops confuse a screen reader. */}
          <ThemedText
            accessibilityRole="header"
            style={[styles.sectionHeader, { color: theme.text }]}
          >
            Preferences
          </ThemedText>
          <InlineSettings
            themePreference={themePreference}
            onThemeToggle={handleThemeToggle}
            onDietaryProfile={handleDietaryProfile}
            accent={accent}
            onAccentChange={setAccent}
            family={family}
          />
        </Animated.View>
      </Animated.ScrollView>

      <UpgradeModal
        visible={showUpgradeModal}
        onClose={handleCloseUpgradeModal}
      />
    </View>
  );
}

/** Skeleton loading state matching hub layout */
function ProfileSkeleton({ theme }: { theme: Theme }) {
  const insets = useSafeAreaInsets();
  return (
    <SkeletonProvider>
      <View style={[styles.root, { backgroundColor: theme.backgroundRoot }]}>
        {/* Profile card skeleton: same size as the loaded identity row */}
        <View
          style={[styles.skeletonCard, { paddingTop: insets.top + Spacing.md }]}
        >
          <View style={styles.skeletonRow}>
            <SkeletonBox width={64} height={64} borderRadius={32} />
            <View style={styles.skeletonInfo}>
              <SkeletonBox width={140} height={22} borderRadius={4} />
              <SkeletonBox width={80} height={14} borderRadius={4} />
            </View>
          </View>
        </View>
        {/* Today row skeleton */}
        <View style={styles.skeletonWidgetRow}>
          <SkeletonBox
            width="100%"
            height={80}
            borderRadius={15}
            style={{ flex: 1 }}
          />
        </View>
        {/* Grid skeleton */}
        <View style={styles.skeletonGrid}>
          <View style={styles.skeletonGridRow}>
            <SkeletonBox
              width="100%"
              height={80}
              borderRadius={15}
              style={{ flex: 1 }}
            />
            <SkeletonBox
              width="100%"
              height={80}
              borderRadius={15}
              style={{ flex: 1 }}
            />
          </View>
          <View style={styles.skeletonGridRow}>
            <SkeletonBox
              width="100%"
              height={80}
              borderRadius={15}
              style={{ flex: 1 }}
            />
            <SkeletonBox
              width="100%"
              height={80}
              borderRadius={15}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    </SkeletonProvider>
  );
}

const COLLAPSED_AVATAR_SIZE = 24;

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  errorRoot: {
    justifyContent: "center",
  },
  collapsedBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  collapsedBarContent: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.lg,
    // 4pt, so the 44pt gear still fits the 52pt bar (barHeight above is
    // PROFILE_HEADER_COLLAPSED; a taller bar would peek out when hidden).
    paddingVertical: Spacing.xs,
    minHeight: PROFILE_HEADER_COLLAPSED,
    gap: Spacing.sm,
  },
  collapsedAvatar: {
    width: COLLAPSED_AVATAR_SIZE,
    height: COLLAPSED_AVATAR_SIZE,
    borderRadius: COLLAPSED_AVATAR_SIZE / 2,
  },
  collapsedAvatarPlaceholder: {
    width: COLLAPSED_AVATAR_SIZE,
    height: COLLAPSED_AVATAR_SIZE,
    borderRadius: COLLAPSED_AVATAR_SIZE / 2,
    justifyContent: "center",
    alignItems: "center",
  },
  collapsedName: {
    flex: 1,
    fontSize: 15,
    fontFamily: FontFamily.medium,
  },
  collapsedGear: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  expandableHeader: {
    overflow: "hidden",
  },
  weekSection: {
    marginTop: Spacing.sm,
    marginHorizontal: Spacing.lg,
  },
  widgetSection: {
    marginTop: Spacing.md,
  },
  librarySection: {
    marginTop: Spacing["2xl"],
  },
  settingsSection: {
    marginTop: Spacing["2xl"],
  },
  // Matches LibraryGrid's "Your Library" heading.
  sectionHeader: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: FontFamily.semiBold,
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  // Skeleton styles
  skeletonCard: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  skeletonRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.lg,
  },
  skeletonInfo: {
    gap: Spacing.sm,
  },
  skeletonWidgetRow: {
    flexDirection: "row",
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
  },
  skeletonGrid: {
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing["2xl"],
  },
  skeletonGridRow: {
    flexDirection: "row",
    gap: Spacing.md,
  },
});
