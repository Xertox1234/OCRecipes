/**
 * A recipe cooked in the Coach chat (Coach v2 Phase 4, step 9): one big step
 * over the timeline, with the message box still below it. Makes no AI call.
 * Spec: docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md
 */
import React, { useEffect, useEffectEvent, useRef } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard } from "@/components/kit";
import { dockTransitions, useKitMotion } from "@/components/kit/motion";
import { coachCardSurface } from "@/components/coach/blocks/coach-card-style";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  MAX_FONT_SCALE_CONSTRAINED,
} from "@/constants/theme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useCookRecipe } from "@/hooks/useCookRecipe";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import { useTheme } from "@/hooks/useTheme";
import { useTTS } from "@/hooks/useTTS";
import { focusForScreenReader } from "@/lib/a11y-focus";
import {
  setCookCard,
  takeCookFromPage,
  type ChatCookSession,
} from "@/lib/chat-cook-session";
import type { CookTimer } from "@/lib/chat-cook-timers";
import {
  formatCountdown,
  stepSpeech,
  type CookCard,
} from "@/lib/cook-mode-utils";
import { timerSecondsLeft } from "@/lib/chat-cook-timers";
import { stepIngredients } from "@/lib/step-ingredients";
import { CookRingNote } from "./CookRingNote";
import { CookTimerButton } from "./CookTimerButton";
import { cookFill, spokenSeconds, type CookWord } from "./cook-panel-utils";
import { stopCooking } from "./stopCooking";
import { useSecondsClock } from "./useSecondsClock";

/** The step is big to begin with: it stops at the largest body text. */
const STEP_MAX_SCALE = 2.2;

/** A page over the chat has slid away by now; until then it holds the focus. */
const PAGE_GONE_MS = 700;

