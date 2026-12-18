/**
 * Coach v2 home (Phase 2, PR 1): the chat as the app. Shown in place of
 * CoachPro when the `coachV2` switch is on. This first slice is the shell:
 * the header (menu, day pill, search), the stage with the latest exchange,
 * and today's composer. The side menu, timeline and cards follow.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { useCallback, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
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
  useChatConversations,
  useChatMessages,
  useCreateConversation,
} from "@/hooks/useChat";
import { chatMessagesKey } from "@/lib/query-keys";
import type { CoachChatNavigationProp } from "@/types/navigation";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { latestExchange, newestConversationId } from "./coach-home-utils";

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

  const { data: conversations } = useChatConversations("coach");
  const [createdId, setCreatedId] = useState<number | null>(null);
  const conversationId = createdId ?? newestConversationId(conversations);
  const { data: messages } = useChatMessages(conversationId);
  const createConversation = useCreateConversation({ silentError: true });

  const finishReply = async (fullText: string) => {
    setPendingReply(fullText);
    // Keep the question on the stage until the saved reply has landed,
    // so the old exchange or the empty state never flashes in between.
    if (conversationId !== null) {
      await queryClient.invalidateQueries({
        queryKey: chatMessagesKey(conversationId),
      });
    }
    setSentText(null);
    setPendingReply(null);
    void queryClient.invalidateQueries({
      queryKey: ["/api/chat/conversations"],
    });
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

  const exchange = latestExchange(messages);
  const question = sentText ?? exchange.question?.content ?? null;

  const send = async () => {
    const text = inputText.trim();
    if (!text || isStreaming) return;
    setError(null);
    let id = conversationId;
    if (id === null) {
      try {
        id = (await createConversation.mutateAsync({ type: "coach" })).id;
        setCreatedId(id);
      } catch {
        setError("Couldn't start the chat. Check your connection.");
        return;
      }
    }
    setInputText("");
    setSentText(text);
    startStream(id, text);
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
          Today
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
          <ScrollView
            contentContainerStyle={styles.stage}
            keyboardShouldPersistTaps="handled"
          >
            {question === null &&
            exchange.replies.length === 0 &&
            !isStreaming ? (
              <View style={styles.empty}>
                <KitText variant="title">What are we cooking today?</KitText>
                <KitText variant="secondary">
                  Snap a meal, ask for a recipe, or plan the week.
                </KitText>
              </View>
            ) : null}
            {question !== null ? (
              <View style={styles.userRow}>
                <View
                  style={[
                    styles.userBubble,
                    { backgroundColor: theme.backgroundTertiary },
                  ]}
                >
                  <ThemedText type="body">{question}</ThemedText>
                </View>
              </View>
            ) : null}
            {isStreaming ? (
              streamingContent.trim().length > 0 ? (
                <ThemedText type="body">{streamingContent}</ThemedText>
              ) : (
                <SkeletonCard label={statusText || "Your Coach is thinking"} />
              )
            ) : pendingReply !== null ? (
              <ThemedText type="body">{pendingReply}</ThemedText>
            ) : sentText === null ? (
              exchange.replies.map((r) => (
                <ThemedText key={r.id} type="body">
                  {r.content}
                </ThemedText>
              ))
            ) : null}
          </ScrollView>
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
  stage: {
    flexGrow: 1,
    justifyContent: "flex-end",
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.lg,
    gap: Spacing.md,
  },
  empty: { gap: Spacing.xs, paddingBottom: Spacing.xl },
  userRow: { alignItems: "flex-end" },
  userBubble: {
    maxWidth: "82%",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
  },
});
