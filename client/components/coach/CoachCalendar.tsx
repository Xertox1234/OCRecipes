/**
 * Coach v2: the calendar that drops over the top of the chat
 * (Phase 5, step 3). A dot marks food or chat, bigger for more food; a picked day says what was
 * done and goes there. No AI and no calories, so every plan has it.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import React, {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText } from "@/components/kit";
import { dropTransitions, useKitMotion } from "@/components/kit/motion";
import {
  BorderRadius,
  FontFamily,
  MAX_FONT_SCALE_CONSTRAINED,
  Shadows,
  Spacing,
} from "@/constants/theme";
import { useCoachMonth } from "@/hooks/useCoachDays";
import type { PastOutcome } from "@/hooks/useCoachPast";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import type { CoachDay } from "@shared/schemas/coach-days";
import {
  dayButton,
  dayLine,
  daySpoken,
  fullDay,
  dotSize,
  monthGrid,
  monthOf,
  monthTitle,
  stepMonth,
} from "./calendar-utils";
import { stackCardRow } from "./blocks/write-cards/write-card-utils";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const NOT_OPENED = "That day didn't open. Check your connection and try again.";
const NOTHING_THERE = "There's no chat there any more.";
const NOT_LOADED = "Your days didn't load.";

const announce = (words: string) =>
  AccessibilityInfo.announceForAccessibility(words);

/** What a picked day says once its month is read. */
const said = (day: CoachDay | undefined): string =>
  dayLine(day) ?? (day?.chat ? "Chat with your Coach" : "Nothing here");

function MonthButton({
  icon,
  label,
  onPress,
}: {
  icon: "chevron-left" | "chevron-right";
  label: string;
  /** Null at the calendar's end. */
  onPress: (() => void) | null;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      onPress={onPress ?? undefined}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !onPress }}
      style={[styles.monthButton, !onPress && styles.off]}
    >
      <Feather
        name={icon}
        size={20}
        color={theme.text}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

