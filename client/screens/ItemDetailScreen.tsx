import React from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { useRoute, RouteProp } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";

import { ThemedText } from "@/components/ThemedText";
import { Card } from "@/components/Card";
import { ScreenScrollView } from "@/components/ScreenScrollView";
import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import { FallbackImage } from "@/components/FallbackImage";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useAccessibility } from "@/hooks/useAccessibility";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { Spacing, BorderRadius, FontFamily } from "@/constants/theme";
import { formatDateLong as formatDate } from "@/lib/format";
import type { ScannedItemResponse } from "@/types/api";
import { resolveImageUrl } from "@/lib/query-client";
import type { ProfileStackParamList } from "@/navigation/ProfileStackNavigator";

type ItemDetailRouteProp = RouteProp<ProfileStackParamList, "ItemDetail">;

function NutritionRow({
  label,
  value,
  unit,
  color,
}: {
  label: string;
  value?: string | null;
  unit?: string;
  color?: string;
}) {
  const { theme } = useTheme();
  const displayValue = value ? Math.round(parseFloat(value)) : "—";

  return (
    <View style={styles.nutritionRow}>
      <ThemedText type="body" style={{ color: theme.textSecondary }}>
        {label}
      </ThemedText>
      <ThemedText
        type="body"
        style={[styles.nutritionValue, color ? { color } : null]}
      >
        {displayValue}
        {unit ? ` ${unit}` : ""}
      </ThemedText>
    </View>
  );
}

function ItemDetailSkeleton() {
  React.useEffect(() => {
    AccessibilityInfo.announceForAccessibility("Loading");
  }, []);

  return (
    <SkeletonProvider>
      <View accessibilityElementsHidden style={{ padding: Spacing.lg }}>
        {/* Header card */}
        <View
          style={{
            flexDirection: "row",
            gap: Spacing.lg,
            marginBottom: Spacing.xl,
          }}
        >
          <SkeletonBox
            width={100}
            height={100}
            borderRadius={BorderRadius.lg}
          />
          <View style={{ flex: 1, justifyContent: "center", gap: Spacing.sm }}>
            <SkeletonBox width="80%" height={20} />
            <SkeletonBox width="50%" height={16} />
            <SkeletonBox width="40%" height={14} />
          </View>
        </View>
        {/* Section title */}
        <SkeletonBox
          width={140}
          height={22}
          style={{ marginBottom: Spacing.md }}
        />
        {/* Nutrition card */}
        <View style={{ gap: Spacing.md }}>
          <SkeletonBox width="50%" height={14} />
          <View
            style={{ flexDirection: "row", justifyContent: "space-between" }}
          >
            <SkeletonBox width={80} height={16} />
            <SkeletonBox width={50} height={28} />
          </View>
          <SkeletonBox width="100%" height={1} />
          <View style={{ gap: Spacing.sm }}>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <SkeletonBox width={80} height={16} />
              <SkeletonBox width={40} height={16} />
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <SkeletonBox width={100} height={16} />
              <SkeletonBox width={40} height={16} />
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <SkeletonBox width={40} height={16} />
              <SkeletonBox width={40} height={16} />
            </View>
            <View
              style={{ flexDirection: "row", justifyContent: "space-between" }}
            >
              <SkeletonBox width={50} height={16} />
              <SkeletonBox width={40} height={16} />
            </View>
          </View>
        </View>
      </View>
    </SkeletonProvider>
  );
}

