/**
 * The full week, opened from the week card (Coach v2 Phase 4, step 5): the
 * seven days, the small sheet that moves one meal, and the line that says how
 * the move went. Nothing here calls the Coach.
 */
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { Receipt, useKitHaptics } from "@/components/kit";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useMoveMeal, type MealMove } from "@/hooks/useMoveMeal";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { MAX_FONT_SCALE_CONSTRAINED, Spacing } from "@/constants/theme";
import { useWeekPlanView } from "./blocks/useLivingCards";
import { CoachHomeSheet } from "./CoachHomeSheet";
import FullWeek from "./FullWeek";
import { longWeekday, type FullWeekMeal } from "./full-week-utils";
import MoveMealSheet from "./MoveMealSheet";

interface Picked {
  meal: FullWeekMeal;
  opener: RefObject<ViewInstance | null>;
}
interface Notice {
  move: MealMove;
  moved: boolean;
}

export default function CoachWeekSheet({
  open,
  onClosed,
}: {
  open: boolean;
  onClosed: () => void;
}) {
  const haptic = useKitHaptics();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeRef = useRef<ViewInstance>(null);
  const move = useMoveMeal({
    onMoved: (done) => {
      haptic("success");
      setNotice({ move: done, moved: true });
    },
    onFailed: (failed) => {
      haptic("error");
      setNotice({ move: failed, moved: false });
    },
  });

  // One meal at a time: a second quick tap does nothing.
  const pick = useCallback(
    (meal: FullWeekMeal, opener: Picked["opener"]) =>
      setPicked((now) => now ?? { meal, opener }),
    [],
  );
  const weekClosed = () => {
    setNotice(null);
    onClosed();
  };

  // Where a screen reader goes once the small sheet has gone, after the render
  // that shows it the week again: to a new line, as a moved meal's card is
  // now under another day; with no news, back to the meal.
  const opener = useRef<Picked["opener"] | null>(null);
  const said = useRef<Notice | null>(null);
  useEffect(() => {
    if (picked) {
      opener.current = picked.opener;
      return;
    }
    if (notice !== said.current) {
      said.current = notice;
      if (notice) focusForScreenReader(noticeRef);
    } else if (opener.current) {
      focusForScreenReader(opener.current);
    }
    opener.current = null;
  }, [picked, notice]);

  return (
    <>
      <CoachHomeSheet
        title="This week"
        open={open}
        onClosed={weekClosed}
        covered={picked !== null}
        footer={
          <Footer
            notice={notice}
            noticeRef={noticeRef}
            onUndo={move.isPending ? undefined : (undo) => move.mutate(undo)}
          />
        }
      >
        <FullWeek onPick={pick} />
      </CoachHomeSheet>
      {/* After the week: Android back asks the last listener added first, so
          it closes this sheet and leaves the week. */}
      <MoveMealSheet
        meal={picked?.meal ?? null}
        busy={move.isPending}
        onMove={(meal, to) =>
          move.mutate({
            id: meal.id,
            name: meal.name,
            from: meal.date,
            to,
            back: false,
          })
        }
        onClosed={() => setPicked(null)}
      />
    </>
  );
}

/** Stays in view under the days: how to move a meal, then how it went. */
function Footer({
  notice,
  noticeRef,
  onUndo,
}: {
  notice: Notice | null;
  noticeRef: RefObject<ViewInstance | null>;
  /** Absent while a move is on its way. */
  onUndo: ((undo: MealMove) => void) | undefined;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { meals, status } = useWeekPlanView(useLocalToday());
  if (!notice && !(status === "live" && meals?.some((m) => !m.eaten))) {
    return null;
  }
  return (
    <View
      style={[
        styles.footer,
        { borderTopColor: theme.border, paddingBottom: insets.bottom },
      ]}
    >
      {notice ? (
        <Receipt
          // Settles in anew for each line.
          key={`${notice.move.id}-${notice.move.to}-${notice.moved}`}
          textRef={noticeRef}
          {...receipt(notice, onUndo)}
        />
      ) : (
        <View style={styles.hint}>
          <ThemedText
            type="small"
            maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
            style={{ color: theme.textSecondary }}
          >
            Tap a meal to move it
          </ThemedText>
        </View>
      )}
    </View>
  );
}

function receipt(
  { move, moved }: Notice,
  onUndo: ((undo: MealMove) => void) | undefined,
) {
  const said = moved ? "Moved" : "Didn't move";
  const action = move.back ? `${said} back` : said;
  // An undo that failed can be tried again; one that worked is the end of it.
  const undo =
    moved === move.back
      ? undefined
      : move.back
        ? move
        : { ...move, from: move.to, to: move.from, back: true };
  return {
    tone: moved ? ("done" as const) : ("info" as const),
    action: moved ? `${action} to ${longWeekday(move.to)}` : action,
    subject: move.name,
    onUndo: undo && onUndo ? () => onUndo(undo) : undefined,
  };
}

const styles = StyleSheet.create({
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.lg,
    minHeight: 44,
    justifyContent: "center",
  },
  hint: { alignItems: "center", paddingVertical: Spacing.sm },
});
