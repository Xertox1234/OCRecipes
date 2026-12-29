/**
 * Coach v2 home: one saved Coach reply, its words, its cards and what can be
 * done with it. The newest one has a row under it, read aloud and three dots;
 * an older one shows it, with its menu open, when held; with a screen reader,
 * which has no dependable hold, every reply has the row (every AI reply must
 * stay reportable, privacy audit G7).
 * Spec: docs/superpowers/specs/2026-12-24-line-redesign-design.md, section 5
 */
import React, {
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, View, type ViewInstance } from "react-native";
import { Feather } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import Animated, { FadeIn } from "react-native-reanimated";

import { CoachWords } from "@/components/coach/Messages";
import { withoutLogWords } from "@/components/coach/message-text-utils";
import ReplyActions from "@/components/coach/ReplyActions";
import {
  useLogTakenBack,
  useSaveCardKept,
} from "@/components/coach/blocks/write-cards/write-card-session";
import { isCard } from "@/components/coach/card-host-utils";
import { ReplyRetryContext } from "@/components/coach/reply-retry-context";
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
import { focusForScreenReader } from "@/lib/a11y-focus";
import { useReplyKept } from "@/lib/kept-replies";
import { isSafetyReplyText } from "@shared/constants/coach-safety-messages";
import { copiedMarkdown } from "@shared/lib/markdown-text";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

/** A recipe, and nothing else that asking again would take away. */
function onlyARecipe(blocks: readonly CoachBlock[]): boolean {
  const cards = blocks.filter(
    (b) =>
      isCard(b) && b.type !== "quick_replies" && b.type !== "checked_trail",
  );
  return (
    cards.length === 1 &&
    (cards[0].type === "recipe_card" || cards[0].type === "my_recipe")
  );
}

