/**
 * What to do with one planned meal: move it to another day (Coach v2 Phase 4,
 * step 5). A small sheet over the full week, and the way to move a meal
 * without dragging it.
 */
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";

import { FallbackImage } from "@/components/FallbackImage";
import { ThemedText } from "@/components/ThemedText";
import { Button, ChoiceChips, KitText } from "@/components/kit";
import { useLocalToday } from "@/hooks/useLocalToday";
import { resolveImageUrl } from "@/lib/query-client";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { CoachHomeSheet } from "./CoachHomeSheet";
import {
  fullWeekDays,
  longWeekday,
  type FullWeekMeal,
} from "./full-week-utils";

export default function MoveMealSheet({
  meal,
  busy,
  onMove,
  onClosed,
}: {
  /** Open while there is one. */
  meal: FullWeekMeal | null;
  /** An earlier move is still on its way. */
  busy: boolean;
  onMove: (meal: FullWeekMeal, to: string) => void;
  onClosed: () => void;
}) {
  // The meal stays drawn while its sheet slides away.
  const [leaving, setLeaving] = useState(false);
  return (
    <CoachHomeSheet
      title="Move meal"
      open={meal !== null && !leaving}
      onClosed={() => {
        setLeaving(false);
        onClosed();
      }}
      over
    >
      {meal ? (
        <Content
          meal={meal}
          busy={busy}
          onMove={(to) => {
            onMove(meal, to);
            setLeaving(true);
          }}
        />
      ) : null}
    </CoachHomeSheet>
  );
}

function Content({
  meal,
  busy,
  onMove,
}: {
  meal: FullWeekMeal;
  busy: boolean;
  onMove: (to: string) => void;
}) {
  const today = useLocalToday();
  const [to, setTo] = useState<string | null>(null);
  const uri = resolveImageUrl(meal.imageUrl);
  const days = fullWeekDays([], today, []).filter((d) => d.date !== meal.date);
  return (
    <View style={styles.content}>
      <View style={styles.meal} accessible>
        {uri ? (
          <FallbackImage
            source={{ uri }}
            style={styles.picture}
            accessibilityIgnoresInvertColors
          />
        ) : null}
        <View style={styles.words}>
          <ThemedText style={styles.strong} numberOfLines={2}>
            {meal.name}
          </ThemedText>
          <KitText variant="secondary">
            {`${longWeekday(meal.date)} ${meal.detail.charAt(0).toLowerCase()}${meal.detail.slice(1)}`}
          </KitText>
        </View>
      </View>
      <ThemedText type="small" style={styles.strong}>
        Move to
      </ThemedText>
      <ChoiceChips
        label="Move to"
        choices={days.map((d) => ({
          value: d.date,
          label: d.weekday,
          spoken: d.spoken,
        }))}
        selected={to}
        onChange={setTo}
      />
      <Button disabled={!to || busy} onPress={() => to && onMove(to)}>
        {to ? `Move to ${longWeekday(to)}` : "Pick a day"}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.md },
  meal: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  picture: { width: 56, height: 56, borderRadius: BorderRadius.sm },
  words: { flex: 1 },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
});
