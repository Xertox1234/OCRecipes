/**
 * The Coach's day log (Coach v2 Phase 4, step 3): calories against the goal,
 * the macros, the day's meals, and the meals planned but not eaten. The new
 * Coach home draws it for a `day_log` block, whose saved numbers stand in
 * until the live ones load; without them it shows a loading or failed state.
 * "Log it" and "Undo" go straight to the server and never call the Coach.
 */
import React from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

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
import { useDayLogView, useSayFailed } from "./useLivingCards";
import { stackCardRow } from "./write-cards/write-card-utils";

const FAILED = "Your day didn't load.";

interface Props {
  /** The local day, `YYYY-MM-DD`. */
  date: string;
  /** The numbers saved with the Coach's reply. */
  snapshot?: DayLogBlock["snapshot"];
  /** May log and undo; even then only on today's card. */
  canAct?: boolean;
  /** "Log it" was tapped. */
  onLog?: () => void;
}

export default function DayLog({
  date,
  snapshot,
  canAct = false,
  onLog,
}: Props) {
  const { theme } = useTheme();
  const today = useLocalToday();
  const haptic = useKitHaptics();
  // Side by side at the accessibility text sizes, the amount and the button
  // left the meal's name one letter wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const toast = useToast();
  const { title, day, status, failed, retry } = useDayLogView(date, snapshot);
  useSayFailed(status, FAILED);
  const rows = day
    ? dayLogRows(day.items, day.planned, canAct && date === today)
    : [];
  const sayFailed = (verb: string) => (id: number) => {
    const name = rows.find((row) => row.planItemId === id)?.name;
    haptic("error");
    toast.error(`Couldn't ${verb} ${name ?? "the meal"}. Try again.`);
  };
  const log = useConfirmMealPlanItem({ onError: sayFailed("log") });
  const undo = useUndoConfirmMealPlanItem({ onError: sayFailed("undo") });
  // Only on numbers known to be current: the row may be done already.
  const disabled = status !== "live" || log.isPending || undo.isPending;
  const card = [styles.card, coachCardSurface(theme)];

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onSecondary onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!day) {
    return status === "failed" ? (
      <View style={card}>
        <KitText>{FAILED}</KitText>
        {tryAgain}
      </View>
    ) : (
      <SkeletonCard label="Loading your day" tiles lines={3} />
    );
  }

  const head = dayLogHead(day.totals, day.goals);

  const act = (row: DayLogRow, id: number) => {
    const logging = row.action === "log";
    if (logging) onLog?.();
    (logging ? log : undo).mutate(id, {
      onSuccess: () => {
        haptic("success");
        AccessibilityInfo.announceForAccessibility(
          logging ? `Logged ${row.name}` : `${row.name} is planned again`,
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

      <View
        style={[styles.macros, stacked && styles.stacked]}
        testID="day-log-macros"
      >
        {head.macros.map(({ key, ...macro }) => (
          <View key={key} style={[styles.macro, !stacked && styles.share]}>
            <Stat {...macro} accent={key} tile />
          </View>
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
                stacked && styles.stacked,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.border,
                },
              ]}
            >
              <View
                accessible
                accessibilityLabel={row.spoken}
                style={stacked ? undefined : styles.meal}
              >
                <View style={stacked ? undefined : styles.share}>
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
              <RowAction row={row} disabled={disabled} onPress={act} />
            </View>
          ))}
        </View>
      )}

      {status === "reply" ? (
        <KitText variant="caption">{"As of the Coach's reply"}</KitText>
      ) : null}
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      {tryAgain}
    </View>
  );
}

function RowAction({
  row,
  disabled,
  onPress,
}: {
  row: DayLogRow;
  disabled: boolean;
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
      haptic="confirm"
      disabled={disabled}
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
  // A row of its own, so the tile's `flex: 1` fills the width, not the height.
  macro: { flexDirection: "row" },
  share: { flex: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch" },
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
});