export function CoachHomeReply({
  message,
  text,
  blocks,
  live,
  newest,
  recipeKept,
  onSpeak,
  isSpeaking,
  onRetry,
  onOlderMenu,
  children,
}: {
  message: TimelineMessage;
  /** What it says; empty when only a card came. */
  text: string;
  blocks: readonly CoachBlock[];
  /** The newest Coach reply. */
  live: boolean;
  /** Drawn big: the newest, with nothing asked since. */
  newest: boolean;
  /** The recipe it made was saved, or is being saved. */
  recipeKept: boolean;
  /** Left out while something else listens or talks. */
  onSpeak?: (messageId: number, text: string) => void;
  isSpeaking: boolean;
  /** Only where the question can be asked again. */
  onRetry?: () => void;
  /** Something opened under an older reply, or is gone: the chat holds still
   *  for it. */
  onOlderMenu: (open: boolean) => void;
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
  /** An older reply was held. */
  const [held, setHeld] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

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

  // "Logged two eggs" goes when the eggs do. The card says what happened.
  const takenBack = useLogTakenBack(blocks);
  const shown = takenBack ? withoutLogWords(text) : text;
  const words = shown.trim();
  // A fixed safety reply is not the Coach's answer to rate.
  const canRate = !isSafetyReplyText(message.content);
  const speak = words && onSpeak ? () => onSpeak(message.id, shown) : undefined;
  // The button that stops it goes with the words.
  const stopSpeaking = useEffectEvent(() => {
    if (isSpeaking) onSpeak?.(message.id, text);
  });
  useEffect(() => {
    if (takenBack) stopSpeaking();
  }, [takenBack]);
  const copy = words
    ? async () => {
        setMenuOpen(false);
        setHeld(false);
        const copied = await Clipboard.setStringAsync(
          copiedMarkdown(shown),
        ).catch(() => false);
        if (copied) toast.success("Copied");
        else toast.error("Couldn't copy that. Please try again.");
      }
    : undefined;

  const always = live || screenReaderEnabled;
  const rowShown =
    always || held || reporting || rating.reasonsOpen || !!rating.error;
  const menuShown = menuOpen && (always || held);
  // Told in the same step that draws the menu, before the chat grows by it.
  const openMenu = (open: boolean) => {
    if (open && !live) {
      onOlderMenu(true);
      // Its row may be there for a report alone: the menu needs the hold.
      setHeld(true);
    }
    setMenuOpen(open);
  };
  // What a choice in the menu asks next takes the menu's place.
  const olderOpen =
    !live && (menuShown || (reporting && !reported) || rating.reasonsOpen);
  useEffect(
    () => (olderOpen ? () => onOlderMenu(false) : undefined),
    [olderOpen, onOlderMenu],
  );
  /** A screen reader's thumbs, on the words: "not helpful" asks why. */
  const rateAloud = (thumb: "up" | "down") => {
    if (
      thumb === "down" &&
      rating.rating !== "down" &&
      !rating.sending &&
      !live
    )
      onOlderMenu(true);
    void rating.rate(thumb);
  };
  const hold = always
    ? undefined
    : () => {
        haptics.selection();
        setHeld(!held);
        openMenu(!held);
      };
  const entering = reducedMotion
    ? undefined
    : FadeIn.duration(chatReplyTextFadeMs);

  // The menu, or a cancelled report, takes the button in focus with it. A
  // report just opened takes the focus itself.
  const dotsRef = useRef<ViewInstance>(null);
  const before = useRef({ menuShown, reporting });
  useEffect(() => {
    const was = before.current;
    before.current = { menuShown, reporting };
    if (
      (was.reporting && !reporting) ||
      (was.menuShown && !menuShown && was.reporting === reporting)
    ) {
      focusForScreenReader(dotsRef);
    }
  }, [menuShown, reporting]);

  const items: {
    icon: React.ComponentProps<typeof Feather>["name"];
    label: string;
    hint?: string;
    /** A thumb: whether it is the chosen one. */
    chosen?: boolean;
    onPress: () => void;
  }[] = [];
  if (canRate) {
    const up = rating.rating === "up";
    const down = rating.rating === "down";
    const back = "Takes your rating back";
    items.push(
      {
        icon: "thumbs-up",
        label: "Helpful",
        hint: up ? back : undefined,
        chosen: up,
        // The menu stays: its tick is the answer to the tap.
        onPress: () => void rating.rate("up"),
      },
      {
        icon: "thumbs-down",
        label: "Not helpful",
        hint: down ? back : undefined,
        chosen: down,
        onPress: () => {
          // The row asks why.
          if (!down) setMenuOpen(false);
          void rating.rate("down");
        },
      },
    );
  }
  const retry = live && !kept ? onRetry : undefined;
  if (retry) {
    items.push({
      icon: "rotate-ccw",
      label: "Try again",
      hint: "Asks your question again and replaces this reply",
      onPress: () => {
        setMenuOpen(false);
        retry();
      },
    });
  }
  if (copy) {
    items.push({ icon: "copy", label: "Copy", onPress: () => void copy() });
  }
  items.push({
    icon: "flag",
    label: "Report",
    onPress: () => {
      setMenuOpen(false);
      setReporting(true);
    },
  });

  return (
    // Not accessible: a grouped row would hide its cards' own buttons. Android
    // still makes a stop of what can be held, and reads the loose text in it
    // first: "no" leaves only what is inside.
    <Pressable
      testID={`reply-press-${message.id}`}
      accessible={false}
      importantForAccessibility="no"
      onLongPress={hold}
    >
      {words ? (
        <CoachWords
          text={shown}
          size={newest ? "newest" : "older"}
          onSpeak={speak}
          isSpeaking={isSpeaking}
          rating={canRate ? rating.rating : undefined}
          onRate={canRate ? rateAloud : undefined}
          onCopy={copy && (() => void copy())}
        />
      ) : null}
      <ReplyRetryContext.Provider
        value={onlyARecipe(blocks) ? retry : undefined}
      >
        {children}
      </ReplyRetryContext.Provider>
      {rowShown ? (
        <Animated.View entering={live ? undefined : entering}>
          <ReplyActions
            messageId={message.id}
            onSpeak={
              speak &&
              (() => {
                setMenuOpen(false);
                speak();
              })
            }
            isSpeaking={isSpeaking}
            menuOpen={menuShown}
            onMenu={() => {
              haptics.selection();
              openMenu(!menuShown);
            }}
            menuRef={dotsRef}
            rating={canRate ? rating : undefined}
            reporting={reporting}
            onReportCancel={() => setReporting(false)}
            onReportSent={() => setReported(true)}
          />
        </Animated.View>
      ) : null}
      {menuShown ? (
        <Animated.View
          testID={`reply-menu-${message.id}`}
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
                accessibilityHint={item.hint}
                accessibilityState={
                  item.chosen === undefined
                    ? undefined
                    : { selected: item.chosen, disabled: rating.sending }
                }
                disabled={item.chosen !== undefined && rating.sending}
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
                <View style={styles.label}>
                  <KitText variant="body">{item.label}</KitText>
                </View>
                {item.chosen ? (
                  <View testID="chosen-tick">
                    <Feather
                      name="check"
                      size={18}
                      color={theme.link}
                      accessible={false}
                    />
                  </View>
                ) : null}
              </Pressable>
            </View>
          ))}
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menu: {
    marginBottom: Spacing.sm,
    maxWidth: 240,
    borderRadius: BorderRadius.card,
    overflow: "hidden",
  },
  line: { height: StyleSheet.hairlineWidth },
  label: { flex: 1 },
  item: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
});
