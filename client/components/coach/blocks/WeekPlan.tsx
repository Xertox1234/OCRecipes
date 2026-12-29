/**
 * The Coach's week plan: one row with how much is planned, which opens to a
 * heading for each day with a meal. The new Coach home draws it for a
 * `week_plan` block, whose saved meals stand in until the live plan loads.
 * The live plan is always the seven days from today, as in the full week, so
 * an old card opened again shows the meals coming up now. Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 9.
 */
import React, { useContext, useEffect, useEffectEvent, useRef } from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";

import { FallbackImage } from "@/components/FallbackImage";
import { ThemedText } from "@/components/ThemedText";
import {
  Button,
  ExpandCard,
  KitText,
  PicturePile,
  Receipt,
  Row,
  SkeletonCard,
  Stack,
} from "@/components/kit";
import { useLocalToday } from "@/hooks/useLocalToday";
import { itemCount, type WeekShopping } from "@/hooks/useShopForWeek";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { resolveImageUrl } from "@/lib/query-client";
import { FontFamily, Spacing } from "@/constants/theme";
import type { WeekPlanBlock } from "@shared/schemas/coach-blocks";
import { CardPressContext } from "../card-press-context";
import { OpenWeekContext } from "../open-week-context";
import { ShopWeekContext } from "../shop-week-context";
import { sayAsOfReply } from "./living-caption-utils";
import { useSayFailed, useWeekPlanView } from "./useLivingCards";
import {
  shoppingKey,
  weekCardDays,
  type WeekCardMeal,
} from "./week-plan-utils";
import { stackCardRow } from "./write-cards/write-card-utils";

const FAILED = "Your plan didn't load.";
const NONE = "No meals coming up.";

interface Props {
  /** The meals saved with the Coach's reply. */
  snapshot?: WeekPlanBlock["snapshot"];
  /** On the newest reply; an older one is drawn once it was opened. */
  live?: boolean;
  cardKey?: string;
  rowRef?: React.Ref<ViewInstance>;
  /** The local day of the reply. */
  saidOn?: string;
}

