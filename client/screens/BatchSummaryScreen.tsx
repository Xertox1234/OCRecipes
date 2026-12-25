import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  Alert,
  ActivityIndicator,
  AccessibilityInfo,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import { useBatchScan } from "@/context/BatchScanContext";
import { getBatchSettledAnnouncement } from "./BatchSummaryScreen-utils";
import { useBatchConfirm } from "@/hooks/useBatchConfirm";
import { SwipeableRow } from "@/components/SwipeableRow";
import { PressableScale } from "@/components/PressableScale";
import { DISABLED_OPACITY } from "@/components/button-utils";
import { useTheme } from "@/hooks/useTheme";
import { useHaptics } from "@/hooks/useHaptics";
import { useToast } from "@/context/ToastContext";
import { formatBatchSaveSuccess, formatBatchSkipped } from "@/lib/log-success";
import {
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
  Spacing,
  BorderRadius,
  FontFamily,
} from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";
import type {
  BatchItem,
  BatchDestination,
  ResolvedBatchItem,
} from "@shared/types/batch-scan";

type BatchSummaryNavProp = NativeStackNavigationProp<
  RootStackParamList,
  "BatchSummary"
>;

const DESTINATIONS: {
  key: BatchDestination;
  label: string;
  shortLabel: string;
  icon: string;
}[] = [
  {
    key: "daily_log",
    label: "Log to Daily Intake",
    shortLabel: "Daily Intake",
    icon: "plus-circle",
  },
  {
    key: "pantry",
    label: "Add to Pantry",
    shortLabel: "Pantry",
    icon: "package",
  },
  {
    key: "grocery_list",
    label: "Add to Grocery List",
    shortLabel: "Grocery List",
    icon: "shopping-cart",
  },
];

function getDestinationLabel(key: BatchDestination): string {
  return DESTINATIONS.find((d) => d.key === key)!.shortLabel;
}

