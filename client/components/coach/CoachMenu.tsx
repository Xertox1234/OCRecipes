/**
 * The Coach's slide-in menu (Coach sheet plan 2026-12-15, slice 2; mockup
 * board "A: menu open"). The panel sits behind the chat; opening slides the
 * chat to the right to show it, with a dimmed strip of the chat left showing
 * that closes the menu when tapped.
 *
 * Navigation stays with the screen (callbacks), so the route-reachability
 * test still sees every navigate in CoachProScreen's own file.
 */
import React, { useEffect, useRef, type ReactNode } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Keyboard,
  findNodeHandle,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Feather } from "@expo/vector-icons";

import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useContentWidth } from "@/hooks/useContentWidth";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { menuPanelWidth } from "./coach-menu-utils";

const MENU_SLIDE_MS = 260;

export interface CoachMenuConversation {
  id: number;
  title: string;
  isPinned: boolean;
}

interface CoachMenuProps {
  open: boolean;
  onClose: () => void;
  /** The header's menu button: focus goes back to it when the menu closes. */
  menuButtonRef: React.RefObject<ViewInstance | null>;
  reducedMotion: boolean;
  /** Room under the list (the home indicator; the sheet hides the tab bar). */
  bottomInset: number;
  conversations: CoachMenuConversation[];
  selectedId: number | null;
  /** A reply is on its way: other threads and New wait (HELD_HINT). */
  turnBusy: boolean;
  heldHint: string;
  conversationsError: boolean;
  hasPendingReminder: boolean;
  onSearch: () => void;
  onNewChat: () => void;
  /** Null on the free plan: no Notebook row (owner ruling 2026-11-30). */
  onNotebook: (() => void) | null;
  onReminders: () => void;
  onOpenConversation: (id: number) => void;
  onAllConversations: () => void;
  onRetry: () => void;
  /** The header and the chat: they slide right to show the panel. */
  children: ReactNode;
}

