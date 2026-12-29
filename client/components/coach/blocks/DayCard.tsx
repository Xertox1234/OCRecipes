/**
 * The Coach's day: one row with the calories left, which opens to what was
 * eaten, what is planned and the macros. The new Coach home draws it for a
 * `day_log` block, whose saved numbers stand in until the live ones load. The
 * whole day on a page of its own is `DayLog`. Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 10.
 */
import React, { useContext, useState } from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import {
  Button,
  ExpandCard,
  KitText,
  Ring,
  RollingNumber,
  SkeletonCard,
  type ExpandCardPart,
} from "@/components/kit";
import { useLocalToday } from "@/hooks/useLocalToday";
import { FontFamily, Spacing } from "@/constants/theme";
import { CardPressContext } from "../card-press-context";
import { dayCardHead, dayLogHead, partRows } from "./day-log-utils";
import { DayMacros, DayMeal } from "./DayMeals";
import { sayAsOfReply } from "./living-caption-utils";
import { DAY_FAILED, useDayMeals, type DayMealsOptions } from "./useDayMeals";

interface Props extends DayMealsOptions {
  cardKey?: string;
  rowRef?: React.Ref<ViewInstance>;
  /** The local day of the reply. */
  saidOn?: string;
}

/** What each part held when a meal in it was last logged or undone. */
type Held = Record<"eaten" | "planned", string[]>;

export default function DayCard({ cardKey, rowRef, saidOn, ...day }: Props) {
  const { canAct = false } = day;
  const today = useLocalToday();
  const onPressed = useContext(CardPressContext);
  const view = useDayMeals(day);
  const [held, setHeld] = useState<Held>({ eaten: [], planned: [] });

  const tryAgain = view.failed ? (
    <View style={styles.start}>
      <Button variant="outline" size="compact" onPress={view.retry}>
        Try again
      </Button>
    </View>
  ) : null;

  if (!view.day) {
    return view.status === "failed" ? (
      <ExpandCard
        title={DAY_FAILED}
        parts={[]}
        rowRef={rowRef}
        actions={tryAgain}
      />
    ) : (
      <SkeletonCard label="Loading your day" lines={3} />
    );
  }

  const { totals, goals, items, planned } = view.day;
  const head = dayCardHead(totals, goals, view.title, view.isToday);

  const part = (
    side: keyof Held,
    title: string,
    count: string,
    none?: React.ReactNode,
  ): ExpandCardPart | null => {
    const rows = partRows(view.rows, side === "eaten", held[side]);
    if (rows.length === 0 && !none) return null;
    return {
      id: side,
      title,
      count,
      content: (
        <>
          {rows.length === 0 ? none : null}
          {rows.map((row) => (
            <DayMeal
              key={row.key}
              row={row}
              disabled={view.disabled}
              onPress={(pressed, id) => {
                // The meal changes sides: here it keeps its place, and its
                // button a screen reader's focus.
                const keys = rows.map(({ key }) => key);
                setHeld((now) => ({ ...now, [side]: keys }));
                view.act(pressed, id);
              }}
            />
          ))}
        </>
      ),
    };
  };
  const parts = [
    part(
      "eaten",
      "Eaten",
      String(items.length),
      <KitText variant="secondary">Nothing logged yet.</KitText>,
    ),
    part(
      "planned",
      "Planned",
      planned.length > 0 ? String(planned.length) : "All eaten",
    ),
    {
      id: "macros",
      title: "Protein, carbs and fat",
      content: <DayMacros macros={dayLogHead(totals, goals).macros} />,
    },
  ].filter((p) => p !== null);

  const caption =
    view.status === "stale"
      ? "This may be out of date."
      : view.status === "reply" &&
          (view.failed || (saidOn !== undefined && sayAsOfReply(saidOn, today)))
        ? "As of the Coach's reply"
        : null;

  return (
    <View testID="day-card">
      <ExpandCard
        title={
          // The row says it whole.
          <View
            style={styles.amount}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <RollingNumber value={head.value} strong />
            <ThemedText style={styles.strong}>{head.word}</ThemedText>
          </View>
        }
        detail={head.detail}
        spoken={head.spoken}
        picture={
          goals.calories > 0 ? (
            <Ring
              label="Calories"
              value={totals.calories}
              goal={goals.calories}
              unit="cal"
              size={52}
              bare
            />
          ) : null
        }
        parts={parts}
        cardKey={cardKey}
        start={canAct ? "row" : "headings"}
        rowRef={rowRef}
        onOpenChange={onPressed ?? undefined}
        aboveActions={
          caption ? <KitText variant="caption">{caption}</KitText> : null
        }
        actions={tryAgain}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  start: { alignItems: "flex-start" },
  amount: { flexDirection: "row", gap: Spacing.xs },
  strong: { fontFamily: FontFamily.semiBold },
});
