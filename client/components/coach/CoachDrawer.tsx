/**
 * The Coach's side menu: the app's areas as words, lying still on the grey
 * behind the page. The page steps aside for them (`useMenuPage`). Tap a word,
 * or run a finger down them and let go. Closes on a tap on the page, a drag or
 * fling to the left, Android back, or the screen reader's escape gesture.
 * Spec: docs/superpowers/specs/2026-12-24-line-redesign-design.md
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
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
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
import { useColumnBleed } from "@/hooks/useContentWidth";
import { useTheme } from "@/hooks/useTheme";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import {
  DRAWER_AREAS,
  type DrawerArea,
  drawerOffset,
  markedRow,
  shouldCloseDrawer,
} from "./coach-drawer-utils";
import { useMenuWidth } from "./useMenuPage";

/** Android's back swipe starts at the screen's edge, so a run doesn't. */
const OFF_THE_EDGE = { left: -24 };
/** "Calendar" on one line: 82 wide, and the narrowest phone leaves it 210. */
const MAX_WORD_SCALE = 2.4;
/** How far the words come in from the left as the page uncovers them. */
const WORDS_IN = 24;

export function CoachDrawer({
  open,
  onClose,
  onSelect,
  returnFocusRef,
  progress,
  drag,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (area: DrawerArea) => void;
  /** The control that opened the menu: a screen reader returns to it. */
  returnFocusRef?: RefObject<ViewInstance | null>;
  /** The screen's, which moves its page by them: 0 is shut, 1 is open. */
  progress: SharedValue<number>;
  /** Follows a finger toward closing. */
  drag: SharedValue<number>;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const width = useMenuWidth();
  const bleed = useColumnBleed();
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  // It landed in Saved items, under You.
  const newRecipe = useHasUnreadGeneratedRecipe();

  // Stays mounted until the page is back over it, then unmounts.
  const [mounted, setMounted] = useState(open);
  // The word a finger run is on: for the finger, then for the eye.
  const markedAt = useSharedValue<number | null>(null);
  const [marked, setMarked] = useState<number | null>(null);
  // The word a tap is on. A run ends it: Android says so only on letting go.
  const [pressed, setPressed] = useState<number | null>(null);
  if (open && !mounted) {
    setMounted(true);
    // It may have shut under a finger.
    setMarked(null);
    setPressed(null);
  }
  // Where the finger came down, and what it then turned out to be doing.
  const down = useSharedValue({ x: 0, y: 0 });
  const closing = useSharedValue(false);
  // Where the words are in their own list. True only while nothing
  // scrolls, which is the only time a run reads it.
  const places = useRef(DRAWER_AREAS.map(() => ({ top: 0, height: 0 })));
  const rows = useSharedValue<{ top: number; height: number }[]>([]);
  const [room, setRoom] = useState({ words: 0, screen: 0 });
  const scrolls = room.words > room.screen;

  // The slide-out's unmount checks this, so a quick reopen isn't torn down.
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  useEffect(() => {
    if (!mounted) return;
    // Reset a finished drag only on opening: zeroing it while closing would
    // snap the page back aside for a frame.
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

  const showMark = (row: number | null) => {
    setPressed(null);
    setMarked(row);
    if (row !== null) haptic("detent");
  };
  const pick = (area: DrawerArea) => {
    haptic("tap");
    onSelect(area);
  };
  const letGo = (row: number | null) => {
    setMarked(null);
    if (row !== null) pick(DRAWER_AREAS[row]);
  };

  const pan = usePanGesture({
    enabled: open,
    hitSlop: OFF_THE_EDGE,
    activeOffsetX: [-8, 8],
    // Words taller than the screen scroll instead, and only a tap opens.
    failOffsetY: scrolls ? [-12, 12] : undefined,
    activeOffsetY: scrolls ? undefined : [-8, 8],
    onBegin: (e) => {
      down.set({ x: e.x, y: e.y });
    },
    onActivate: (e) => {
      // From the touch down: Android's own distance starts at 0 here.
      const from = down.get();
      closing.set(scrolls || Math.abs(e.x - from.x) > Math.abs(e.y - from.y));
      const row = closing.get()
        ? null
        : markedRow(e, rows.get(), width, insets.top);
      markedAt.set(row);
      scheduleOnRN(showMark, row);
    },
    onUpdate: (e) => {
      if (closing.get()) {
        drag.set(drawerOffset(e.translationX, width));
        return;
      }
      const row = markedRow(e, rows.get(), width, insets.top);
      if (row === markedAt.get()) return;
      markedAt.set(row);
      scheduleOnRN(showMark, row);
    },
    onDeactivate: (e) => {
      if (!closing.get()) {
        scheduleOnRN(letGo, e.canceled ? null : markedAt.get());
      } else if (
        !e.canceled &&
        shouldCloseDrawer(e.translationX, e.velocityX, width)
      ) {
        scheduleOnRN(onClose);
      } else {
        drag.set(kitAnimate(0, "snappy", reducedMotion));
      }
    },
  });

  const wordsStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateX: (progress.get() - 1) * WORDS_IN }],
  }));

  // On a tablet the page is a column: the grey fills the sides too, and fades
  // in there, where no page uncovers it.
  const greyStyle = useAnimatedStyle(() => ({
    opacity: bleed > 0 ? progress.get() : 1,
  }));

  if (!mounted) return null;

  const row = (area: DrawerArea, index: number) => (
    <DrawerRow
      key={area.key}
      area={area}
      marked={marked === index || pressed === index}
      onPress={pick}
      onHold={(held) => setPressed(held ? index : null)}
      onPlace={(top, height) => {
        places.current[index] = { top, height };
        rows.set([...places.current]);
      }}
      news={area.key === "you" && newRecipe ? "new recipe" : undefined}
    />
  );
  const personalFrom = DRAWER_AREAS.findIndex((a) => a.personal);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { left: -bleed, right: -bleed },
          { backgroundColor: theme.backgroundSecondary },
          greyStyle,
        ]}
      />
      <GestureDetector gesture={pan}>
        <View
          testID="coach-menu"
          collapsable={false}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[styles.menu, { width }]}
        >
          <Animated.View
            style={[styles.menu, { paddingTop: insets.top }, wordsStyle]}
          >
            <ScrollView
              testID="coach-menu-words"
              scrollEnabled={scrolls}
              alwaysBounceVertical={false}
              keyboardShouldPersistTaps="handled"
              onLayout={(e) => {
                const { height } = e.nativeEvent.layout;
                setRoom((was) => ({ ...was, screen: Math.ceil(height) }));
              }}
              onContentSizeChange={(_, height) =>
                setRoom((was) => ({ ...was, words: Math.floor(height) }))
              }
              contentContainerStyle={{
                paddingTop: Spacing.lg,
                paddingBottom: insets.bottom + Spacing.lg,
                paddingHorizontal: Spacing.sm,
              }}
            >
              <Logo ref={titleRef} style={styles.title} />
              {DRAWER_AREAS.slice(0, personalFrom).map(row)}
              <View
                testID="drawer-divider"
                style={[styles.divider, { backgroundColor: theme.border }]}
              />
              {DRAWER_AREAS.slice(personalFrom).map((area, i) =>
                row(area, personalFrom + i),
              )}
            </ScrollView>
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
}

