/**
 * Coach v2 side menu (Phase 2, PR 2). Slides in from the left over the chat
 * with the app's areas. Closes from the backdrop, a drag or fling to the
 * left, Android back, or the screen reader's escape gesture.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import type { RefObject } from "react";
import { Feather } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Logo } from "@/components/Logo";
import { NewDot } from "@/components/NewDot";
import { ThemedText } from "@/components/ThemedText";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { kitAnimate, useKitMotion } from "@/components/kit/motion";
import { useKitHaptics } from "@/components/kit/useKitHaptics";
import { useHasUnreadGeneratedRecipe } from "@/hooks/useGeneratedRecipeNotices";
import { useTheme } from "@/hooks/useTheme";
import { useContentWidth } from "@/hooks/useContentWidth";
import {
  BorderRadius,
  CameraColors,
  FontFamily,
  Spacing,
} from "@/constants/theme";
import {
  DRAWER_AREAS,
  type DrawerArea,
  drawerOffset,
  shouldCloseDrawer,
} from "./coach-drawer-utils";

const MAX_WIDTH = 320;

export function CoachDrawer({
  open,
  onClose,
  onSelect,
  returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (area: DrawerArea) => void;
  /** The control that opened the menu: a screen reader returns to it. */
  returnFocusRef?: RefObject<ViewInstance | null>;
}) {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // From the content column, not the window (tablets cap the column).
  const columnWidth = useContentWidth();
  const width = Math.min(MAX_WIDTH, Math.round(columnWidth * 0.82));
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  // It landed in Saved items, under You.
  const newRecipe = useHasUnreadGeneratedRecipe();

  // Stays mounted through the slide out, then unmounts.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  // 0 = shut, 1 = open; `drag` follows a finger toward closing.
  const progress = useSharedValue(0);
  const drag = useSharedValue(0);

  // The slide-out's unmount checks this, so a quick reopen isn't torn down.
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  useEffect(() => {
    if (!mounted) return;
    // Reset a finished drag only on opening: zeroing it while closing would
    // snap the panel back open for a frame before it slides out.
    if (open) drag.set(0);
    const unmount = () => {
      if (!openRef.current) setMounted(false);
    };
    progress.set(
      kitAnimate(open ? 1 : 0, "settle", reducedMotion, (finished) => {
        "worklet";
        if (finished && !open) scheduleOnRN(unmount);
      }),
    );
  }, [open, mounted, reducedMotion, progress, drag]);

  // A screen reader follows the menu: onto its title when it opens, back to
  // the button that opened it when it shuts.
  const titleRef = useRef<ViewInstance>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && mounted && !wasOpen.current) {
      wasOpen.current = true;
      // It would cover the lower rows.
      Keyboard.dismiss();
      focusForScreenReader(titleRef);
    } else if (!open && !mounted && wasOpen.current) {
      // Only once the panel is gone: while it slides out it is still a
      // modal view, and VoiceOver would not leave it.
      wasOpen.current = false;
      if (returnFocusRef) focusForScreenReader(returnFocusRef);
    }
  }, [open, mounted, returnFocusRef]);

  // Android back closes the menu before anything else sees it.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      drag.set(drawerOffset(e.translationX, width));
    },
    onDeactivate: (e) => {
      if (shouldCloseDrawer(e.translationX, e.velocityX, width)) {
        scheduleOnRN(onClose);
      } else {
        drag.set(kitAnimate(0, "snappy", reducedMotion));
      }
    },
  });

  const panelStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: (progress.get() - 1) * width + drag.get() * progress.get(),
      },
    ],
  }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: progress.get() * (1 + drag.get() / width),
  }));

  if (!mounted) return null;

  const pick = (area: DrawerArea) => {
    haptic("tap");
    onSelect(area);
  };
  const main = DRAWER_AREAS.filter((a) => !a.personal);
  const personal = DRAWER_AREAS.filter((a) => a.personal);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, scrimStyle]}>
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: isDark
                ? CameraColors.overlayDark
                : CameraColors.overlayMedium,
            },
          ]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close the menu"
        />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[
            styles.panel,
            {
              width,
              paddingTop: insets.top + Spacing.lg,
              paddingBottom: insets.bottom + Spacing.lg,
              backgroundColor: theme.backgroundRoot,
            },
            panelStyle,
          ]}
        >
          {/* At large text sizes the rows are taller than the screen. */}
          <ScrollView
            alwaysBounceVertical={false}
            keyboardShouldPersistTaps="handled"
          >
            <Logo ref={titleRef} style={styles.title} />
            {main.map((area) => (
              <DrawerRow key={area.key} area={area} onPress={pick} />
            ))}
            <View
              testID="drawer-divider"
              style={[styles.divider, { backgroundColor: theme.border }]}
            />
            {personal.map((area) => (
              <DrawerRow
                key={area.key}
                area={area}
                onPress={pick}
                news={
                  area.key === "you" && newRecipe ? "new recipe" : undefined
                }
              />
            ))}
          </ScrollView>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function DrawerRow({
  area,
  onPress,
  news,
}: {
  area: DrawerArea;
  onPress: (area: DrawerArea) => void;
  /** Something unseen in this area: a dot, and these words when spoken. */
  news?: string;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={() => onPress(area)}
      accessibilityRole="button"
      accessibilityLabel={news ? `${area.label}, ${news}` : area.label}
      style={({ pressed }) => [
        styles.row,
        pressed ? { backgroundColor: theme.backgroundSecondary } : null,
      ]}
    >
      <View>
        <Feather
          name={area.icon}
          size={20}
          color={theme.text}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        />
        {news ? <NewDot testID={`drawer-dot-${area.key}`} /> : null}
      </View>
      <ThemedText type="body" style={styles.rowLabel}>
        {area.label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: Spacing.sm,
    borderTopRightRadius: BorderRadius.lg,
    borderBottomRightRadius: BorderRadius.lg,
  },
  title: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  rowLabel: { fontFamily: FontFamily.medium, fontWeight: "500" },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.sm,
    marginHorizontal: Spacing.md,
  },
});