export default function BatchSummaryScreen() {
  const navigation = useNavigation<BatchSummaryNavProp>();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const toast = useToast();
  const haptics = useHaptics();
  const {
    getItems,
    pendingCount,
    itemCount,
    removeItem,
    retryItem,
    updateItemQuantity,
    clearSession,
    isSaving,
    setSaving,
  } = useBatchScan();
  const batchConfirm = useBatchConfirm();

  const [items, setItems] = useState<BatchItem[]>([]);
  const [destination, setDestination] = useState<BatchDestination>("daily_log");

  // Load items from ref on mount and on count changes
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs from useBatchScan's ref-backed store, which has no subscription; the counts are the change signal
    setItems(getItems());
  }, [getItems, itemCount, pendingCount]);

  // Totals (only resolved items)
  const totals = useMemo(() => {
    return items.reduce(
      (acc, item) => {
        if (item.status === "resolved") {
          acc.calories += item.calories * item.quantity;
          acc.protein += item.protein * item.quantity;
          acc.carbs += item.carbs * item.quantity;
          acc.fat += item.fat * item.quantity;
        }
        return acc;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 },
    );
  }, [items]);

  const unverifiedCount = items.filter((i) => i.status === "error").length;
  const resolvedItems = items.filter(
    (i): i is ResolvedBatchItem => i.status === "resolved",
  );
  const canConfirm =
    resolvedItems.length > 0 && pendingCount === 0 && !isSaving;

  // Speak once when the last pending lookup settles (prev-value edge guard).
  const prevPendingRef = useRef(pendingCount);
  useEffect(() => {
    const message = getBatchSettledAnnouncement(
      prevPendingRef.current,
      pendingCount,
      unverifiedCount,
    );
    prevPendingRef.current = pendingCount;
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [pendingCount, unverifiedCount]);

  // Back gesture interception
  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", (e) => {
      if (isSaving) {
        e.preventDefault();
        return;
      }
      if (items.length === 0) return;

      e.preventDefault();
      Alert.alert(
        "Discard scanned items?",
        `You have ${items.length} item${items.length !== 1 ? "s" : ""}. Discard?`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Discard",
            style: "destructive",
            onPress: () => {
              clearSession();
              navigation.dispatch(e.data.action);
            },
          },
        ],
      );
    });
    return unsubscribe;
  }, [navigation, items.length, isSaving, clearSession]);

  const handleRemove = useCallback(
    (id: string) => {
      removeItem(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
    },
    [removeItem],
  );

  const handleRetry = useCallback(
    (id: string) => {
      retryItem(id);
      setItems((prev) =>
        prev.map((i) =>
          i.id === id ? { ...i, status: "pending" as const } : i,
        ),
      );
    },
    [retryItem],
  );

  const handleConfirm = useCallback(async () => {
    if (!canConfirm) return;

    setSaving(true);
    try {
      const result = await batchConfirm.mutateAsync({
        items: resolvedItems,
        destination,
      });

      // The toast is the announcer (iOS announce + Android live region) and
      // fires the Success haptic — no separate announceForAccessibility.
      if (result.skipped && result.skipped > 0) {
        toast.info(formatBatchSkipped(destination, result.skipped));
      } else {
        toast.success(
          formatBatchSaveSuccess(
            resolvedItems,
            destination,
            getDestinationLabel(destination),
          ),
        );
      }

      clearSession();
      navigation.popToTop();
    } catch {
      toast.error("Could not save items. Please try again.");
    } finally {
      setSaving(false);
    }
  }, [
    canConfirm,
    setSaving,
    batchConfirm,
    resolvedItems,
    destination,
    clearSession,
    navigation,
    toast,
  ]);

  const handleQuantityChange = useCallback(
    (id: string, quantity: number) => {
      // Only the stepper buttons call this; at a bound they're disabled.
      haptics.selection();
      updateItemQuantity(id, quantity);
      setItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? { ...i, quantity: Math.max(1, Math.min(99, quantity)) }
            : i,
        ),
      );
    },
    [haptics, updateItemQuantity],
  );

  const renderItem = useCallback(
    ({ item }: { item: BatchItem }) => (
      <BatchItemRow
        item={item}
        theme={theme}
        onRemove={handleRemove}
        onRetry={handleRetry}
        onQuantityChange={handleQuantityChange}
      />
    ),
    [theme, handleRemove, handleRetry, handleQuantityChange],
  );

  const keyExtractor = useCallback((item: BatchItem) => item.id, []);

  if (items.length === 0) {
    return (
      <View
        style={[
          styles.container,
          {
            backgroundColor: theme.backgroundRoot,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          },
        ]}
        accessibilityViewIsModal
      >
        <Text
          style={[styles.emptyText, { color: theme.textSecondary }]}
          accessibilityLabel="No items. Go back to scan more."
        >
          No items scanned. Go back to scan some barcodes.
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.backgroundRoot, paddingBottom: insets.bottom },
      ]}
      accessibilityViewIsModal
    >
      {/* Header info */}
      {unverifiedCount > 0 && (
        <View
          style={[
            styles.badge,
            { backgroundColor: withOpacity(theme.warning, 0.15) },
          ]}
        >
          <Feather name="alert-circle" size={14} color={theme.warning} />
          <Text style={[styles.badgeText, { color: theme.badgeWarningText }]}>
            {unverifiedCount} item{unverifiedCount !== 1 ? "s" : ""} failed to
            load
          </Text>
        </View>
      )}

      {/* Items list */}
      <FlatList
        {...FLATLIST_DEFAULTS}
        data={items}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        contentContainerStyle={styles.listContent}
        style={styles.list}
      />

      {/* Totals bar */}
      <View
        style={[styles.totalsBar, { borderTopColor: theme.border }]}
        accessible
        accessibilityLabel={`Total: ${Math.round(totals.calories)} calories, ${Math.round(totals.protein)}g protein, ${Math.round(totals.carbs)}g carbs, ${Math.round(totals.fat)}g fat`}
      >
        <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>
          Total
        </Text>
        <View style={styles.totalPills}>
          <NutrientPill
            label="Cal"
            value={Math.round(totals.calories)}
            theme={theme}
          />
          <NutrientPill
            label="P"
            value={Math.round(totals.protein)}
            theme={theme}
          />
          <NutrientPill
            label="C"
            value={Math.round(totals.carbs)}
            theme={theme}
          />
          <NutrientPill
            label="F"
            value={Math.round(totals.fat)}
            theme={theme}
          />
        </View>
      </View>

      {/* Destination selector */}
      <View
        style={styles.destinationSection}
        accessibilityRole="radiogroup"
        accessibilityLabel="Save destination"
      >
        {DESTINATIONS.map((dest) => (
          <PressableScale
            scaleTo={0.95}
            key={dest.key}
            onPress={() => {
              if (dest.key !== destination) haptics.selection();
              setDestination(dest.key);
            }}
            style={[
              styles.destinationOption,
              {
                backgroundColor:
                  destination === dest.key
                    ? withOpacity(theme.link, LINK_TEXT_TINT_OPACITY)
                    : theme.backgroundDefault,
                borderColor:
                  destination === dest.key ? theme.link : theme.border,
              },
            ]}
            accessibilityRole="radio"
            accessibilityState={{ selected: destination === dest.key }}
            accessibilityLabel={dest.label}
          >
            <Feather
              name={dest.icon as keyof typeof Feather.glyphMap}
              size={18}
              color={
                destination === dest.key ? theme.link : theme.textSecondary
              }
            />
            <Text
              style={[
                styles.destinationText,
                {
                  color: destination === dest.key ? theme.link : theme.text,
                },
              ]}
            >
              {dest.label}
            </Text>
          </PressableScale>
        ))}
      </View>

      {/* Confirm button */}
      <PressableScale
        onPress={handleConfirm}
        disabled={!canConfirm}
        style={[
          styles.confirmButton,
          {
            backgroundColor: theme.text,
            opacity: canConfirm || isSaving ? 1 : DISABLED_OPACITY,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={
          pendingCount > 0
            ? `Waiting for ${pendingCount} item${pendingCount !== 1 ? "s" : ""} to load`
            : `Add ${resolvedItems.length} item${resolvedItems.length !== 1 ? "s" : ""} to ${getDestinationLabel(destination)}`
        }
        accessibilityState={{ disabled: !canConfirm, busy: isSaving }}
      >
        {isSaving ? (
          <ActivityIndicator color={theme.backgroundRoot} size="small" />
        ) : (
          <Text style={[styles.confirmText, { color: theme.backgroundRoot }]}>
            {pendingCount > 0
              ? `Waiting for ${pendingCount} item${pendingCount !== 1 ? "s" : ""}...`
              : `Add ${resolvedItems.length} item${resolvedItems.length !== 1 ? "s" : ""} to ${getDestinationLabel(destination)}`}
          </Text>
        )}
      </PressableScale>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const BatchItemRow = React.memo(function BatchItemRow({
  item,
  theme,
  onRemove,
  onRetry,
  onQuantityChange,
}: {
  item: BatchItem;
  theme: ReturnType<typeof useTheme>["theme"];
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onQuantityChange: (id: string, quantity: number) => void;
}) {
  const accessibilityActions = useMemo(() => {
    const actions = [{ name: "delete", label: "Delete item" }];
    if (item.status === "error") {
      actions.push({ name: "retry", label: "Retry lookup" });
    }
    return actions;
  }, [item.status]);

  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === "delete") {
        onRemove(item.id);
      } else if (event.nativeEvent.actionName === "retry") {
        onRetry(item.id);
      }
    },
    [item.id, onRemove, onRetry],
  );

  const rowLabel = useMemo(() => {
    if (item.status === "resolved") {
      return `${item.productName}, ${Math.round(item.calories)} calories, quantity ${item.quantity}`;
    }
    if (item.status === "pending") {
      return `${item.productName}, loading nutrition data`;
    }
    return `${item.productName}, failed to load`;
  }, [item]);

  return (
    <SwipeableRow
      rightAction={{
        icon: "trash-2",
        label: "Delete",
        backgroundColor: theme.errorSolid,
        onAction: () => onRemove(item.id),
      }}
    >
      <View
        style={[styles.row, { backgroundColor: theme.backgroundDefault }]}
        accessible
        accessibilityLabel={rowLabel}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={handleAccessibilityAction}
      >
        <View style={styles.rowContent}>
          <View style={styles.rowHeader}>
            <Text
              style={[styles.productName, { color: theme.text }]}
              numberOfLines={1}
            >
              {item.productName}
            </Text>
            <View style={styles.quantityStepper}>
              <Pressable
                onPress={() => onQuantityChange(item.id, item.quantity - 1)}
                disabled={item.quantity <= 1}
                accessibilityRole="button"
                accessibilityState={{ disabled: item.quantity <= 1 }}
                accessibilityLabel={`Decrease quantity, currently ${item.quantity}`}
                style={({ pressed }) => [
                  styles.stepperButton,
                  {
                    opacity: item.quantity <= 1 ? 0.3 : 1,
                  },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <View
                  style={[styles.stepperGlyph, { borderColor: theme.border }]}
                >
                  <Feather name="minus" size={14} color={theme.text} />
                </View>
              </Pressable>
              <Text
                style={[styles.quantityText, { color: theme.text }]}
                accessibilityLabel={`Quantity ${item.quantity}`}
              >
                {item.quantity}
              </Text>
              <Pressable
                onPress={() => onQuantityChange(item.id, item.quantity + 1)}
                disabled={item.quantity >= 99}
                accessibilityRole="button"
                accessibilityState={{ disabled: item.quantity >= 99 }}
                accessibilityLabel={`Increase quantity, currently ${item.quantity}`}
                style={({ pressed }) => [
                  styles.stepperButton,
                  {
                    opacity: item.quantity >= 99 ? 0.3 : 1,
                  },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <View
                  style={[styles.stepperGlyph, { borderColor: theme.border }]}
                >
                  <Feather name="plus" size={14} color={theme.text} />
                </View>
              </Pressable>
            </View>
          </View>
          {item.brandName && (
            <Text
              style={[styles.brandName, { color: theme.textSecondary }]}
              numberOfLines={1}
            >
              {item.brandName}
            </Text>
          )}

          {/* Status-specific content */}
          {item.status === "resolved" && (
            <View style={styles.nutrientRow}>
              <NutrientPill
                label="Cal"
                value={Math.round(item.calories)}
                theme={theme}
              />
              <NutrientPill
                label="P"
                value={Math.round(item.protein)}
                theme={theme}
              />
              <NutrientPill
                label="C"
                value={Math.round(item.carbs)}
                theme={theme}
              />
              <NutrientPill
                label="F"
                value={Math.round(item.fat)}
                theme={theme}
              />
            </View>
          )}
          {item.status === "pending" && (
            <ActivityIndicator
              size="small"
              color={theme.link}
              style={styles.statusIndicator}
            />
          )}
          {item.status === "error" && (
            <View style={styles.errorRow}>
              <Feather name="alert-circle" size={14} color={theme.error} />
              <Text style={[styles.errorText, { color: theme.error }]}>
                Failed
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.retryButton,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => onRetry(item.id)}
                accessibilityRole="button"
                accessibilityLabel="Retry nutrition lookup"
              >
                <Text style={[styles.retryText, { color: theme.link }]}>
                  Retry
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </SwipeableRow>
  );
});

function NutrientPill({
  label,
  value,
  theme,
}: {
  label: string;
  value: number;
  theme: ReturnType<typeof useTheme>["theme"];
}) {
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: withOpacity(theme.textSecondary, 0.1) },
      ]}
    >
      <Text style={[styles.pillValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.pillLabel, { color: theme.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  emptyText: {
    fontSize: 16,
    textAlign: "center",
    marginTop: 200,
    marginHorizontal: Spacing.xl,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
  },
  badgeText: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingVertical: Spacing.sm,
  },
  row: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  rowContent: {
    gap: 2,
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  productName: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
    flex: 1,
  },
  quantityStepper: {
    flexDirection: "row",
    alignItems: "center",
  },
  // The tap target is a real 44pt box (not hitSlop); the bordered 28pt square
  // inside it is what you see.
  stepperButton: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  stepperGlyph: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  quantityText: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
    minWidth: 20,
    textAlign: "center",
  },
  brandName: {
    fontSize: 13,
  },
  nutrientRow: {
    flexDirection: "row",
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  statusIndicator: {
    marginTop: Spacing.xs,
    alignSelf: "flex-start",
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  errorText: {
    fontSize: 13,
  },
  retryButton: {
    minHeight: 44,
    justifyContent: "center",
  },
  retryText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    marginLeft: Spacing.sm,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: BorderRadius.sm,
  },
  pillValue: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  pillLabel: {
    fontSize: 11,
  },
  totalsBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  totalLabel: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  totalPills: {
    flexDirection: "row",
    gap: Spacing.xs,
  },
  destinationSection: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
  },
  destinationOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
  },
  destinationText: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  confirmButton: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.md,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  confirmText: {
    fontSize: 16,
    fontFamily: FontFamily.semiBold,
  },
});