function DrawerRow({
  area,
  marked,
  onPress,
  onHold,
  onPlace,
  news,
}: {
  area: DrawerArea;
  /** A finger is on it. */
  marked: boolean;
  onPress: (area: DrawerArea) => void;
  onHold: (held: boolean) => void;
  onPlace: (top: number, height: number) => void;
  /** Something unseen in this area: a dot, and these words when spoken. */
  news?: string;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={() => onPress(area)}
      onPressIn={() => onHold(true)}
      onPressOut={() => onHold(false)}
      onLayout={(e) =>
        onPlace(e.nativeEvent.layout.y, e.nativeEvent.layout.height)
      }
      accessibilityRole="button"
      accessibilityLabel={news ? `${area.label}, ${news}` : area.label}
      // The patch as well as the colour, for eyes that can't tell the two
      // colours apart.
      style={[
        styles.row,
        marked ? { backgroundColor: theme.accentWash } : null,
      ]}
    >
      <View
        testID={marked ? `drawer-marked-${area.label}` : undefined}
        style={styles.word}
      >
        <ThemedText
          maxScale={MAX_WORD_SCALE}
          style={[
            styles.label,
            marked ? { color: theme.link } : null,
            marked && theme.linkLooksLikeText ? styles.lit : null,
          ]}
        >
          {area.label}
        </ThemedText>
        {news ? <NewDot testID={`drawer-dot-${area.key}`} inset={0} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menu: { flex: 1 },
  title: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  // Shrinks, so a long word at the largest text goes onto a second line.
  // The room on the right is the dot's.
  word: { flexShrink: 1, paddingRight: Spacing.md },
  // The font's own line height: at large text Android grows a small number
  // more than a big one, so a set height would cut the letters' tails off.
  label: {
    fontFamily: FontFamily.regular,
    fontSize: 22,
    lineHeight: undefined,
    letterSpacing: -0.4,
  },
  // Where the accent is the colour of the text, the patch alone is too faint.
  lit: { fontFamily: FontFamily.semiBold },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.sm,
    marginHorizontal: Spacing.md,
  },
});
