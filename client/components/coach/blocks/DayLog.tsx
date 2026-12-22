/**
 * The Coach's day log (Coach v2 Phase 4, step 3): calories against the goal,
 * the macros, the day's meals, and the meals planned but not eaten. The new
 * Coach home draws it for a `day_log` block, whose saved numbers stand in
 * until the live ones load; without them it shows a loading or failed state.
 * "Log it" and "Undo" go straight to the server and never call the Coach.
 */
import React from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, SkeletonCard, Stat } from "@/components/kit";
import { useKitHaptics } from "@/components/kit/useKitHaptics";
import { useToast } from "@/context/ToastContext";
import { useLocalToday } from "@/hooks/useLocalToday";
import {
  useConfirmMealPlanItem,
  useUndoConfirmMealPlanItem,
} from "@/hooks/useMealPlan";
import { useTheme } from "@/hooks/useTheme";
import { FontFamily, Spacing } from "@/constants/theme";
import type { DayLogBlock } from "@shared/schemas/coach-blocks";
import { coachCardSurface } from "./coach-card-style";
import { dayLogHead, dayLogRows, type DayLogRow } from "./day-log-utils";
import { useDayLogView } from "./useLivingCards";

interface Props {
  /** The local day, `YYYY-MM-DD`. */
  date: string;
  /** The numbers saved with the Coach's reply. */
  snapshot?: DayLogBlock["snapshot"];
  /** May log and undo; even then only on today's card. */
  canAct?: boolean;
}

export default function DayLog({ date, snapshot, canAct = false }: Props) {
  const { theme } = useTheme();
  const today = useLocalToday();
  const haptic = useKitHaptics();
  const toast = useToast();
  const { title, day, status, retry } = useDayLogView(date, snapshot);
  const log = useConfirmMealPlanItem();
  const undo = useUndoConfirmMealPlanItem();
  const busy = log.isPending || undo.isPending;
  const card = [styles.card, coachCardSurface(theme)];

  if (!day) {
    return status === "failed" ? (
      <View style={card}>
        <KitText>{"Your day didn't load."}</KitText>
        <Button variant="outline" size="compact" onSecondary onPress={retry}>
          Try again
        </Button>
      </View>
    ) : (
      <SkeletonCard label="Loading your day" tiles lines={3} />
    );
  }

  const head = dayLogHead(day.totals, day.goals);
  const rows = dayLogRows(day.items, day.planned, canAct && date === today);

  const act = (row: DayLogRow, id: number) => {
    const logging = row.action === "log";
    haptic("confirm");
    (logging ? log : undo).mutate(id, {
      onSuccess: () => {
        haptic("success");
        AccessibilityInfo.announceForAccessibility(
          logging ? `Logged ${row.name}` : `${row.name} is planned again`,
        );
      },
      onError: () => {
        haptic("error");
        toast.error(
          `Couldn't ${logging ? "log" : "undo"} ${row.name}. Try again.`,
        );
      },
    });
  };

  return (
    <View style={card} testID="day-log">
      <View
        accessible
        accessibilityLabel={`${title}. ${head.spoken}`}
        style={styles.head}
      >
        <KitText variant="secondary">{title}</KitText>
        <View style={styles.calories}>
          <View style={styles.amount}>
            <ThemedText type="h2">{head.calories}</ThemedText>
            <ThemedText style={styles.strong}>cal</ThemedText>
          </View>
          {head.goal ? (
            <KitText variant="secondary">{head.goal}</KitText>
          ) : null}
        </View>
        {head.goal ? (
          <View style={[styles.track, { backgroundColor: theme.border }]}>
            <View
              style={[
                styles.fill,
                {
                  width: `${head.fraction * 100}%`,
                  backgroundColor: theme.success,
                },
              ]}
            />
          </View>
        ) : null}
      </View>

      <View style={styles.macros}>
        {head.macros.map(({ key, ...macro }) => (
          <Stat key={key} {...macro} accent={key} tile />
        ))}
      </View>

      {rows.length === 0 ? (
        <KitText variant="secondary">Nothing logged yet.</KitText>
      ) : (
        <View>
          {rows.map((row, i) => (
            <View
              key={row.key}
              style={[
                styles.row,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.border,
                },
              ]}
            >
              <View
                accessible
                accessibilityLabel={row.spoken}
                style={styles.meal}
              >
                <View style={styles.mealText}>
                  {row.caption ? (
                    <KitText variant="caption">{row.caption}</KitText>
                  ) : null}
                  <ThemedText type="small" style={styles.strong}>
                    {row.name}
                  </ThemedText>
                </View>
                {row.calories ? (
                  <ThemedText type="small" style={styles.strong}>
                    {row.calories}
                  </ThemedText>
                ) : null}
              </View>
              <RowAction row={row} busy={busy} onPress={act} />
            </View>
          ))}
        </View>
      )}

      {status === "reply" ? (
        <KitText variant="caption">{"As of the Coach's reply"}</KitText>
      ) : null}
    </View>
  );
}

function RowAction({
  row,
  busy,
  onPress,
}: {
  row: DayLogRow;
  busy: boolean;
  onPress: (row: DayLogRow, id: number) => void;
}) {
  const id = row.planItemId;
  if (row.action === null || id === null) return null;
  const logging = row.action === "log";
  return (
    <Button
      variant={logging ? "outline" : "ghost"}
      size="compact"
      onSecondary
      disabled={busy}
      onPress={() => onPress(row, id)}
      accessibilityLabel={
        logging ? `Log ${row.name}` : `Undo logging ${row.name}`
      }
    >
      {logging ? "Log it" : "Undo"}
    </Button>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.lg, gap: Spacing.md, marginTop: Spacing.sm },
  head: { gap: Spacing.xs },
  calories: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: Spacing.sm,
  },
  amount: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.xs,
  },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
  macros: { flexDirection: "row", gap: Spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 56,
    paddingVertical: Spacing.xs,
  },
  meal: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  mealText: { flex: 1 },
});
