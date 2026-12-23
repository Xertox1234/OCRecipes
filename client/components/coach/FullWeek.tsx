/**
 * The full week (Coach v2 Phase 4, step 5): today and the next six days, each
 * with all its meals. The week card opens it; it never calls the Coach.
 */
import React, {
  useEffect,
  useEffectEvent,
  useRef,
  type RefObject,
} from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ViewInstance,
} from "react-native";
import Animated, { scrollTo, useAnimatedRef } from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";
import { GestureDetector } from "react-native-gesture-handler";

import { FallbackImage } from "@/components/FallbackImage";
import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard } from "@/components/kit";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useFamilyContext } from "@/hooks/useFamily";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { resolveImageUrl } from "@/lib/query-client";
import {
  BorderRadius,
  FontFamily,
  LINK_TEXT_TINT_OPACITY,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { useSayFailed, useWeekPlanView } from "./blocks/useLivingCards";
import { stackCardRow } from "./blocks/write-cards/write-card-utils";
import {
  fullWeekDays,
  longWeekday,
  weekRange,
  type FullWeekDay,
  type FullWeekMeal,
} from "./full-week-utils";
import {
  useMealDrag,
  useWeekDrag,
  type OnDrop,
  type WeekDrag,
  type WeekScrollRef,
} from "./useMealDrag";

const FAILED = "Your plan didn't load.";

type OnPick = (
  meal: FullWeekMeal,
  opener: RefObject<ViewInstance | null>,
) => void;

export default function FullWeek({
  onPick,
  onDrop,
  onAdd,
  startAt,
  canDrag,
  scrollRef,
}: {
  onPick: OnPick;
  onDrop: OnDrop;
  /** Looks for a meal for an empty day. */
  onAdd: (date: string) => void;
  /** The day someone came back to, once the sheet can scroll there. */
  startAt: string | null;
  canDrag: boolean;
  /** The list this week is in, which a drag scrolls. */
  scrollRef: WeekScrollRef;
}) {
  const weekRef = useAnimatedRef<Animated.View>();
  const drag = useWeekDrag(weekRef, scrollRef, onDrop);
  const today = useLocalToday();
  const { profiles } = useFamilyContext();
  const { meals, status, failed, retry } = useWeekPlanView(today);
  useSayFailed(status, FAILED);
  const { reducedMotion } = useAccessibility();
  const { rows } = drag;
  const goTo = useEffectEvent((date: string) => {
    scheduleOnUI(() => {
      "worklet";
      const day = rows.get().find((row) => row?.date === date);
      if (day) scrollTo(scrollRef, 0, day.top, !reducedMotion);
    });
  });
  useEffect(() => {
    if (startAt) goTo(startAt);
  }, [startAt]);

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!meals) {
    return status === "failed" ? (
      <View style={styles.week}>
        <KitText>{FAILED}</KitText>
        {tryAgain}
      </View>
    ) : (
      <SkeletonCard label="Loading your plan" lines={6} />
    );
  }

  return (
    <Animated.View ref={weekRef} style={styles.week}>
      <KitText variant="secondary">{weekRange(today)}</KitText>
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      {tryAgain}
      {fullWeekDays(meals, today, profiles).map((day, i) => (
        <Day
          key={day.date}
          day={day}
          // Only on a plan known to be current: the meal may be gone.
          onPick={status === "live" ? onPick : undefined}
          onAdd={status === "live" ? onAdd : undefined}
          startHere={day.date === startAt}
          onLayout={(e) => drag.layOutDay(i, day.date, e)}
          drag={drag}
          canDrag={canDrag}
        />
      ))}
    </Animated.View>
  );
}

