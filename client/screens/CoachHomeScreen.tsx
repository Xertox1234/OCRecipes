/**
 * Coach v2 home (Phase 2, PR 1): the chat as the app. Shown in place of
 * CoachPro when the `coachV2` switch is on. This first slice is the shell:
 * the header (menu, day pill, search), the stage with the latest exchange,
 * and today's composer. The side menu, timeline and cards follow.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { useCallback, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CoachChatBase } from "@/components/coach/CoachChatBase";
import { CoachDrawer } from "@/components/coach/CoachDrawer";
import type { DrawerArea } from "@/components/coach/coach-drawer-utils";
import { ThemedText } from "@/components/ThemedText";
import { KitText, SkeletonCard } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/context/ToastContext";
import { useCoachStream } from "@/hooks/useCoachStream";
import {
  COACH_TIMELINE_KEY,
  useCoachTimeline,
  useMainCoachConversation,
} from "@/hooks/useCoachTimeline";
import { ChatBubble } from "@/components/ChatBubble";
import {
  TimelineList,
  type TimelineListHandle,
} from "@/components/coach/TimelineList";
import { buildTimelineRows, dayLabel } from "@/components/coach/timeline-utils";
import { getDeviceTimezone } from "@/lib/timezone";
import type { CoachChatNavigationProp } from "@/types/navigation";
import { BorderRadius, FontFamily, Shadows, Spacing } from "@/constants/theme";

function HeaderButton({
  icon,
  label,
  expanded,
  onPress,
}: {
  icon: "menu" | "search";
  label: string;
  expanded?: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      style={styles.headerButton}
    >
      <Feather
        name={icon}
        size={22}
        color={theme.text}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

export default function CoachHomeScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigation = useNavigation<CoachChatNavigationProp>();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const [inputText, setInputText] = useState("");
  const [sentText, setSentText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The streamed reply, held on screen until the saved copy is fetched.
  const [pendingReply, setPendingReply] = useState<string | null>(null);

  const { data: main, refetch: refetchMain } = useMainCoachConversation();
  const conversationId = main?.id ?? null;
  const timeline = useCoachTimeline();
  const tz = getDeviceTimezone();
  const rows = useMemo(
    () =>
      buildTimelineRows(
        timeline.data?.pages.map((p) => p.messages) ?? [],
        new Date(),
        tz,
      ),
    [timeline.data, tz],
  );
  const listRef = useRef<TimelineListHandle>(null);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const [topDay, setTopDay] = useState<string | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = timeline;
  const loadOlder = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const finishReply = async (fullText: string) => {
    setPendingReply(fullText);
    // Keep the question on the stage until the saved reply has landed,
    // so the old exchange or the empty state never flashes in between.
    await queryClient.invalidateQueries({ queryKey: COACH_TIMELINE_KEY });
    setSentText(null);
    setPendingReply(null);
    // One announcement for the finished reply instead of a live region
    // that would re-read the text as it streams.
    if (fullText.trim().length > 0) {
      AccessibilityInfo.announceForAccessibility(fullText);
    }
  };

  const { startStream, isStreaming, streamingContent, statusText } =
    useCoachStream({
      onDone: (fullText) => void finishReply(fullText),
      onError: () => {
        // Give the question back so the user can retry without retyping.
        const lost = sentText;
        if (lost !== null) setInputText((prev) => (prev.trim() ? prev : lost));
        setSentText(null);
        setError("The Coach couldn't answer just now. Try again.");
      },
    });

  const send = async () => {
    const text = inputText.trim();
    if (!text || isStreaming) return;
    setError(null);
    let id = conversationId;
    if (id === null) {
      id = (await refetchMain()).data?.id ?? null;
      if (id === null) {
        setError("Couldn't start the chat. Check your connection.");
        return;
      }
    }
    setInputText("");
    setSentText(text);
    startStream(id, text);
    listRef.current?.scrollToEnd();
  };

  const soon = (what: string) => toast.info(`${what} comes in the next step`);

  const openArea = (area: DrawerArea) => {
    setMenuOpen(false);
    const t = area.target;
    if (t.kind === "chat") {
      // Library screens open inside the Coach, so back returns to the chat.
      if (t.screen === "RecipeBrowser")
        navigation.navigate("RecipeBrowser", {});
      else navigation.navigate(t.screen);
    } else if (t.tab === "HomeTab") {
      navigation.navigate("HomeTab");
    } else if (t.tab === "MealPlanTab") {
      navigation.navigate("MealPlanTab", { screen: t.screen });
    } else {
      navigation.navigate("ProfileTab", { screen: t.screen });
    }
  };

  const renderMessage = useCallback(
    (row: { message: { role: string; content: string } }) =>
      row.message.role === "user" || row.message.role === "assistant" ? (
        <ChatBubble role={row.message.role} content={row.message.content} />
      ) : null,
    [],
  );

  // The exchange in flight: the question at once, then the streaming reply,
  // held until the saved copy arrives in the timeline.
  const liveFooter =
    sentText === null ? null : (
      <View style={styles.live}>
        <ChatBubble role="user" content={sentText} animateEntry />
        {isStreaming ? (
          streamingContent.trim().length > 0 ? (
            <ChatBubble
              role="assistant"
              content={streamingContent}
              animateEntry
            />
          ) : (
            <SkeletonCard label={statusText || "Your Coach is thinking"} />
          )
        ) : pendingReply !== null ? (
          <ChatBubble role="assistant" content={pendingReply} />
        ) : null}
      </View>
    );

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + Spacing.xs }]}>
      <HeaderButton
        icon="menu"
        label="Menu"
        expanded={menuOpen}
        onPress={() => setMenuOpen(true)}
      />
      <View
        style={[styles.dayPill, { backgroundColor: theme.backgroundSecondary }]}
      >
        <ThemedText type="small" style={styles.dayText}>
          {topDay && awayFromEnd ? dayLabel(topDay, new Date(), tz) : "Today"}
        </ThemedText>
      </View>
      <HeaderButton
        icon="search"
        label="Search the chat"
        onPress={() => soon("Search")}
      />
    </View>
  );

  return (
    <View style={styles.root}>
      {/* TalkBack has no accessibilityViewIsModal: hide the chat itself
          while the menu is open so focus stays in the menu. */}
      <View
        style={styles.root}
        accessibilityElementsHidden={menuOpen}
        importantForAccessibility={menuOpen ? "no-hide-descendants" : "auto"}
      >
        <CoachChatBase
          containerStyle={{ backgroundColor: theme.backgroundRoot }}
          header={header}
          inputText={inputText}
          onChangeText={setInputText}
          onSend={() => void send()}
          isStreaming={isStreaming}
          placeholder="Ask your Coach"
          inputAccessibilityLabel="Message your Coach"
          multilineInput
          submitOnReturn
          inputBarAlign="flex-end"
          streamingError={error}
          inputBarStyle={{
            paddingHorizontal: Spacing.lg,
            paddingTop: Spacing.sm,
            paddingBottom: insets.bottom + Spacing.sm,
            backgroundColor: theme.backgroundRoot,
          }}
        >
          <View style={styles.root}>
            {rows.length === 0 && sentText === null && !timeline.isPending ? (
              <View style={styles.empty}>
                <KitText variant="title">What are we cooking today?</KitText>
                <KitText variant="secondary">
                  Snap a meal, ask for a recipe, or plan the week.
                </KitText>
              </View>
            ) : (
              <TimelineList
                ref={listRef}
                rows={rows}
                renderMessage={renderMessage}
                footer={liveFooter}
                onLoadOlder={loadOlder}
                onAwayFromEndChange={setAwayFromEnd}
                onTopDayChange={setTopDay}
              />
            )}
            {awayFromEnd ? (
              <Pressable
                onPress={() => listRef.current?.scrollToEnd()}
                accessibilityRole="button"
                accessibilityLabel="Back to the newest message"
                style={[
                  styles.toNow,
                  Shadows.medium,
                  { backgroundColor: theme.surface },
                ]}
              >
                <Feather
                  name="chevron-down"
                  size={22}
                  color={theme.text}
                  accessible={false}
                  importantForAccessibility="no-hide-descendants"
                />
              </Pressable>
            ) : null}
          </View>
        </CoachChatBase>
      </View>
      <CoachDrawer open={menuOpen} onClose={closeMenu} onSelect={openArea} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  headerButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dayPill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  dayText: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  empty: {
    flex: 1,
    justifyContent: "flex-end",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  live: { gap: Spacing.sm },
  toNow: {
    position: "absolute",
    right: Spacing.lg,
    bottom: Spacing.md,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