export default function WeekPlan({
  snapshot,
  live: newest = true,
  cardKey,
  rowRef,
  saidOn,
}: Props) {
  const today = useLocalToday();
  const { meals, status, failed, retry } = useWeekPlanView(today, snapshot);
  useSayFailed(status, FAILED);
  const openWeek = useContext(OpenWeekContext);
  const openRef = useRef<ViewInstance>(null);
  const shopping = useContext(ShopWeekContext);
  const listRef = useRef<ViewInstance>(null);
  const onPressed = useContext(CardPressContext);

  // The list's line comes up above the buttons, and could push them behind
  // the message line: only the card that made the list asks to be shown, and
  // not once the user has scrolled it away.
  const lineRef = useRef<ViewInstance>(null);
  /** The list there was when "Shop for it" was pressed here. */
  const pressedAt = useRef<{ list: number | null } | null>(null);
  const listId = shopping?.list?.id ?? null;
  const making = !!shopping?.making;
  const { height } = useWindowDimensions();
  const showLine = useEffectEvent(() => {
    const line = lineRef.current;
    if (!line) return;
    const { top } = line.getBoundingClientRect();
    if (top >= 0 && top < height) onPressed?.(line, line);
  });
  useEffect(() => {
    if (!pressedAt.current) return;
    if (listId !== null && listId !== pressedAt.current.list) {
      showLine();
    } else if (making) return;
    pressedAt.current = null;
  }, [listId, making]);

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!meals) {
    return status === "failed" ? (
      <ExpandCard
        title={FAILED}
        parts={[]}
        rowRef={rowRef}
        actions={tryAgain}
      />
    ) : (
      <SkeletonCard label="Loading your plan" lines={3} />
    );
  }

  const { days, summary, pictures } = weekCardDays(meals, today);
  const planned = shoppingKey(meals);
  // Not `days`: the card leaves out meals for one family member.
  const toCook = meals.some((meal) => !meal.eaten);
  const made = shopping?.list;
  const listStands = !!made && !made.undone && made.meals === planned;
  const canShop = shopping && (listStands || (toCook && status === "live"));
  const caption =
    status === "stale"
      ? "This may be out of date."
      : status === "reply" &&
          (failed || (saidOn !== undefined && sayAsOfReply(saidOn, today)))
        ? "As of the Coach's reply"
        : null;

  return (
    <View testID="week-plan">
      <ExpandCard
        title={summary ? "Coming up" : NONE}
        detail={summary ?? undefined}
        picture={pictures.length > 0 ? <PicturePile uris={pictures} /> : null}
        parts={days.map((day) => ({
          id: day.date,
          title: day.title,
          count: day.count,
          content: (
            <>
              {day.meals.map((meal) => (
                <Meal key={meal.id} meal={meal} />
              ))}
            </>
          ),
        }))}
        cardKey={cardKey}
        start={newest ? "row" : "headings"}
        rowRef={rowRef}
        onOpenChange={onPressed ?? undefined}
        aboveActions={
          caption || made ? (
            <Stack gap="xs">
              {caption ? <KitText variant="caption">{caption}</KitText> : null}
              {made ? (
                <View ref={lineRef} collapsable={false}>
                  <ListReceipt
                    list={made}
                    undoing={shopping.undoing}
                    // Once opened it may have been changed, and Undo deletes
                    // it whole.
                    onUndo={
                      shopping.making || made.opened ? undefined : shopping.undo
                    }
                  />
                </View>
              ) : null}
            </Stack>
          ) : null
        }
        actions={
          tryAgain || openWeek || canShop ? (
            <Row wrap>
              {tryAgain}
              {openWeek ? (
                <Button
                  ref={openRef}
                  size="compact"
                  onPress={() => openWeek(openRef)}
                >
                  Open the week
                </Button>
              ) : null}
              {canShop ? (
                <Button
                  ref={listRef}
                  variant="outline"
                  size="compact"
                  loading={shopping.making}
                  disabled={shopping.undoing}
                  onPress={() => {
                    if (listStands) shopping.open(listRef);
                    else if (shopping.shop(today, planned))
                      pressedAt.current = { list: listId };
                  }}
                >
                  {listStands ? "Open the list" : "Shop for it"}
                </Button>
              ) : null}
            </Row>
          ) : null
        }
      />
    </View>
  );
}

function ListReceipt({
  list,
  undoing,
  onUndo,
}: {
  list: NonNullable<WeekShopping["list"]>;
  undoing: boolean;
  onUndo?: () => boolean;
}) {
  const ref = useRef<ViewInstance>(null);
  // Undo goes once it has worked, or the list turned out changed and was kept:
  // the screen reader moves to the line, on the card where it was pressed.
  const pressed = useRef(false);
  useEffect(() => {
    if (undoing && !list.undone) return;
    if (pressed.current && (list.undone || list.opened)) {
      focusForScreenReader(ref);
    }
    pressed.current = false;
  }, [list.undone, list.opened, undoing]);
  return (
    <Receipt
      key={list.id}
      textRef={ref}
      action="Grocery list made"
      detail={itemCount(list.count)}
      undone={list.undone}
      onUndo={
        onUndo &&
        (() => {
          // A second press is refused, and mustn't forget the first.
          if (onUndo()) pressed.current = true;
        })
      }
    />
  );
}

function Meal({ meal }: { meal: WeekCardMeal }) {
  // Beside a picture at the accessibility text sizes, a name would be a few
  // letters wide.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View
      accessible
      accessibilityLabel={meal.spoken}
      style={[styles.meal, stacked && styles.stacked]}
    >
      <FallbackImage
        source={{ uri: resolveImageUrl(meal.imageUrl) }}
        style={styles.picture}
        fallbackIconSize={16}
        accessibilityIgnoresInvertColors
      />
      <View style={!stacked && styles.share}>
        <ThemedText style={styles.name}>{meal.name}</ThemedText>
        <KitText variant="caption">{meal.detail}</KitText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  meal: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    minHeight: 56,
    paddingVertical: Spacing.xs,
  },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  share: { flex: 1 },
  picture: { width: 44, height: 44, borderRadius: 22 },
  name: { fontFamily: FontFamily.medium },
});
