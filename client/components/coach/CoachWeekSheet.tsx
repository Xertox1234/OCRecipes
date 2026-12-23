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
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import Animated, {
  useAnimatedRef,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { Receipt, useKitHaptics } from "@/components/kit";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useToast } from "@/context/ToastContext";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useMoveMeal, type MealMove } from "@/hooks/useMoveMeal";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { MAX_FONT_SCALE_CONSTRAINED, Spacing } from "@/constants/theme";
import { useWeekPlanView } from "./blocks/useLivingCards";
import { stackCardRow } from "./blocks/write-cards/write-card-utils";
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
  onAdd,
  startAt,
}: {
  open: boolean;
  onClosed: () => void;
  /** Leaves the week to look for a meal for this day. */
  onAdd: (date: string) => void;
  /** The day to come back to after that. */
  startAt: string | null;
}) {
  const haptic = useKitHaptics();
  const { reducedMotion, screenReaderEnabled } = useAccessibility();
  // Nor at the text sizes that stack the days: one meal then fills the list.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const canDrag = !reducedMotion && !screenReaderEnabled && !stacked;
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [opened, setOpened] = useState(false);
  const onOpened = useCallback(() => setOpened(true), []);
  const toast = useToast();
  const position = useSharedValue(-1);
  const move = useMoveMeal({
    onMoved: (done) => {
      haptic("success");
      if (open) setNotice({ move: done, moved: true });
    },
    onFailed: (failed) => {
      haptic("error");
      // On its way out, or gone: a line in the week would not be read.
      if (!open || position.get() < -0.01)
        toast.error(`Couldn't move ${failed.name}. Try again.`);
      else setNotice({ move: failed, moved: false });
    },
  });

  // One meal at a time: a second quick tap does nothing.
  const pick = useCallback(
    (meal: FullWeekMeal, opener: Picked["opener"]) =>
      setPicked((now) => now ?? { meal, opener }),
    [],
  );
  const moveTo = (meal: FullWeekMeal, to: string) =>
    move.mutate({
      id: meal.id,
      name: meal.name,
      from: meal.date,
      to,
      back: false,
    });
  const weekClosed = () => {
    setNotice(null);
    // A meal tapped as the week went: its sheet goes too.
    setPicked(null);
    setOpened(false);
    onClosed();
  };

  return (
    <>
      <CoachHomeSheet
        title="This week"
        open={open}
        onClosed={weekClosed}
        onOpened={onOpened}
        position={position}
        covered={picked !== null}
        scrollRef={scrollRef}
        footer={
          <Footer
            notice={notice}
            picked={picked}
            onUndo={(undo) => move.mutate(undo)}
            moving={move.isPending}
            canDrag={canDrag}
          />
        }
      >
        <FullWeek
          onPick={pick}
          onDrop={moveTo}
          onAdd={onAdd}
          startAt={opened ? startAt : null}
          // One move at a time.
          canDrag={canDrag && !move.isPending}
          scrollRef={scrollRef}
        />
      </CoachHomeSheet>
      {/* After the week: Android back asks the last listener added first, so
          it closes this sheet and leaves the week. */}
      <MoveMealSheet
        meal={picked?.meal ?? null}
        busy={move.isPending}
        onMove={moveTo}
        onClosed={() => setPicked(null)}
      />
    </>
  );
}

/**
 * Stays in view under the days: how to move a meal, then how it went. It also
 * moves the screen reader, because gorhom puts a sheet's content on the screen
 * only after the effects of the component that gave it: an effect up there
 * would find the line missing and the week still hidden.
 */
function Footer({
  notice,
  picked,
  onUndo,
  moving,
  canDrag,
}: {
  notice: Notice | null;
  /** The meal whose sheet is open over the week. */
  picked: Picked | null;
  onUndo: (undo: MealMove) => void;
  /** A move is on its way: no Undo meanwhile. */
  moving: boolean;
  canDrag: boolean;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { meals, status } = useWeekPlanView(useLocalToday());

  // Once the small sheet has gone: to a new line, as a moved meal's card is
  // now under another day; with no news, back to the meal.
  const noticeRef = useRef<ViewInstance>(null);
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
      if (moving) return; // Its line is coming.
      focusForScreenReader(opener.current);
    }
    opener.current = null;
  }, [picked, notice, moving]);

  if (!notice && !(status === "live" && meals?.some((m) => !m.eaten))) {
    return <View style={{ height: insets.bottom }} />;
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
          {...receipt(notice, moving ? undefined : onUndo)}
        />
      ) : (
        <View style={styles.hint}>
          <ThemedText
            type="small"
            maxFontSizeMultiplier={MAX_FONT_SCALE_CONSTRAINED}
            style={{ color: theme.textSecondary }}
          >
            {canDrag
              ? "Hold a meal to drag it, or tap to pick a day"
              : "Tap a meal to move it"}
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
    undoLabel: move.back ? "Try again" : undefined,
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
