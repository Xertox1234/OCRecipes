/**
 * Coach v2 home: one saved Coach reply, its words, its cards and what can be
 * done with it. The newest one has its buttons under it; an older one opens a
 * small menu when held; with a screen reader, which has no dependable hold,
 * every reply has the row (every AI reply must stay reportable, privacy audit
 * G7). Spec: docs/superpowers/specs/2026-12-26-coach-v2-phase6-finish-design.md
 */
import React, { useContext, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import Animated, { FadeIn } from "react-native-reanimated";

import { ChatBubble } from "@/components/ChatBubble";
import ReplyActions from "@/components/coach/ReplyActions";
import { useSaveCardKept } from "@/components/coach/blocks/write-cards/write-card-session";
import { ShopWeekContext } from "@/components/coach/shop-week-context";
import type { TimelineMessage } from "@/components/coach/timeline-utils";
import { KitText } from "@/components/kit";
import { chatReplyTextFadeMs } from "@/constants/animations";
import { BorderRadius, Spacing } from "@/constants/theme";
import { useToast } from "@/context/ToastContext";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useHaptics } from "@/hooks/useHaptics";
import { useCommitmentKept } from "@/hooks/useNotebook";
import { useReplyRating } from "@/hooks/useReplyRating";
import { useTheme } from "@/hooks/useTheme";
import { useComposedKept, useTappedPlaces } from "@/lib/composed-uses";
import { useReplyKept } from "@/lib/kept-replies";
import { isSafetyReplyText } from "@shared/constants/coach-safety-messages";
import { copiedMarkdown } from "@shared/lib/markdown-text";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

/** Under an older reply: nothing, the menu, or the row a choice opened. */
type Shown = "nothing" | "menu" | "row" | "report";

export function CoachHomeReply({
  message,
  text,
  blocks,
  live,
  recipeKept,
  onSpeak,
  isSpeaking,
  onRetry,
  children,
}: {
  message: TimelineMessage;
  /** What its bubble says; empty when only a card came. */
  text: string;
  blocks: readonly CoachBlock[];
  /** The newest Coach reply. */
  live: boolean;
  /** The recipe it made was saved, or is being saved. */
  recipeKept: boolean;
  /** Left out while something else listens or talks. */
  onSpeak?: (messageId: number, text: string) => void;
  isSpeaking: boolean;
  /** Only where the question can be asked again. */
  onRetry?: () => void;
  /** Its cards. */
  children?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const toast = useToast();
  const { screenReaderEnabled, reducedMotion } = useAccessibility();
  const rating = useReplyRating({
    conversationId: message.conversationId,
    messageId: message.id,
    metadata: message.metadata,
  });
  const [shown, setShown] = useState<Shown>("nothing");

  // Asking again takes the reply's cards out of the chat. What was saved from
  // one would stay, with its receipt and Undo gone.
  const cardKept = useSaveCardKept(blocks);
  const tappedCards = useTappedPlaces(message.id);
  const composedKept = useComposedKept(message.id);
  const commitmentKept = useCommitmentKept(blocks);
  const mealLogged = useReplyKept(message.id);
  const shopping = useContext(ShopWeekContext);
  const shopped =
    blocks.some((b) => b.type === "week_plan") &&
    !!shopping &&
    (shopping.making || (!!shopping.list && !shopping.list.undone));
  const kept =
    recipeKept ||
    cardKept ||
    commitmentKept ||
    composedKept ||
    mealLogged ||
    shopped ||
    tappedCards.size > 0 ||
    blocks.some((b) => b.type === "composed_card" && !!b.used?.length);

  const words = text.trim();
  // A fixed safety reply is not the Coach's answer to rate.
  const canRate = !isSafetyReplyText(message.content);
  const speak = words && onSpeak ? () => onSpeak(message.id, text) : undefined;
  const copy = words
    ? async () => {
        setShown("nothing");
        const copied = await Clipboard.setStringAsync(
          copiedMarkdown(text),
        ).catch(() => false);
        if (copied) toast.success("Copied");
        else toast.error("Couldn't copy that. Please try again.");
      }
    : undefined;

  const always = live || screenReaderEnabled;
  const hold = always
    ? undefined
    : () => {
        haptics.selection();
        setShown((now) => (now === "nothing" ? "menu" : "nothing"));
      };
  const entering = reducedMotion
    ? undefined
    : FadeIn.duration(chatReplyTextFadeMs);

  const items: {
    icon: React.ComponentProps<typeof Feather>["name"];
    label: string;
    onPress: () => void;
  }[] = [];
  if (canRate) {
    // The row takes over from the menu: it shows the thumb, and asks why.
    items.push(
      {
        icon: "thumbs-up",
        label: "Helpful",
        onPress: () => {
          setShown("row");
          if (rating.rating !== "up") void rating.rate("up");
        },
      },
      {
        icon: "thumbs-down",
        label: "Not helpful",
        onPress: () => {
          setShown("row");
          if (rating.rating !== "down") void rating.rate("down");
        },
      },
    );
  }
  if (speak) {
    items.push({
      icon: isSpeaking ? "stop-circle" : "volume-2",
      label: isSpeaking ? "Stop reading aloud" : "Read aloud",
      onPress: () => {
        setShown("row");
        speak();
      },
    });
  }
  if (copy) {
    items.push({ icon: "copy", label: "Copy", onPress: () => void copy() });
  }
  items.push({
    icon: "flag",
    label: "Report",
    onPress: () => setShown("report"),
  });

  return (
    // Not accessible: a grouped row would hide its cards' own buttons.
    <Pressable
      testID={`reply-press-${message.id}`}
      accessible={false}
      onLongPress={hold}
    >
      {words ? (
        <ChatBubble
          role="assistant"
          content={text}
          onSpeak={speak}
          isSpeaking={isSpeaking}
          showSpeakButton={false}
          rating={canRate ? rating.rating : undefined}
          onRate={canRate ? (r) => void rating.rate(r) : undefined}
          onCopy={copy && (() => void copy())}
        />
      ) : null}
      {children}
      {always || shown === "row" || shown === "report" ? (
        <Animated.View entering={live ? undefined : entering}>
          <ReplyActions
            messageId={message.id}
            home
            onSpeak={speak}
            isSpeaking={isSpeaking}
            onRetry={live && !kept ? onRetry : undefined}
            rating={canRate ? rating : undefined}
            reportOpen={shown === "report"}
          />
        </Animated.View>
      ) : null}
      {!always && shown === "menu" ? (
        <Animated.View
          entering={entering}
          style={[styles.menu, { backgroundColor: theme.backgroundSecondary }]}
        >
          {items.map((item, i) => (
            <View key={item.label}>
              {i > 0 ? (
                <View
                  style={[styles.line, { backgroundColor: theme.border }]}
                />
              ) : null}
              <Pressable
                onPress={() => {
                  haptics.selection();
                  item.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                style={({ pressed }) => [
                  styles.item,
                  pressed && { backgroundColor: theme.backgroundTertiary },
                ]}
              >
                <Feather
                  name={item.icon}
                  size={18}
                  color={theme.text}
                  accessible={false}
                />
                <KitText variant="body">{item.label}</KitText>
              </Pressable>
            </View>
          ))}
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // On the reply's text edge: the bubble's side padding, its mark (22) and gap (9).
  menu: {
    marginLeft: Spacing.lg + 31,
    marginRight: Spacing.lg,
    marginBottom: Spacing.sm,
    maxWidth: 240,
    borderRadius: BorderRadius.card,
    overflow: "hidden",
  },
  line: { height: StyleSheet.hairlineWidth },
  item: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
});
