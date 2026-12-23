/**
 * The full week (Coach v2 Phase 4, step 5): today and the next six days, each
 * with all its meals. The week card opens it; it never calls the Coach.
 */
import React, { useRef, type RefObject } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";

import { FallbackImage } from "@/components/FallbackImage";
import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard } from "@/components/kit";
import { useFamilyContext } from "@/hooks/useFamily";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useTheme } from "@/hooks/useTheme";
import { resolveImageUrl } from "@/lib/query-client";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { useSayFailed, useWeekPlanView } from "./blocks/useLivingCards";
import { stackCardRow } from "./blocks/write-cards/write-card-utils";
import {
  fullWeekDays,
  weekRange,
  type FullWeekDay,
  type FullWeekMeal,
} from "./full-week-utils";

const FAILED = "Your plan didn't load.";

type OnPick = (
  meal: FullWeekMeal,
  opener: RefObject<ViewInstance | null>,
) => void;

export default function FullWeek({ onPick }: { onPick: OnPick }) {
  const today = useLocalToday();
  const { profiles } = useFamilyContext();
  const { meals, status, failed, retry } = useWeekPlanView(today);
  useSayFailed(status, FAILED);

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
    <View style={styles.week}>
      <KitText variant="secondary">{weekRange(today)}</KitText>
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      {tryAgain}
      {fullWeekDays(meals, today, profiles).map((day) => (
        <Day
          key={day.date}
          day={day}
          // Only on a plan known to be current: the meal may be gone.
          onPick={status === "live" ? onPick : undefined}
        />
      ))}
    </View>
  );
}

function Day({ day, onPick }: { day: FullWeekDay; onPick?: OnPick }) {
  const { theme } = useTheme();
  // Beside the date at the accessibility text sizes, a name would be one
  // letter wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const color = day.isToday ? theme.link : undefined;
  return (
    <View style={[styles.day, stacked && styles.stacked]}>
      <View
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
            />
          ))}
        </View>
      ) : (
        <View style={[styles.empty, { borderColor: theme.border }]}>
          <KitText variant="secondary">Nothing planned</KitText>
        </View>
      )}
    </View>
  );
}

function Meal({
  meal,
  stacked,
  onPick,
}: {
  meal: FullWeekMeal;
  stacked: boolean;
  /** Absent for a meal that cannot move. */
  onPick?: OnPick;
}) {
  const ref = useRef<ViewInstance>(null);
  const { theme } = useTheme();
  const uri = resolveImageUrl(meal.imageUrl);
  const box = [
    styles.meal,
    stacked && styles.mealStacked,
    { backgroundColor: theme.surface },
  ];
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
    <Pressable
      ref={ref}
      onPress={() => onPick(meal, ref)}
      accessibilityRole="button"
      accessibilityLabel={meal.spoken}
      accessibilityHint="Moves it to another day"
      style={({ pressed }) => [box, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={meal.spoken} style={box}>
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
    borderRadius: BorderRadius.sm,
    overflow: "hidden",
  },
  mealStacked: { flexBasis: "auto" },
  // Stretched by the card. With `width: "100%"` it stayed blank when the days
  // stack (seen on iOS).
  picture: { height: 56 },
  pressed: { opacity: 0.7 },
  words: { padding: Spacing.sm },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  empty: {
    flex: 1,
    minHeight: 64,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: BorderRadius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
