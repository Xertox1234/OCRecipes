/**
 * The Coach's week plan (Coach v2 Phase 4, step 5): the next planned meal as
 * a large picture and the following three days' as small ones. The new Coach
 * home draws it for a `week_plan` block, whose saved meals stand in until the
 * live plan loads. The live plan is always the seven days from today, as in
 * the full week, so an old card opened again shows the meals coming up now.
 */
import React, { useContext, useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { FallbackImage } from "@/components/FallbackImage";
import { ThemedText } from "@/components/ThemedText";
import { Button, KitText, Receipt, SkeletonCard } from "@/components/kit";
import { useLocalToday } from "@/hooks/useLocalToday";
import { itemCount, type WeekShopping } from "@/hooks/useShopForWeek";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { resolveImageUrl } from "@/lib/query-client";
import {
  BorderRadius,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import type { WeekPlanBlock } from "@shared/schemas/coach-blocks";
import { OpenWeekContext } from "../open-week-context";
import { ShopWeekContext } from "../shop-week-context";
import { coachCardSurface } from "./coach-card-style";
import { useSayFailed, useWeekPlanView } from "./useLivingCards";
import {
  shoppingKey,
  weekCardMeals,
  type WeekCardMeal,
} from "./week-plan-utils";
import { stackCardRow } from "./write-cards/write-card-utils";

const FAILED = "Your plan didn't load.";

interface Props {
  /** The meals saved with the Coach's reply. */
  snapshot?: WeekPlanBlock["snapshot"];
}

export default function WeekPlan({ snapshot }: Props) {
  const { theme } = useTheme();
  const today = useLocalToday();
  // Beside each other at the accessibility text sizes, names would be one
  // letter wide; over the picture they would not fit it.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  const { meals, status, failed, retry } = useWeekPlanView(today, snapshot);
  useSayFailed(status, FAILED);
  const openWeek = useContext(OpenWeekContext);
  const openRef = useRef<ViewInstance>(null);
  const shopping = useContext(ShopWeekContext);
  const listRef = useRef<ViewInstance>(null);
  const card = [styles.card, coachCardSurface(theme)];

  const tryAgain = failed ? (
    <Button variant="outline" size="compact" onSecondary onPress={retry}>
      Try again
    </Button>
  ) : null;

  if (!meals) {
    return status === "failed" ? (
      <View style={card}>
        <KitText>{FAILED}</KitText>
        {tryAgain}
      </View>
    ) : (
      <SkeletonCard label="Loading your plan" lines={3} />
    );
  }

  const { hero, next } = weekCardMeals(meals, today);
  const planned = shoppingKey(meals);
  // Not `hero`: the card leaves out meals for one family member.
  const toCook = meals.some((meal) => !meal.eaten);
  const made = shopping?.list;
  const listStands = !!made && !made.undone && made.meals === planned;

  return (
    <View style={card} testID="week-plan">
      {hero ? (
        <HeroMeal key={hero.id} meal={hero} stacked={stacked} />
      ) : (
        <KitText variant="secondary">No meals coming up.</KitText>
      )}
      {next.length > 0 ? (
        <View
          style={[styles.next, stacked && styles.stacked]}
          testID="week-plan-next"
        >
          {next.map((meal) => (
            <SmallMeal key={meal.id} meal={meal} stacked={stacked} />
          ))}
          {/* One or two meals keep the size they have beside a third. */}
          {stacked
            ? null
            : Array.from({ length: 3 - next.length }, (_, i) => (
                <View key={`space-${i}`} style={styles.share} />
              ))}
        </View>
      ) : null}
      {status === "reply" ? (
        <KitText variant="caption">{"As of the Coach's reply"}</KitText>
      ) : null}
      {status === "stale" ? (
        <KitText variant="caption">This may be out of date.</KitText>
      ) : null}
      {tryAgain}
      {openWeek || shopping ? (
        <View style={[styles.actions, stacked && styles.stacked]}>
          {openWeek ? (
            <Button
              ref={openRef}
              size="compact"
              onPress={() => openWeek(openRef)}
              style={stacked ? undefined : styles.share}
            >
              Open the week
            </Button>
          ) : null}
          {shopping && (listStands || (toCook && status === "live")) ? (
            <Button
              ref={listRef}
              variant="outline"
              size="compact"
              onSecondary
              loading={shopping.making}
              disabled={shopping.undoing}
              onPress={() =>
                listStands
                  ? shopping.open(listRef)
                  : shopping.shop(today, planned)
              }
              style={stacked ? undefined : styles.share}
            >
              {listStands ? "Open the list" : "Shop for it"}
            </Button>
          ) : null}
        </View>
      ) : null}
      {shopping?.list ? (
        <ListReceipt
          list={shopping.list}
          undoing={shopping.undoing}
          // Once opened it may have been changed, and Undo deletes it whole.
          onUndo={
            shopping.making || shopping.list.opened ? undefined : shopping.undo
          }
        />
      ) : null}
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

const SCRIM = withOpacity("#000000", 0.6); // hardcoded: a photo scrim is black in both themes
const SCRIM_CLEAR = withOpacity("#000000", 0); // hardcoded: same scrim, faded out

function HeroMeal({ meal, stacked }: { meal: WeekCardMeal; stacked: boolean }) {
  const { theme } = useTheme();
  // A picture that fails to load shows nothing: light words need the photo.
  const [broken, setBroken] = useState<string | null>(null);
  const picture = resolveImageUrl(meal.imageUrl);
  const uri = picture === broken ? null : picture;
  const over = !!uri && !stacked;
  const tint = over ? { color: theme.buttonText } : undefined;
  const words = (
    <>
      <ThemedText type="small" style={[styles.strong, tint]}>
        {meal.when}
      </ThemedText>
      <ThemedText
        type="h3"
        numberOfLines={stacked ? undefined : 2}
        style={tint}
      >
        {meal.name}
      </ThemedText>
      {meal.detail ? (
        <ThemedText type="small" style={tint}>
          {meal.detail}
        </ThemedText>
      ) : null}
    </>
  );
  return (
    <View accessible accessibilityLabel={meal.spoken} style={styles.hero}>
      {uri ? (
        <FallbackImage
          source={{ uri }}
          style={styles.photo}
          onError={() => setBroken(uri)}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {over ? (
        <View style={styles.overPhoto} testID="week-plan-over-photo">
          {/* The fade sits above the words, which stand on the full shade
              however many lines they take. */}
          <LinearGradient colors={[SCRIM_CLEAR, SCRIM]} style={styles.fade} />
          <View style={[styles.heroWords, { backgroundColor: SCRIM }]}>
            {words}
          </View>
        </View>
      ) : (
        <View style={uri ? styles.underPhoto : undefined}>{words}</View>
      )}
    </View>
  );
}

function SmallMeal({
  meal,
  stacked,
}: {
  meal: WeekCardMeal;
  stacked: boolean;
}) {
  return (
    <View
      accessible
      accessibilityLabel={meal.spoken}
      style={stacked ? undefined : styles.share}
    >
      {stacked ? null : (
        <FallbackImage
          source={{ uri: resolveImageUrl(meal.imageUrl) }}
          style={styles.thumb}
          accessibilityIgnoresInvertColors
        />
      )}
      <KitText variant="caption">{meal.when}</KitText>
      <ThemedText
        type="small"
        numberOfLines={stacked ? undefined : 2}
        style={styles.strong}
      >
        {meal.name}
      </ThemedText>
      {meal.audience ? (
        <KitText variant="caption">{meal.audience}</KitText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.lg, gap: Spacing.md, marginTop: Spacing.sm },
  hero: { borderRadius: BorderRadius.sm, overflow: "hidden" },
  photo: { width: "100%", height: 190 },
  overPhoto: { position: "absolute", left: 0, right: 0, bottom: 0 },
  fade: { height: Spacing["2xl"] },
  heroWords: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  underPhoto: { paddingTop: Spacing.sm },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  next: { flexDirection: "row", gap: Spacing.sm },
  stacked: { flexDirection: "column", gap: Spacing.md },
  share: { flex: 1 },
  actions: { flexDirection: "row", gap: Spacing.sm },
  thumb: {
    width: "100%",
    height: 88,
    borderRadius: BorderRadius.sm,
    marginBottom: Spacing.xs,
  },
});
