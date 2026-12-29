/**
 * The Coach's week of calories: one row with the average and seven small
 * bars, which opens to this week and to two weeks. Kept current: the week is
 * one read, kept with the day summaries, so a log anywhere in the app (each
 * one refreshes those) shows here too. The block's snapshot stands in until it
 * loads, or when it can't. Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 12.
 */
import React, { useContext, useMemo, useState } from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";

import {
  Chart,
  ExpandCard,
  KitText,
  Stack,
  type ChartPoint,
  type ExpandCardPart,
} from "@/components/kit";
import { chartGeometry } from "@/components/kit/chart-utils";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { useTwoWeeks } from "@/hooks/useWeekCalories";
import type { WeekProgressBlock } from "@shared/schemas/coach-blocks";
import { CardPressContext } from "../card-press-context";
import { sayAsOfReply } from "./living-caption-utils";
import { useWeekProgress } from "./useLivingCards";
import {
  averageLine,
  datesTo,
  dayPoints,
  liveTwoWeeks,
  weekHead,
  weekTitle,
} from "./week-progress-utils";

interface Props {
  block: WeekProgressBlock;
  /** On the newest reply: it arrives as one row. */
  newest?: boolean;
  cardKey?: string;
  rowRef?: React.Ref<ViewInstance>;
  /** The local day of the reply. */
  saidOn?: string;
}

const TWO_WEEKS = "two-weeks";
const NOT_TODAY = "Averages leave out today.";

export default function WeekProgress({
  block,
  newest = false,
  cardKey,
  rowRef,
  saidOn,
}: Props) {
  const { endDate } = block;
  const onPressed = useContext(CardPressContext);
  const { today, dates, calories, goal, proteinGoal, live, failed } =
    useWeekProgress(block);
  const [wanted, setWanted] = useState(false);
  const two = useTwoWeeks(endDate, wanted);
  const twoDates = useMemo(() => datesTo(endDate, 14), [endDate]);

  const head = weekHead(calories, dates, today);
  const points = dayPoints(calories, dates, today);
  const endsToday = endDate === today;

  const both = liveTwoWeeks(two.data, two.isError, endDate);
  // Offline, the first read waits: not a load to watch.
  const waits = two.isPending && two.fetchStatus === "paused";
  const twoWeeks: ExpandCardPart = {
    id: TWO_WEEKS,
    title: "Two weeks",
    state: both
      ? "ready"
      : two.isFetching || (two.isPending && !waits)
        ? "loading"
        : "failed",
    onRetry: () => void two.refetch(),
    content: both ? (
      <>
        <Days
          label="Calories"
          points={dayPoints(both.calories, twoDates, today)}
          goal={goal}
          unit="cal"
          spokenUnit="calories"
          average={averageLine(both.calories, twoDates, today, "cal")}
        />
        <Days
          label="Protein"
          points={dayPoints(both.protein, twoDates, today, both.calories)}
          goal={proteinGoal}
          unit="g"
          spokenUnit="grams"
          average={averageLine(
            both.protein,
            twoDates,
            today,
            "g",
            both.calories,
          )}
        />
        {endsToday ? <KitText variant="caption">{NOT_TODAY}</KitText> : null}
      </>
    ) : null,
  };

  const caption =
    !live && (failed || (saidOn !== undefined && sayAsOfReply(saidOn, today)))
      ? "As of the Coach's reply"
      : null;

  return (
    <View testID="week-progress">
      <ExpandCard
        title={head.title}
        detail={head.detail}
        spoken={head.spoken}
        picture={<SmallBars points={points} />}
        parts={[
          {
            id: "week",
            title: weekTitle(endDate, today),
            content: (
              <Stack gap="xs">
                <Chart
                  label="Calories"
                  points={points}
                  goal={goal}
                  unit="cal"
                  spokenUnit="calories"
                />
                {endsToday ? (
                  <KitText variant="caption">{NOT_TODAY}</KitText>
                ) : null}
              </Stack>
            ),
          },
          twoWeeks,
        ]}
        cardKey={cardKey}
        start={newest ? "row" : "headings"}
        rowRef={rowRef}
        onOpenChange={onPressed ?? undefined}
        onPartOpen={(id) => {
          if (id === TWO_WEEKS) setWanted(true);
        }}
        aboveActions={
          caption ? <KitText variant="caption">{caption}</KitText> : null
        }
      />
    </View>
  );
}

/** A chart too long for a number on each bar, with its average under it. */
function Days({
  average,
  ...chart
}: React.ComponentProps<typeof Chart> & { average: string | null }) {
  return (
    <View style={styles.days}>
      <Stack gap="xs">
        <Chart {...chart} />
        {average ? <KitText variant="secondary">{average}</KitText> : null}
      </Stack>
    </View>
  );
}

const BARS_HEIGHT = 36;

/** The week as a picture; the row says its average. */
function SmallBars({ points }: { points: ChartPoint[] }) {
  const { theme } = useTheme();
  const { bars } = chartGeometry(points, null, BARS_HEIGHT);
  return (
    <View style={styles.bars}>
      {bars.map((height, i) => (
        <View
          key={i}
          testID="small-bar"
          style={[
            styles.bar,
            height === null
              ? { height: 2, backgroundColor: theme.controlOff }
              : { height, backgroundColor: theme.control },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  days: { paddingBottom: Spacing.md },
  bars: {
    width: 52,
    height: BARS_HEIGHT,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  bar: { width: 5, minHeight: 2, borderRadius: 2 },
});