/** A timer of another step: its time, and the way back to it. */
function OtherTimer({
  timer,
  onPress,
}: {
  timer: CookTimer;
  onPress: () => void;
}) {
  const { theme, isDark } = useTheme();
  const now = useSecondsClock("endsAt" in timer);
  const left = timerSecondsLeft(timer, now);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Step ${timer.stepNumber} timer, ${spokenSeconds(left)} left`}
      accessibilityHint="Goes to that step"
      style={[styles.other, { backgroundColor: cookFill(theme, isDark) }]}
    >
      <ThemedText
        type="small"
        style={styles.figures}
        maxScale={MAX_FONT_SCALE_CONSTRAINED}
      >
        {`Step ${timer.stepNumber} · ${formatCountdown(left)}`}
      </ThemedText>
    </Pressable>
  );
}

export default function CoachCookPanel({
  cook,
  onDock,
  active,
  focused,
  quiet,
  heard,
}: {
  cook: ChatCookSession;
  /** Back to the chat; the recipe stays docked above the message box. */
  onDock: () => void;
  /** Nothing is open over it: Android's Back is the panel's. */
  active: boolean;
  /** The chat is the screen in front, not a page over it. */
  focused: boolean;
  /** The microphone is on: stop reading aloud. */
  quiet: boolean;
  /** The word last said into the microphone here; `n` counts them. */
  heard: { word: CookWord; n: number } | null;
}) {
  const { theme, isDark } = useTheme();
  const { reducedMotion } = useKitMotion();
  const { screenReaderEnabled } = useAccessibility();
  const { speak, stop, isSpeaking } = useTTS();
  const keyboardUp = useKeyboardVisible();
  const {
    title,
    cards,
    ingredients,
    scaledFrom,
    isLoading,
    isOffline,
    isError,
    refetch,
  } = useCookRecipe(cook.recipeId, cook.recipeType, cook.servings);

  // The recipe may have been edited to fewer steps since.
  const index = Math.min(cook.card, Math.max(0, cards.length - 1));
  const card: CookCard | undefined = cards[index];
  const steps = cards.filter((c) => c.kind === "step");
  const name = title ?? cook.title;

  const titleRef = useRef<ViewInstance>(null);
  const away = useRef(false);
  const comeBack = useEffectEvent(() => {
    // Not under a sheet that opened meanwhile.
    if (active) focusForScreenReader(titleRef);
  });
  // Opened here, or from a recipe's own page.
  useEffect(() => {
    if (!focused) {
      away.current = true;
      return;
    }
    // Drawn together with the way back from the recipe's page, it never saw
    // the chat covered.
    if (takeCookFromPage()) away.current = true;
    if (!away.current) return focusForScreenReader(titleRef);
    const soon = setTimeout(() => comeBack(), PAGE_GONE_MS);
    return () => clearTimeout(soon);
  }, [focused]);

  // Its own reading only, not a timer being called out.
  const silence = useEffectEvent(() => {
    if (isSpeaking) stop();
  });
  useEffect(() => {
    silence();
  }, [index, quiet]);

  const goBack = useEffectEvent(() => onDock());
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [active]);

  // The step's own words keep the recipe's amounts. Shown on every step, said
  // where it may matter: a figure, or an ingredient ("half the stock").
  const servingsNote =
    scaledFrom === null
      ? null
      : `This step is worded for ${scaledFrom} ${scaledFrom === 1 ? "serving" : "servings"}. You're cooking ${cook.servings}.`;
  const speech = (c: CookCard) => {
    const words = stepSpeech(c, steps.length);
    if (!servingsNote || c.kind !== "step") return words;
    const matters =
      /\p{N}/u.test(c.text) || stepIngredients(c.text, ingredients).length > 0;
    return matters ? `${words} ${servingsNote}` : words;
  };

  const go = (to: number) => {
    setCookCard(to);
    // The button pressed keeps the focus, so the new step is said.
    AccessibilityInfo.announceForAccessibility(speech(cards[to]));
  };
  const trouble =
    card || isLoading
      ? null
      : isOffline
        ? "You're offline. The recipe opens once you're back online."
        : isError
          ? "The recipe didn't load."
          : "This recipe has no steps to cook from.";

  // A new id each time: the same one twice switches the reading off.
  const readings = useRef(0);
  const say = (words: string) => {
    if (quiet) return;
    if (screenReaderEnabled) {
      AccessibilityInfo.announceForAccessibility(words);
      return;
    }
    readings.current += 1;
    speak(-readings.current, words);
  };
  const repeat = () => {
    if (card) say(speech(card));
  };
  const obey = useEffectEvent((word: CookWord) => {
    if (!card) return say(trouble ?? "Still getting the recipe.");
    if (word === "repeat") repeat();
    else if (word === "back" && index > 0) go(index - 1);
    else if (word === "next" && index < cards.length - 1) go(index + 1);
    // Never "Done": a word misheard would end the timers with it.
    else
      say(word === "next" ? "That was the last step." : "This is the start.");
  });
  const done = useRef(heard?.n);
  // After the effect that silences the phone as the microphone goes off.
  useEffect(() => {
    if (!heard || quiet || done.current === heard.n) return;
    done.current = heard.n;
    obey(heard.word);
  }, [heard, quiet]);

  const place =
    card === undefined
      ? null
      : card.kind === "ready"
        ? "Get ready"
        : `Step ${card.number} of ${steps.length}`;
  const named =
    card?.kind === "step" ? stepIngredients(card.text, ingredients) : [];
  const others = cook.timers.filter(
    (t) => card?.kind !== "step" || t.stepNumber !== card.number,
  );
  const last = index === cards.length - 1;

  useEffect(() => {
    if (trouble) AccessibilityInfo.announceForAccessibility(trouble);
  }, [trouble]);

  const body =
    card === undefined ? (
      <View style={styles.message}>
        {isLoading ? (
          <SkeletonCard label="Getting the recipe" lines={4} />
        ) : isOffline ? (
          // It loads by itself; the arrow above goes back to the chat.
          <KitText>{trouble}</KitText>
        ) : isError ? (
          <>
            <KitText>{trouble}</KitText>
            <Button size="compact" onPress={refetch}>
              Try again
            </Button>
          </>
        ) : (
          <>
            <KitText>{trouble}</KitText>
            <Button size="compact" onPress={() => stopCooking(name)}>
              Back to the chat
            </Button>
          </>
        )}
      </View>
    ) : (
      <ScrollView
        // A new step starts at its top.
        key={index}
        style={styles.fill}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        // Back and Next return with it.
        keyboardDismissMode="on-drag"
      >
        {card.kind === "ready" ? (
          card.ingredients.map((line, i) => (
            <ThemedText key={`${i}-${line}`} type="h4" accessibilityRole="text">
              {line}
            </ThemedText>
          ))
        ) : (
          <>
            {/* Big, but not a heading. */}
            <ThemedText
              type="h3"
              accessibilityRole="text"
              maxScale={STEP_MAX_SCALE}
            >
              {card.text}
            </ThemedText>
            {card.detail ? (
              <KitText variant="secondary">{card.detail}</KitText>
            ) : null}
            {servingsNote ? (
              <KitText variant="secondary">{servingsNote}</KitText>
            ) : null}
            {named.length > 0 ? (
              <View
                style={styles.wrapRow}
                accessible
                accessibilityLabel={`For this step: ${named.join(", ")}`}
              >
                {named.map((line) => (
                  <View
                    key={line}
                    style={[
                      styles.pill,
                      { backgroundColor: cookFill(theme, isDark) },
                    ]}
                  >
                    <ThemedText type="small">{line}</ThemedText>
                  </View>
                ))}
              </View>
            ) : null}
            {card.timers.map((timer, i) => {
              const id = `${card.number}:${i}`;
              return (
                <CookTimerButton
                  key={id}
                  id={id}
                  timer={timer}
                  stepNumber={card.number}
                  started={cook.timers.find((t) => t.id === id)}
                />
              );
            })}
            {card.timers.length > 0 &&
            cook.timers.some((t) => "endsAt" in t) ? (
              <CookRingNote />
            ) : null}
          </>
        )}
      </ScrollView>
    );

  const { entering, exiting } = dockTransitions(reducedMotion);
  return (
    <Animated.View
      entering={entering}
      exiting={exiting}
      style={[styles.panel, { backgroundColor: theme.backgroundRoot }]}
      testID="coach-cook-panel"
    >
      <View style={[styles.card, coachCardSurface(theme)]}>
        <View style={styles.head}>
          <View
            ref={titleRef}
            style={styles.headWords}
            accessible
            accessibilityRole="header"
            accessibilityLabel={[`Cooking ${name}`, place]
              .filter(Boolean)
              .join(", ")}
          >
            <ThemedText
              type="small"
              style={styles.strong}
              numberOfLines={2}
              maxScale={MAX_FONT_SCALE_CONSTRAINED}
            >
              {name}
            </ThemedText>
            {place ? (
              <ThemedText
                type="small"
                style={{ color: theme.textSecondary }}
                maxScale={MAX_FONT_SCALE_CONSTRAINED}
              >
                {place}
              </ThemedText>
            ) : null}
          </View>
          <Pressable
            onPress={onDock}
            accessibilityRole="button"
            accessibilityLabel="Back to the chat"
            accessibilityHint="Keeps your step and timers"
            style={styles.icon}
          >
            <Feather
              name="chevron-down"
              size={24}
              color={theme.text}
              accessible={false}
            />
          </Pressable>
        </View>
        {card ? (
          <View
            style={styles.progress}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            {steps.map((s) => (
              <View
                key={s.number}
                style={[
                  styles.segment,
                  {
                    backgroundColor:
                      card.kind === "step" && s.number <= card.number
                        ? theme.success
                        : theme.border,
                  },
                ]}
              />
            ))}
          </View>
        ) : null}
        {body}
        {others.length > 0 && !keyboardUp ? (
          <View style={styles.wrapRow}>
            {others.map((t) => (
              <OtherTimer
                key={t.id}
                timer={t}
                onPress={() => {
                  const to = cards.findIndex(
                    (c) => c.kind === "step" && c.number === t.stepNumber,
                  );
                  if (to >= 0) go(to);
                }}
              />
            ))}
          </View>
        ) : null}
        {/* Typing a question: the step keeps the room that is left. */}
        {card && !keyboardUp ? (
          <View style={styles.foot}>
            {index > 0 ? (
              <Pressable
                onPress={() => go(index - 1)}
                accessibilityRole="button"
                accessibilityLabel="Back, previous step"
                style={[
                  styles.action,
                  styles.back,
                  { backgroundColor: cookFill(theme, isDark) },
                ]}
              >
                <ThemedText
                  style={styles.strong}
                  maxScale={MAX_FONT_SCALE_CONSTRAINED}
                >
                  Back
                </ThemedText>
              </Pressable>
            ) : null}
            <Pressable
              onPress={repeat}
              // Not into the microphone.
              disabled={quiet}
              accessibilityRole="button"
              accessibilityState={{ disabled: quiet }}
              accessibilityLabel="Repeat this step out loud"
              style={[
                styles.action,
                styles.repeat,
                { backgroundColor: cookFill(theme, isDark) },
                quiet && styles.off,
              ]}
            >
              <Feather
                name="volume-2"
                size={22}
                color={theme.text}
                accessible={false}
              />
            </Pressable>
            <Pressable
              onPress={last ? () => stopCooking(name) : () => go(index + 1)}
              accessibilityRole="button"
              accessibilityLabel={last ? "Done cooking" : "Next step"}
              style={[
                styles.action,
                styles.next,
                { backgroundColor: theme.text },
              ]}
            >
              <ThemedText
                style={[styles.strong, { color: theme.backgroundRoot }]}
                maxScale={MAX_FONT_SCALE_CONSTRAINED}
              >
                {last ? "Done" : "Next"}
              </ThemedText>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Covers the timeline, which stays mounted under it.
  panel: {
    ...StyleSheet.absoluteFill,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
  },
  card: {
    flex: 1,
    borderRadius: BorderRadius.card,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  head: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.sm },
  headWords: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: Spacing.sm,
    minHeight: 24,
  },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  figures: { fontVariant: ["tabular-nums"] },
  // 44 to touch, without pushing the card's head down.
  icon: {
    width: 44,
    height: 44,
    marginTop: -Spacing.sm,
    marginRight: -Spacing.sm,
    marginBottom: -Spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  progress: { flexDirection: "row", gap: Spacing.xs },
  segment: { flex: 1, height: 5, borderRadius: 3 },
  fill: { flex: 1 },
  content: { gap: Spacing.lg, paddingBottom: Spacing.sm },
  message: { flex: 1, justifyContent: "center", gap: Spacing.md },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
  pill: {
    maxWidth: "100%",
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.chip,
  },
  other: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.chip,
  },
  foot: { flexDirection: "row", gap: Spacing.sm },
  off: { opacity: 0.4 },
  action: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: BorderRadius.card,
  },
  back: { flex: 1 },
  repeat: { width: 56 },
  next: { flex: 2 },
});
