import React, { useCallback, useState } from "react";
import { StyleSheet, View, Pressable } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { Chip } from "@/components/Chip";
import { StringSlider } from "@/components/kit/StringSlider";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";

type SortOption =
  | "relevance"
  | "newest"
  | "quickest"
  | "calories_asc"
  | "popular";
type SourceOption = "all" | "personal" | "community";

export interface SearchFilters {
  sort: SortOption;
  maxPrepTime: number | undefined;
  maxCalories: number | undefined;
  minProtein: number | undefined;
  source: SourceOption;
}

interface SearchFilterSheetProps {
  filters: SearchFilters;
  onFiltersChange: (filters: SearchFilters) => void;
  onReset: () => void;
  activeFilterCount: number;
}

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: "relevance", label: "Relevance" },
  { value: "newest", label: "Newest" },
  { value: "quickest", label: "Quickest" },
  { value: "calories_asc", label: "Lowest Calories" },
  { value: "popular", label: "Most Popular" },
];

const SOURCE_OPTIONS: { value: SourceOption; label: string }[] = [
  { value: "all", label: "All" },
  { value: "personal", label: "My Recipes" },
  { value: "community", label: "Community" },
];

export function SearchFilterSheet({
  filters,
  onFiltersChange,
  onReset,
  activeFilterCount,
}: SearchFilterSheetProps) {
  const { theme } = useTheme();
  const haptics = useHaptics();

  // What each slider shows while it is dragged. The parent hears of a value
  // only once the finger lifts, so the list is not searched at every step.
  const [liveMaxPrepTime, setLiveMaxPrepTime] = useState(
    filters.maxPrepTime ?? 0,
  );
  const [liveMaxCalories, setLiveMaxCalories] = useState(
    filters.maxCalories ?? 0,
  );
  const [liveMinProtein, setLiveMinProtein] = useState(filters.minProtein ?? 0);

  // Sync live state when committed filter values change externally (e.g., Reset).
  // Without this, onReset() resets parent state but live values remain stale,
  // and the sliders would stay where they were.
  // Adjusted during render (React's "store the previous prop" pattern), not in
  // an effect: each compare is on the raw committed value, exactly the old
  // effect deps, so it fires on the same changes, one commit earlier.
  const [prevMaxPrepTime, setPrevMaxPrepTime] = useState(filters.maxPrepTime);
  if (prevMaxPrepTime !== filters.maxPrepTime) {
    setPrevMaxPrepTime(filters.maxPrepTime);
    setLiveMaxPrepTime(filters.maxPrepTime ?? 0);
  }
  const [prevMaxCalories, setPrevMaxCalories] = useState(filters.maxCalories);
  if (prevMaxCalories !== filters.maxCalories) {
    setPrevMaxCalories(filters.maxCalories);
    setLiveMaxCalories(filters.maxCalories ?? 0);
  }
  const [prevMinProtein, setPrevMinProtein] = useState(filters.minProtein);
  if (prevMinProtein !== filters.minProtein) {
    setPrevMinProtein(filters.minProtein);
    setLiveMinProtein(filters.minProtein ?? 0);
  }

  const updateFilter = useCallback(
    <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => {
      onFiltersChange({ ...filters, [key]: value });
    },
    [filters, onFiltersChange],
  );

  return (
    <View style={styles.container}>
      {/* Sort */}
      <ThemedText
        accessibilityRole="header"
        style={[styles.sectionTitle, { color: theme.text }]}
      >
        Sort by
      </ThemedText>
      <View style={styles.chipRow}>
        {SORT_OPTIONS.map((opt) => (
          <Chip
            key={opt.value}
            label={opt.label}
            variant="filter"
            selected={filters.sort === opt.value}
            onPress={() => updateFilter("sort", opt.value)}
          />
        ))}
      </View>

      <View style={styles.sliders}>
        <StringSlider
          testID="prep-time-slider"
          label="Max prep time"
          value={liveMaxPrepTime}
          min={0}
          max={120}
          step={5}
          onChange={setLiveMaxPrepTime}
          onCommit={(v) => updateFilter("maxPrepTime", v || undefined)}
          format={(v) => (v > 0 ? `${v} min` : "Any")}
          accessibilityLabel="Maximum prep time in minutes"
          accessibilityHint="Adjust to filter recipes by prep time. Zero means no limit."
          spoken={(v) => (v > 0 ? `${v} minutes` : "Any prep time")}
        />
        <StringSlider
          testID="calories-slider"
          label="Max calories"
          value={liveMaxCalories}
          min={0}
          max={1000}
          step={50}
          onChange={setLiveMaxCalories}
          onCommit={(v) => updateFilter("maxCalories", v || undefined)}
          format={(v) => (v > 0 ? `${v} cal` : "Any")}
          accessibilityLabel="Maximum calories per serving"
          accessibilityHint="Adjust to filter recipes by calories. Zero means no limit."
          spoken={(v) => (v > 0 ? `${v} calories` : "Any calories")}
        />
        <StringSlider
          testID="protein-slider"
          label="Min protein"
          dots={false}
          value={liveMinProtein}
          min={0}
          max={60}
          step={5}
          onChange={setLiveMinProtein}
          onCommit={(v) => updateFilter("minProtein", v || undefined)}
          format={(v) => (v > 0 ? `${v} g` : "Any")}
          accessibilityLabel="Minimum protein in grams"
          accessibilityHint="Adjust to filter recipes by protein. Zero means no minimum."
          spoken={(v) => (v > 0 ? `${v} grams` : "Any protein")}
        />
      </View>

      {/* Source */}
      <ThemedText
        accessibilityRole="header"
        style={[styles.sectionTitle, { color: theme.text }]}
      >
        Source
      </ThemedText>
      <View style={styles.chipRow}>
        {SOURCE_OPTIONS.map((opt) => (
          <Chip
            key={opt.value}
            label={opt.label}
            variant="filter"
            selected={filters.source === opt.value}
            onPress={() => updateFilter("source", opt.value)}
          />
        ))}
      </View>

      {/* Reset */}
      {activeFilterCount > 0 && (
        <Pressable
          onPress={() => {
            haptics.selection();
            onReset();
          }}
          style={[
            styles.resetButton,
            { borderColor: withOpacity(theme.text, 0.15) },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Reset filters"
        >
          <ThemedText style={[styles.resetText, { color: theme.link }]}>
            Reset filters
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  sectionTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
  },
  sliders: { marginTop: Spacing.lg, gap: Spacing.md },
  resetButton: {
    marginTop: Spacing.xl,
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderRadius: BorderRadius.card,
    alignItems: "center",
  },
  resetText: {
    fontFamily: FontFamily.medium,
    fontSize: 14,
  },
});
