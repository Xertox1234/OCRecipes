import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import { SelectableTile } from "@/components/SelectableTile";
import { useTheme } from "@/hooks/useTheme";
import { withOpacity, FontFamily } from "@/constants/theme";
import type { NutritionData } from "@/hooks/useNutritionLookup";

// Must cover every member of the server's `ConflictField` union
// (server/services/label-override.ts). `conflictFields` arrives as `string[]`
// over the wire, so a missing entry is NOT a type error — it silently falls
// through to `?? f` and renders the raw camelCase key both on screen and
// inside the radio's `accessibilityLabel`.
const FIELD_LABEL: Record<string, string> = {
  calories: "Calories",
  sugar: "Sugar (g)",
  fat: "Fat (g)",
  saturatedFat: "Saturated Fat (g)",
};

type Source = "database" | "label";

// Hoisted to module scope (not defined inside ScanConflictPrompt's body) so it
// keeps a stable component identity across renders — an in-body definition
// would get a new identity every render, causing React to unmount/remount
// both radio tiles on every chooseSource tap and drop VoiceOver/TalkBack
// focus on the very interaction this component handles.
function Column({
  theme,
  onChoose,
  activeSource,
  conflictFields,
  source,
  title,
  data,
}: {
  theme: ReturnType<typeof useTheme>["theme"];
  onChoose: (s: Source) => void;
  activeSource: Source;
  conflictFields: string[];
  source: Source;
  title: string;
  data: NutritionData;
}) {
  const selected = activeSource === source;
  const rows = conflictFields
    .map(
      (f) => `${FIELD_LABEL[f] ?? f} ${data[f as keyof NutritionData] ?? "—"}`,
    )
    .join(", ");
  return (
    <SelectableTile
      onPress={() => onChoose(source)}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`Use ${title}: ${rows}. ${selected ? "Selected" : "Not selected"}`}
      style={[
        styles.col,
        {
          borderColor: selected ? theme.link : theme.border,
          backgroundColor: selected
            ? withOpacity(theme.link, 0.1)
            : theme.backgroundDefault,
        },
      ]}
    >
      <View style={styles.colTitleRow}>
        <Text
          style={{
            color: theme.text,
            fontFamily: selected ? FontFamily.bold : FontFamily.regular,
          }}
        >
          {title}
        </Text>
        {selected ? (
          <Feather
            name="check-circle"
            size={16}
            color={theme.link}
            accessible={false}
          />
        ) : null}
      </View>
      {conflictFields.map((f) => (
        <Text key={f} style={{ color: theme.textSecondary }}>
          {FIELD_LABEL[f] ?? f}:{" "}
          <Text style={{ color: theme.text }}>
            {String(data[f as keyof NutritionData] ?? "—")}
          </Text>
        </Text>
      ))}
    </SelectableTile>
  );
}

export function ScanConflictPrompt(props: {
  conflictFields: string[];
  labelNutrition: NutritionData;
  dbNutrition: NutritionData;
  activeSource: Source;
  onChoose: (s: Source) => void;
}) {
  const { theme } = useTheme();
  const {
    conflictFields,
    labelNutrition,
    dbNutrition,
    activeSource,
    onChoose,
  } = props;

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: theme.text }]}
      >
        The label you scanned differs from our database
      </Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        <Column
          theme={theme}
          onChoose={onChoose}
          activeSource={activeSource}
          conflictFields={conflictFields}
          source="label"
          title="Label (your photo)"
          data={labelNutrition}
        />
        <Column
          theme={theme}
          onChoose={onChoose}
          activeSource={activeSource}
          conflictFields={conflictFields}
          source="database"
          title="Database"
          data={dbNutrition}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, padding: 16, marginBottom: 16, gap: 12 },
  heading: { fontSize: 16, fontFamily: FontFamily.semiBold },
  row: { flexDirection: "row", gap: 12 },
  col: { flex: 1, borderWidth: 2, borderRadius: 10, padding: 12, gap: 4 },
  colTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
});
