import React from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/Chip";
import { ThemedText } from "@/components/ThemedText";
import type { ExpandCardPart } from "@/components/kit";
import { useTheme } from "@/hooks/useTheme";
import { Spacing } from "@/constants/theme";
import { groceryKept } from "@shared/lib/coach-write-card-math";
import type {
  GroceryCardEdits,
  GroceryCardPayload,
} from "@shared/schemas/coach-write-cards";
import { CardCheckRow } from "./CardCheckRow";
import { MAIN_PART } from "./save-card-parts";

interface Props {
  payload: GroceryCardPayload;
  edits: GroceryCardEdits;
  onEdit: (e: GroceryCardEdits) => void;
}

/** A tick for each item. */
function itemRows({ payload, edits, onEdit }: Props) {
  const ticked = payload.items.map((it, i) => edits.ticked?.[i] ?? it.ticked);
  return (
    <>
      {payload.items.map((it, i) => (
        <CardCheckRow
          key={`${it.name}-${i}`}
          label={it.name}
          detail={[it.quantity, it.unit].filter(Boolean).join(" ") || undefined}
          checked={ticked[i]}
          onToggle={() => {
            const next = [...ticked];
            next[i] = !next[i];
            onEdit({ ...edits, ticked: next });
          }}
        />
      ))}
    </>
  );
}

/** The user's lists, or a new one. `label` names the group. */
function listChips({ payload, edits, onEdit }: Props, label: string) {
  const list = edits.listId ?? payload.defaultListId ?? "new";
  return (
    <View
      style={styles.chips}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {payload.lists.map((l) => (
        <Chip
          key={l.id}
          label={l.title}
          variant="outline"
          accessibilityRole="radio"
          selected={list === l.id}
          onPress={() => onEdit({ ...edits, listId: l.id })}
        />
      ))}
      <Chip
        label={`New list (${payload.newListName})`}
        variant="outline"
        accessibilityRole="radio"
        selected={list === "new"}
        onPress={() => onEdit({ ...edits, listId: "new" })}
      />
    </View>
  );
}

/** The new card's parts: what to add, then to which list. */
export function groceryParts(props: Props): ExpandCardPart[] {
  const { payload, edits } = props;
  const list = edits.listId ?? payload.defaultListId;
  return [
    {
      ...MAIN_PART.grocery,
      count: String(groceryKept(payload, edits).length),
      content: itemRows(props),
    },
    {
      id: "list",
      title: "Which list",
      count: payload.lists.find((l) => l.id === list)?.title ?? "New list",
      content: listChips(props, "Which list"),
    },
  ];
}

/** The same controls all at once. Nothing draws it: the card uses `groceryParts`. */
export function GroceryWriteCard(props: Props) {
  const { theme } = useTheme();
  return (
    <View>
      {itemRows(props)}
      {/* The group below carries this name. Android reads the labelled group,
          so the caption would be a second read there; iOS drops the group's
          label and keeps the caption (importantForAccessibility is
          Android-only). */}
      <ThemedText
        type="caption"
        style={[styles.label, { color: theme.textSecondary }]}
        importantForAccessibility="no"
      >
        Add to
      </ThemedText>
      {listChips(props, "Add to")}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: Spacing.sm },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
});