export default function ItemDetailScreen() {
  const bottomBudget = useBottomBudget();
  const headerHeight = useHeaderContentInset();
  const route = useRoute<ItemDetailRouteProp>();
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const { itemId } = route.params;

  const {
    data: item,
    isLoading,
    error,
  } = useQuery<ScannedItemResponse>({
    // Tuple key (matching useNutritionLookup's existingItem read) so this
    // single-item read collapses to queryKey[0] === "/api/scanned-items":
    // it now (a) joins the prefix-invalidation family keyed on
    // QUERY_KEYS.scannedItems, and (b) is covered by the M5 offline persist
    // allowlist — intentionally persisted, consistent with the sibling query
    // that already caches this resource. The default queryFn joins the key
    // with "/", yielding the same URL as the prior string key.
    queryKey: ["/api/scanned-items", itemId],
  });

  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.backgroundRoot,
          paddingTop: headerHeight + Spacing.xl,
        }}
      >
        <ItemDetailSkeleton />
      </View>
    );
  }

  if (error || !item) {
    return (
      <View
        style={[
          styles.errorContainer,
          {
            backgroundColor: theme.backgroundRoot,
            paddingTop: headerHeight + Spacing.xl,
          },
        ]}
      >
        <Feather name="alert-circle" size={48} color={theme.textSecondary} />
        <ThemedText type="body" style={{ color: theme.textSecondary }}>
          Unable to load item details
        </ThemedText>
      </View>
    );
  }

  const imageUri = resolveImageUrl(item.imageUrl) ?? undefined;
  const toGrams = (v?: string | null) => {
    const n = v ? parseFloat(v) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const macros = [
    {
      label: "Protein",
      value: item.protein,
      grams: toGrams(item.protein),
      color: theme.proteinAccent,
    },
    {
      label: "Carbs",
      value: item.carbs,
      grams: toGrams(item.carbs),
      color: theme.carbsAccent,
    },
    {
      label: "Fat",
      value: item.fat,
      grams: toGrams(item.fat),
      color: theme.fatAccent,
    },
  ];
  const macroTotal = macros.reduce((sum, m) => sum + m.grams, 0);
  // Protein, carbs and fat already lead the summary card above; the facts
  // list carries the rest instead of repeating them.
  const otherNutrients = [
    { label: "Fiber", value: item.fiber, unit: "g" },
    { label: "Sugar", value: item.sugar, unit: "g" },
    { label: "Sodium", value: item.sodium, unit: "mg" },
  ].filter((n) => !!n.value);

  return (
    <ScreenScrollView
      headerInsetExtra={Spacing.lg}
      style={{ flex: 1, backgroundColor: theme.backgroundRoot }}
      contentContainerStyle={[
        styles.container,
        {
          paddingBottom: bottomBudget + Spacing.xl,
        },
      ]}
    >
      <Animated.View
        entering={reducedMotion ? undefined : FadeIn.duration(300)}
      >
        <View style={styles.header}>
          {imageUri ? (
            <FallbackImage
              source={{ uri: imageUri }}
              style={styles.productImage}
              fallbackStyle={{
                ...styles.imagePlaceholder,
                backgroundColor: theme.backgroundSecondary,
              }}
              fallbackIcon="package"
              fallbackIconSize={28}
              // Decorative: the product name is announced by the <h2>
              // beside it, so labelling the image only repeats it.
            />
          ) : null}
          <View style={styles.headerInfo}>
            <ThemedText type="h2" accessibilityRole="header">
              {item.productName}
            </ThemedText>
            {item.brandName ? (
              <ThemedText
                type="body"
                style={{ color: theme.textSecondary, marginTop: Spacing.xs }}
              >
                {item.brandName}
              </ThemedText>
            ) : null}
            <ThemedText
              type="caption"
              style={{ color: theme.textSecondary, marginTop: Spacing.xs }}
            >
              Scanned {formatDate(item.scannedAt)}
            </ThemedText>
          </View>
        </View>
      </Animated.View>

      <Animated.View
        entering={
          reducedMotion ? undefined : FadeInDown.delay(100).duration(300)
        }
      >
        <Card
          elevation={1}
          style={styles.cardGap}
          contentStyle={styles.summaryCard}
        >
          <View style={styles.caloriesRow}>
            <ThemedText type="h1" style={styles.caloriesValue}>
              {item.calories ? Math.round(parseFloat(item.calories)) : "—"}
            </ThemedText>
            <ThemedText type="body" style={{ color: theme.textSecondary }}>
              kcal
            </ThemedText>
          </View>
          {item.servingSize ? (
            <ThemedText type="caption" style={{ color: theme.textSecondary }}>
              Per serving: {item.servingSize}
            </ThemedText>
          ) : null}
          {macroTotal > 0 ? (
            <View
              style={[
                styles.macroBar,
                { backgroundColor: theme.backgroundSecondary },
              ]}
              accessible={false}
            >
              {macros.map((m) =>
                m.grams > 0 ? (
                  <View
                    key={m.label}
                    style={{ flex: m.grams, backgroundColor: m.color }}
                  />
                ) : null,
              )}
            </View>
          ) : null}
          <View style={styles.macroLegend}>
            {macros.map((m) => (
              <View key={m.label} style={styles.macroLegendItem}>
                <View style={styles.macroLegendLabel}>
                  <View
                    style={[styles.macroDot, { backgroundColor: m.color }]}
                    accessible={false}
                  />
                  <ThemedText
                    type="caption"
                    style={{ color: theme.textSecondary }}
                  >
                    {m.label}
                  </ThemedText>
                </View>
                <ThemedText type="h4">
                  {m.value ? `${Math.round(m.grams)} g` : "—"}
                </ThemedText>
              </View>
            ))}
          </View>
        </Card>

        {otherNutrients.length > 0 ? (
          <>
            <ThemedText type="h4" style={styles.sectionTitle}>
              Nutrition facts
            </ThemedText>
            <Card elevation={1} contentStyle={styles.nutritionCard}>
              {otherNutrients.map((n, i) => (
                <View
                  key={n.label}
                  style={
                    i > 0
                      ? [styles.rowDivider, { borderTopColor: theme.border }]
                      : undefined
                  }
                >
                  <NutritionRow label={n.label} value={n.value} unit={n.unit} />
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </Animated.View>
    </ScreenScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.lg,
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: Spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    marginBottom: Spacing.xl,
  },
  productImage: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.sm,
  },
  imagePlaceholder: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.sm,
    justifyContent: "center",
    alignItems: "center",
  },
  headerInfo: {
    flex: 1,
  },
  summaryCard: {
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  caloriesValue: {
    fontFamily: FontFamily.bold,
  },
  macroBar: {
    flexDirection: "row",
    height: 10,
    borderRadius: BorderRadius.full,
    overflow: "hidden",
    gap: 2,
    marginTop: Spacing.sm,
  },
  macroLegend: {
    flexDirection: "row",
    marginTop: Spacing.sm,
  },
  macroLegendItem: {
    flex: 1,
    gap: 2,
  },
  macroLegendLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  macroDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  sectionTitle: {
    marginBottom: Spacing.md,
  },
  nutritionCard: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
  },
  cardGap: {
    marginBottom: Spacing.xl,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  caloriesRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.xs,
  },
  nutritionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: Spacing.sm,
  },
  nutritionValue: {
    fontFamily: FontFamily.semiBold,
  },
});