function Day({
  day,
  onPick,
  onAdd,
  startHere,
  onLayout,
  drag,
  canDrag,
}: {
  day: FullWeekDay;
  onPick?: OnPick;
  onAdd?: (date: string) => void;
  startHere: boolean;
  onLayout: (e: LayoutChangeEvent) => void;
  drag: WeekDrag;
  canDrag: boolean;
}) {
  const { theme } = useTheme();
  // Beside the date at the accessibility text sizes, a name would be one
  // letter wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const color = day.isToday ? theme.link : undefined;
  const under = drag.target === day.date;
  const dateRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (startHere) focusForScreenReader(dateRef);
  }, [startHere]);
  return (
    <View onLayout={onLayout} style={[styles.day, stacked && styles.stacked]}>
      {under ? (
        // Laid over the day, so nothing moves under the finger.
        <View
          style={[
            styles.target,
            {
              borderColor: theme.link,
              backgroundColor: withOpacity(theme.link, LINK_TEXT_TINT_OPACITY),
            },
          ]}
        />
      ) : null}
      <View
        ref={dateRef}
        accessible
        accessibilityRole="header"
        accessibilityLabel={day.spoken}
        style={stacked ? styles.dateStacked : styles.date}
      >
        <ThemedText
          type="small"
          style={{ color: color ?? theme.textSecondary }}
        >
          {day.weekday}
        </ThemedText>
        <ThemedText type="h3" style={color ? { color } : undefined}>
          {day.day}
        </ThemedText>
      </View>
      {day.meals.length > 0 ? (
        // Keyed: a row that was a column until the text size changed kept the
        // column's widths and ran off the screen.
        <View
          key={stacked ? "column" : "row"}
          style={[styles.meals, stacked && styles.stacked]}
        >
          {day.meals.map((meal) => (
            <Meal
              key={meal.id}
              meal={meal}
              stacked={stacked}
              onPick={meal.eaten ? undefined : onPick}
              drag={drag}
              canDrag={canDrag}
            />
          ))}
        </View>
      ) : (
        <Pressable
          disabled={!onAdd}
          onPress={() => onAdd?.(day.date)}
          // Only words while the plan may be out of date.
          accessible={!!onAdd}
          accessibilityRole={onAdd ? "button" : undefined}
          accessibilityLabel={
            onAdd
              ? `Add a meal, ${longWeekday(day.date)}, nothing planned`
              : undefined
          }
          accessibilityHint={onAdd ? "Opens recipes" : undefined}
          style={({ pressed }) => [
            styles.empty,
            { borderColor: theme.border },
            // Beside the card held over it, not under it.
            under && styles.emptyUnder,
            pressed && styles.pressed,
          ]}
        >
          {under ? (
            <ThemedText
              type="small"
              style={[styles.strong, { color: theme.link }]}
            >
              Drop on {longWeekday(day.date)}
            </ThemedText>
          ) : onAdd ? (
            <ThemedText
              type="small"
              style={[styles.strong, { color: theme.link }]}
            >
              Add a meal
            </ThemedText>
          ) : (
            <KitText variant="secondary">Nothing planned</KitText>
          )}
        </Pressable>
      )}
    </View>
  );
}

function Meal({
  meal,
  stacked,
  onPick,
  drag,
  canDrag,
}: {
  meal: FullWeekMeal;
  stacked: boolean;
  /** Absent for a meal that cannot move. */
  onPick?: OnPick;
  drag: WeekDrag;
  canDrag: boolean;
}) {
  const { pan, style, onPressIn, isTap } = useMealDrag(
    meal,
    drag,
    canDrag && !!onPick,
  );
  const ref = useRef<ViewInstance>(null);
  const { theme } = useTheme();
  const uri = resolveImageUrl(meal.imageUrl);
  const place = [styles.meal, stacked && styles.mealStacked];
  const box = [styles.box, { backgroundColor: theme.surface }];
  const content = (
    <>
      {uri ? (
        <FallbackImage
          source={{ uri }}
          style={styles.picture}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      <View style={styles.words}>
        <ThemedText
          type="small"
          numberOfLines={stacked ? undefined : 2}
          style={styles.strong}
        >
          {meal.name}
        </ThemedText>
        <KitText variant="caption">{meal.detail}</KitText>
        {meal.note ? <KitText variant="caption">{meal.note}</KitText> : null}
      </View>
    </>
  );
  return onPick ? (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          place,
          styles.shadow,
          // Solid, for the shadow.
          { backgroundColor: theme.surface },
          style,
        ]}
      >
        <Pressable
          ref={ref}
          onPressIn={onPressIn}
          onPress={() => {
            if (isTap()) onPick(meal, ref);
          }}
          accessibilityRole="button"
          accessibilityLabel={meal.spoken}
          accessibilityHint="Moves it to another day"
          style={({ pressed }) => [box, pressed && styles.pressed]}
        >
          {content}
        </Pressable>
      </Animated.View>
    </GestureDetector>
  ) : (
    <View accessible accessibilityLabel={meal.spoken} style={[place, box]}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { gap: Spacing.md },
  day: { flexDirection: "row", gap: Spacing.sm },
  stacked: { flexDirection: "column" },
  date: { width: 48 },
  dateStacked: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.sm,
  },
  meals: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  // Two beside each other, a third below them.
  meal: {
    flexGrow: 1,
    flexBasis: "45%",
  },
  // Grows to the height of the meal beside it.
  box: { flexGrow: 1, borderRadius: BorderRadius.sm, overflow: "hidden" },
  shadow: {
    borderRadius: BorderRadius.sm,
    shadowColor: "#000", // hardcoded
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
  },
  target: {
    position: "absolute",
    top: -Spacing.xs,
    bottom: -Spacing.xs,
    left: -Spacing.sm,
    right: -Spacing.sm,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: BorderRadius.sm,
  },
  mealStacked: { flexBasis: "auto" },
  // Stretched by the card. With `width: "100%"` it stayed blank when the days
  // stack (seen on iOS).
  picture: { height: 56 },
  pressed: { opacity: 0.7 },
  words: { padding: Spacing.sm },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  emptyUnder: { alignItems: "flex-start", borderColor: "transparent" },
  empty: {
    paddingHorizontal: Spacing.sm,
    flex: 1,
    minHeight: 64,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