function DayCell({
  date,
  day,
  today,
  picked,
  onPick,
}: {
  date: string;
  day: CoachDay | undefined;
  today: string;
  picked: boolean;
  onPick: (date: string) => void;
}) {
  const { theme } = useTheme();
  const toCome = date > today;
  const dot = dotSize(day);
  return (
    <Pressable
      onPress={() => onPick(date)}
      disabled={toCome}
      accessibilityRole="button"
      accessibilityLabel={daySpoken(date, day, today)}
      accessibilityState={{ selected: picked, disabled: toCome }}
      style={styles.cell}
    >
      <View
        style={[
          styles.circle,
          date === today && { borderWidth: 1, borderColor: theme.link },
          picked && { backgroundColor: theme.accentSolid },
          toCome && styles.off,
        ]}
      >
        <ThemedText
          type="small"
          maxScale={MAX_FONT_SCALE_CONSTRAINED}
          style={[
            (picked || date === today) && styles.strong,
            {
              color: picked
                ? theme.onAccent
                : toCome
                  ? theme.textSecondary
                  : theme.text,
            },
          ]}
        >
          {Number(date.slice(8))}
        </ThemedText>
      </View>
      {/* As tall with any dot as with none: the days stay in line. */}
      <View style={styles.dot}>
        {dot ? (
          <View
            style={{
              width: dot,
              height: dot,
              borderRadius: dot / 2,
              backgroundColor: theme.control,
            }}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

export default function CoachCalendar({
  titleRef,
  top,
  startDay,
  today,
  tz,
  active,
  onGo,
  onCancel,
  onOpenLog,
  onClose,
}: {
  /** The month's name, where a screen reader starts. */
  titleRef: RefObject<ViewInstance | null>;
  /** Room above it for the day it hangs from. */
  top: number;
  /** The day the chat is at, or null at its newest messages. */
  startDay: string | null;
  today: string;
  /** The zone the chat's own days are counted in. */
  tz: string;
  /** Nothing is open over it: Android's Back is the calendar's. */
  active: boolean;
  /** Opens the chat at a day. Its screen closes the calendar once it has. */
  onGo: (day: string) => Promise<PastOutcome>;
  /** Takes back a day still opening. */
  onCancel: () => void;
  onOpenLog: (day: string) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const [month, setMonth] = useState(() => monthOf(startDay ?? today));
  const [picked, setPicked] = useState(startDay);
  const [going, setGoing] = useState<"loading" | "failed" | "nothing" | null>(
    null,
  );
  const { days, status, retry } = useCoachMonth(month, tz);

  // Also when a sheet or a message sent closes it.
  useEffect(() => onCancel, [onCancel]);

  const scrollRef = useRef<ScrollViewInstance>(null);
  useEffect(() => focusForScreenReader(titleRef), [titleRef]);
  const close = useEffectEvent(() => onClose());
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [active]);
  useEffect(() => {
    if (status !== "failed") return;
    // It can have failed when the calendar opens: said at once, the move to
    // the title would cut it off.
    const timer = setTimeout(() => announce(NOT_LOADED), 500);
    return () => clearTimeout(timer);
  }, [status]);

  // A day picked before its month was read.
  const unsaid = useRef(false);
  useEffect(() => {
    if (!days || !picked || !unsaid.current) return;
    unsaid.current = false;
    announce(said(days.get(picked)));
  }, [days, picked]);

  // Counts the days asked for, so a late answer isn't taken for a newer one's.
  const asked = useRef(0);
  const leave = () => {
    asked.current += 1;
    if (going === "loading") onCancel();
    setGoing(null);
  };
  const pick = (date: string) => {
    leave();
    setPicked(date);
    if (days) announce(said(days.get(date)));
    unsaid.current = !days;
    // At the largest text sizes what it says is below the month.
    requestAnimationFrame(() =>
      scrollRef.current?.scrollToEnd({ animated: !reducedMotion }),
    );
  };
  const show = (next: string) => {
    leave();
    setPicked(null);
    unsaid.current = false;
    setMonth(next);
    announce(monthTitle(next));
  };
  const go = async (date: string) => {
    if (going === "loading") return;
    asked.current += 1;
    const n = asked.current;
    setGoing("loading");
    announce("Opening…");
    const outcome = await onGo(date);
    if (asked.current !== n) return;
    if (outcome !== "failed" && outcome !== "nothing") return setGoing(null);
    setGoing(outcome);
    announce(outcome === "failed" ? NOT_OPENED : NOTHING_THERE);
    // The chat of that day is gone since: so is its dot.
    if (outcome === "nothing") retry();
  };

  const before = stepMonth(month, -1, today);
  const after = stepMonth(month, 1, today);
  const day = picked ? days?.get(picked) : undefined;
  const target = dayButton(day);
  const line =
    going === "failed"
      ? NOT_OPENED
      : going === "nothing"
        ? NOTHING_THERE
        : status === "failed"
          ? NOT_LOADED
          : !picked
            ? "Pick a day to see what you did."
            : status === "loading"
              ? "Loading…"
              : said(day);

  const { entering, exiting } = dropTransitions(reducedMotion);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        onPress={onClose}
        style={[
          StyleSheet.absoluteFill,
          styles.outside,
          { backgroundColor: theme.backgroundRoot },
        ]}
        // A screen reader closes it with the day at the top, or its own
        // gesture for going back.
        accessibilityLabel="Close the calendar"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        testID="coach-calendar-outside"
      />
      <Animated.View
        entering={entering}
        exiting={exiting}
        style={[
          styles.panel,
          Shadows.medium,
          { marginTop: top },
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
        onAccessibilityEscape={onClose}
        testID="coach-calendar"
      >
        {/* Scrolls at the largest text sizes, and on a small phone. */}
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.monthRow}>
            <MonthButton
              icon="chevron-left"
              label={before ? monthTitle(before) : "No earlier month"}
              onPress={before ? () => show(before) : null}
            />
            <View
              ref={titleRef}
              accessible
              accessibilityRole="header"
              accessibilityLabel={monthTitle(month)}
              style={styles.monthTitle}
            >
              <ThemedText
                maxScale={MAX_FONT_SCALE_CONSTRAINED}
                style={styles.strong}
              >
                {monthTitle(month)}
              </ThemedText>
            </View>
            <MonthButton
              icon="chevron-right"
              label={after ? monthTitle(after) : "No later month"}
              onPress={after ? () => show(after) : null}
            />
          </View>
          <View
            style={styles.week}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {WEEKDAYS.map((name, i) => (
              <View key={i} style={styles.weekday}>
                <ThemedText
                  type="caption"
                  maxScale={MAX_FONT_SCALE_CONSTRAINED}
                  style={{ color: theme.textSecondary }}
                >
                  {name}
                </ThemedText>
              </View>
            ))}
          </View>
          {monthGrid(month).map((week, w) => (
            <View key={`${month}-${w}`} style={[styles.week, styles.days]}>
              {week.map((date, i) =>
                date ? (
                  <DayCell
                    key={date}
                    date={date}
                    day={days?.get(date)}
                    today={today}
                    picked={date === picked}
                    onPick={pick}
                  />
                ) : (
                  <View key={i} style={styles.cell} />
                ),
              )}
            </View>
          ))}
          <View
            style={[
              styles.peek,
              stacked && styles.peekStacked,
              { borderTopColor: theme.border },
            ]}
          >
            <View style={stacked ? undefined : styles.words}>
              {picked ? (
                <ThemedText type="small" style={styles.strong}>
                  {fullDay(picked, today)}
                </ThemedText>
              ) : null}
              <KitText variant="secondary">{line}</KitText>
            </View>
            {status === "failed" ? (
              <Button
                variant="secondary"
                size="compact"
                onPress={retry}
                accessibilityLabel="Try again"
              >
                Try again
              </Button>
            ) : picked && target === "chat" ? (
              <Button
                size="compact"
                loading={going === "loading"}
                onPress={() => void go(picked)}
                accessibilityLabel={`Go to ${fullDay(picked, today)}`}
              >
                Go
              </Button>
            ) : picked && target === "log" ? (
              <Button
                size="compact"
                onPress={() => onOpenLog(picked)}
                accessibilityLabel="Open day log"
              >
                Open day log
              </Button>
            ) : null}
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  outside: { opacity: 0.65 },
  panel: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    flexShrink: 1,
    borderWidth: 1,
    borderRadius: BorderRadius.card,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  monthRow: { flexDirection: "row", alignItems: "center" },
  monthButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitle: { flex: 1, alignItems: "center" },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  week: { flexDirection: "row" },
  // The gap keeps weeks from overlapping by a rounded pixel: TalkBack would
  // then read two of them as one row.
  days: { marginBottom: 1 },
  weekday: { flex: 1, alignItems: "center", paddingVertical: Spacing.xs },
  cell: { flex: 1, minHeight: 45, alignItems: "center", gap: 2 },
  circle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { height: 9, justifyContent: "center" },
  off: { opacity: 0.55 },
  // As tall with a day picked as without: the calendar doesn't jump.
  peek: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 60,
    marginTop: Spacing.sm,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
  },
  peekStacked: { flexDirection: "column", alignItems: "stretch" },
  words: { flex: 1 },
});