export function CoachMenu({
  open,
  onClose,
  menuButtonRef,
  reducedMotion,
  bottomInset,
  conversations,
  selectedId,
  turnBusy,
  heldHint,
  conversationsError,
  hasPendingReminder,
  onSearch,
  onNewChat,
  onNotebook,
  onReminders,
  onOpenConversation,
  onAllConversations,
  onRetry,
  children,
}: CoachMenuProps) {
  const { theme } = useTheme();
  // The chat column, not the window: on a tablet the Coach is a centred
  // column, and the menu slides within it.
  const panelWidth = menuPanelWidth(useContentWidth());

  const progress = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    const to = open ? 1 : 0;
    progress.set(
      reducedMotion ? to : withTiming(to, { duration: MENU_SLIDE_MS }),
    );
  }, [open, reducedMotion, progress]);

  // The keyboard would cover the panel, and keys would still go to the
  // hidden composer.
  useEffect(() => {
    if (open) Keyboard.dismiss();
  }, [open]);

  // Set by a close that keeps the user on the chat (the dimmed strip, the
  // escape gesture, Android back, a thread or New picked). A close because
  // another screen opened, or the sheet closed, leaves focus to that screen.
  const restoreFocus = useRef(false);
  const closeInPlace = () => {
    restoreFocus.current = true;
    onClose();
  };

  // Android back closes the menu before it closes the sheet: listeners run
  // newest first, and this one exists only while the menu is open.
  useEffect(() => {
    if (!open) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      restoreFocus.current = true;
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  // Focus goes back to the menu button after an in-place close, so a
  // screen-reader user is not left on a control that just slid away.
  const wasOpen = useRef(open);
  useEffect(() => {
    const restore = restoreFocus.current;
    restoreFocus.current = false;
    if (wasOpen.current && !open && restore) {
      const node = menuButtonRef.current
        ? findNodeHandle(menuButtonRef.current)
        : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }
    wasOpen.current = open;
  }, [open, menuButtonRef]);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.get() * panelWidth }],
    borderTopLeftRadius: progress.get() * 28,
    borderBottomLeftRadius: progress.get() * 28,
  }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
  }));

  const held = (id: number) => turnBusy && id !== selectedId;

  return (
    <View style={styles.root}>
      <View
        testID="coach-menu"
        style={[styles.panel, { width: panelWidth }]}
        pointerEvents={open ? "auto" : "none"}
        accessibilityViewIsModal={open}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? "yes" : "no-hide-descendants"}
        onAccessibilityEscape={closeInPlace}
      >
        <ScrollView
          contentContainerStyle={[
            styles.panelContent,
            { paddingBottom: bottomInset + Spacing.xl },
          ]}
        >
          <View style={styles.searchRow}>
            <Pressable
              onPress={onSearch}
              style={[
                styles.search,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Search chats"
            >
              <Feather name="search" size={18} color={theme.textSecondary} />
              <ThemedText style={{ color: theme.textSecondary }}>
                Search chats
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={() => {
                if (turnBusy) return;
                restoreFocus.current = true;
                onNewChat();
              }}
              style={({ pressed }) => [
                styles.roundButton,
                {
                  backgroundColor: pressed
                    ? theme.backgroundSecondary
                    : theme.surface,
                  borderColor: theme.border,
                },
                turnBusy && { opacity: 0.5 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="New chat"
              accessibilityState={{ disabled: turnBusy }}
              accessibilityHint={turnBusy ? heldHint : undefined}
            >
              <Feather name="edit" size={20} color={theme.text} />
            </Pressable>
          </View>

          {onNotebook ? (
            <MenuRow icon="book-open" label="Notebook" onPress={onNotebook} />
          ) : null}
          <MenuRow
            icon="bell"
            label="Reminders"
            onPress={onReminders}
            dot={hasPendingReminder}
            dotLabel="Reminder waiting"
          />

          <ThemedText
            type="small"
            style={[styles.sectionLabel, { color: theme.textSecondary }]}
            accessibilityRole="header"
          >
            Recent
          </ThemedText>
          {conversationsError && conversations.length === 0 ? (
            <Pressable
              onPress={onRetry}
              style={styles.threadRow}
              accessibilityRole="button"
              accessibilityLabel="Couldn't load conversations. Retry."
            >
              <Feather
                name="alert-circle"
                size={15}
                color={theme.textSecondary}
              />
              <ThemedText style={{ color: theme.textSecondary }}>
                Couldn&apos;t load · Retry
              </ThemedText>
            </Pressable>
          ) : null}
          {conversations.map((c) => {
            const selected = c.id === selectedId;
            return (
              <Pressable
                key={c.id}
                onPress={() => {
                  if (held(c.id)) return;
                  restoreFocus.current = true;
                  onOpenConversation(c.id);
                }}
                style={({ pressed }) => [
                  styles.threadRow,
                  (selected || pressed) && {
                    backgroundColor: theme.backgroundSecondary,
                  },
                  held(c.id) && { opacity: 0.5 },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: held(c.id) }}
                accessibilityHint={held(c.id) ? heldHint : undefined}
                accessibilityLabel={`${c.isPinned ? "Pinned. " : ""}Open coach conversation ${c.title}`}
              >
                <ThemedText
                  numberOfLines={1}
                  style={[styles.threadTitle, selected && styles.bold]}
                >
                  {c.title || "Coach conversation"}
                </ThemedText>
                {c.isPinned ? (
                  <Feather
                    name="bookmark"
                    size={14}
                    color={theme.textSecondary}
                  />
                ) : null}
              </Pressable>
            );
          })}
          <Pressable
            onPress={onAllConversations}
            style={styles.threadRow}
            accessibilityRole="button"
            accessibilityLabel="All conversations"
          >
            <ThemedText style={[styles.bold, { color: theme.link }]}>
              All conversations
            </ThemedText>
            <Feather name="chevron-right" size={16} color={theme.link} />
          </Pressable>
        </ScrollView>
      </View>

      <Animated.View
        style={[
          styles.content,
          { backgroundColor: theme.backgroundDefault },
          open && { borderLeftColor: theme.border },
          contentStyle,
        ]}
        accessibilityElementsHidden={open}
        importantForAccessibility={open ? "no-hide-descendants" : "auto"}
      >
        {children}
        <Animated.View
          pointerEvents={open ? "auto" : "none"}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: withOpacity(theme.text, 0.18) },
            scrimStyle,
          ]}
        >
          <Pressable
            testID="coach-menu-scrim"
            style={StyleSheet.absoluteFill}
            onPress={closeInPlace}
            // Hidden with the chat while the menu is open; screen readers
            // close the menu with the escape gesture or Android back.
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
  dot = false,
  dotLabel,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
  dot?: boolean;
  dotLabel?: string;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuRow,
        pressed && { backgroundColor: theme.backgroundSecondary },
      ]}
      accessibilityRole="button"
      accessibilityLabel={dot && dotLabel ? `${label}. ${dotLabel}` : label}
    >
      <Feather name={icon} size={21} color={theme.text} />
      <ThemedText style={[styles.menuLabel, styles.medium]}>{label}</ThemedText>
      {dot ? (
        <View
          style={[styles.dot, { backgroundColor: theme.errorSolid }]}
          accessible={false}
        />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0 },
  panelContent: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  search: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.sm,
  },
  menuLabel: { flex: 1 },
  medium: { fontFamily: FontFamily.medium },
  bold: { fontFamily: FontFamily.semiBold },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sectionLabel: {
    fontFamily: FontFamily.semiBold,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  threadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.sm,
  },
  threadTitle: { flex: 1, minWidth: 0 },
  content: {
    flex: 1,
    overflow: "hidden",
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "transparent",
  },
});
