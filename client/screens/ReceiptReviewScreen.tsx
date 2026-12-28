import React, {
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useEffectEvent,
} from "react";
import {
  StyleSheet,
  View,
  FlatList,
  Pressable,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  AccessibilityInfo,
} from "react-native";
import { FocusTextInput } from "@/components/FocusTextInput";
import Animated, { FadeInUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHeaderHeight } from "@react-navigation/elements";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";

import { ThemedText } from "@/components/ThemedText";
import { SwipeableRow } from "@/components/SwipeableRow";
import { useTheme } from "@/hooks/useTheme";
import { useKeyboardPush } from "@/lib/page-place";
import { useHaptics } from "@/hooks/useHaptics";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { useSuccessPop } from "@/hooks/useSuccessAnimation";
import {
  LOADING_ANNOUNCEMENT_DELAY_MS,
  useDelayedLoadingAnnouncement,
} from "@/hooks/useDelayedLoadingAnnouncement";
import {
  useReceiptScan,
  useReceiptConfirm,
  type ReceiptAnalysisResult,
  type ReceiptItem,
} from "@/hooks/useReceiptScan";
import { parseReceiptItemsFromOCR } from "@/lib/receipt-ocr-parser";
import {
  shouldReplaceWithAIReceipt,
  mergeReceiptItems,
} from "./receipt-review-utils";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  withOpacity,
} from "@/constants/theme";
import { parseDecimalInput } from "@/lib/number-input";
import { useToast } from "@/context/ToastContext";
import { formatPantryFullSkipped } from "@/lib/log-success";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "@/navigation/RootStackNavigator";

interface EditableItem extends ReceiptItem {
  id: string;
}

// hardcoded — decorative per-category dot beside a text label (meaning is carried
// by the label, so no text-contrast requirement); a deliberate fixed palette.
const CATEGORY_COLORS: Record<string, string> = {
  produce: "#4CAF50", // hardcoded
  meat: "#E53935", // hardcoded
  seafood: "#1E88E5", // hardcoded
  dairy: "#FFC107", // hardcoded
  bakery: "#8D6E63", // hardcoded
  grains: "#FF9800", // hardcoded
  canned: "#78909C", // hardcoded
  condiments: "#AB47BC", // hardcoded
  spices: "#F44336", // hardcoded
  frozen: "#42A5F5", // hardcoded
  beverages: "#26A69A", // hardcoded
  snacks: "#FFB300", // hardcoded
  other: "#9E9E9E", // hardcoded
};

function ItemSeparator({ color }: { color: string }) {
  return <View style={[styles.separator, { backgroundColor: color }]} />;
}

export default function ReceiptReviewScreen() {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const listTop = useHeaderContentInset();
  const keyboardPush = useKeyboardPush();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { trigger: triggerCheckPop, animatedStyle: checkPopStyle } =
    useSuccessPop(1.4);
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, "ReceiptReview">>();

  const { photoUris, ocrTexts } = route.params;
  const scan = useReceiptScan(photoUris);
  // Done with this receipt only once it was added: were it still being read,
  // its pill would offer the same food again later.
  const confirmMutation = useReceiptConfirm(scan.stop);
  const toast = useToast();

  // Local OCR parse for an instant skeleton preview, while the AI reads. Not
  // when the AI is done already: the page was opened from the pill.
  const [localPreview] = useState(() => {
    if (scan.result || !ocrTexts || ocrTexts.length === 0) return null;
    const parsed = parseReceiptItemsFromOCR(ocrTexts);
    if (parsed.confidence < 0.5 || parsed.items.length === 0) return null;
    return {
      localItems: parsed.items,
      items: parsed.items.map(
        (item, i): EditableItem => ({
          name: item.rawName,
          originalName: item.rawName,
          quantity: item.quantity,
          unit: "each",
          category: "other",
          isFood: true,
          estimatedShelfLifeDays: 7,
          confidence: 0.5,
          id: `local-${i}-${item.rawName}`,
        }),
      ),
    };
  });
  const [items, setItems] = useState<EditableItem[]>(
    () => localPreview?.items ?? [],
  );
  // Text the person is typing in each quantity box, keyed by item id. Absent
  // = show the committed quantity. Lets "1." and "" survive mid-edit.
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [isPartial, setIsPartial] = useState(false);
  const [showMealPlanPrompt, setShowMealPlanPrompt] = useState(false);
  const [showUpdatedToast, setShowUpdatedToast] = useState(false);

  // The success view mounts with this state, so the pop fires from an effect:
  // a shared-value write before the Animated.View's first commit is lost
  // (docs/solutions/logic-errors/reanimated-shared-value-write-before-first-
  // commit-is-lost-2026-09-29.md). The pop carries the Success haptic, and
  // the swapped-in view has no live region, so announce on both platforms.
  // Once only: triggerCheckPop's identity changes if reduced motion flips.
  const hasPoppedRef = useRef(false);
  useEffect(() => {
    if (!showMealPlanPrompt || hasPoppedRef.current) return;
    hasPoppedRef.current = true;
    triggerCheckPop();
    AccessibilityInfo.announceForAccessibility("Items added to pantry");
  }, [showMealPlanPrompt, triggerCheckPop]);

  // Take over what was read, once: from here on the person changes it.
  const [taken, setTaken] = useState<ReceiptAnalysisResult | null>(null);
  if (scan.result && scan.result !== taken) {
    const { result } = scan;
    setTaken(result);
    if (
      !localPreview ||
      shouldReplaceWithAIReceipt(localPreview.localItems, result)
    ) {
      setItems(
        mergeReceiptItems(result.items).map((item, i) => ({
          ...item,
          id: `${i}-${item.name}`,
        })),
      );
      setIsPartial(result.isPartialExtraction);
      if (localPreview) setShowUpdatedToast(true);
    }
  }

  useEffect(() => {
    if (!showUpdatedToast) return;
    // The toast's live region covers Android only.
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility("Updated with AI analysis");
    }
    const timer = setTimeout(() => setShowUpdatedToast(false), 3000);
    return () => clearTimeout(timer);
  }, [showUpdatedToast]);

  const failure = scan.busy
    ? {
        title: "Your last receipt is still being read",
        next: "Try again in a moment",
      }
    : {
        title: "Could not read the receipt",
        next: "Try again, or take a clearer photo with good lighting",
      };
  const sayFailure = useEffectEvent(() => {
    // Under another page, the pill says it.
    if (!navigation.isFocused()) return;
    if (localPreview) {
      toast.error(
        "Couldn't finish reading your receipt. Check the list before you add it.",
      );
    } else {
      // No live region on the failure page.
      AccessibilityInfo.announceForAccessibility(
        `${failure.title}. ${failure.next}.`,
      );
    }
  });
  // One that was there when the page opened, from its pill, waits: VoiceOver
  // moves to the new page first and would talk over it.
  const openedFailedRef = useRef(scan.state === "failed");
  useEffect(() => {
    const opened = openedFailedRef.current;
    if (scan.state !== "failed") {
      openedFailedRef.current = false;
      return;
    }
    if (!opened) return sayFailure();
    const timer = setTimeout(sayFailure, LOADING_ANNOUNCEMENT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [scan.state]);

  const handleRemoveItem = useCallback(
    (id: string) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      setItems((prev) => prev.filter((item) => item.id !== id));
    },
    [haptics],
  );

  const handleUpdateName = useCallback((id: string, name: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, name } : item)),
    );
  }, []);

  const handleUpdateQuantity = useCallback((id: string, qty: string) => {
    setQtyDrafts((prev) => ({ ...prev, [id]: qty }));
    const num = parseDecimalInput(qty);
    if (num !== null && num >= 0) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, quantity: num } : item,
        ),
      );
    }
  }, []);

  // Drop the draft so the box shows the committed quantity again (restores an
  // emptied or rejected draft; normalises "1." to "1").
  const handleQuantityBlur = useCallback((id: string) => {
    setQtyDrafts((prev) => {
      if (!(id in prev)) return prev;
      const { [id]: _dropped, ...rest } = prev;
      return rest;
    });
  }, []);

  const handleConfirm = useCallback(() => {
    if (items.length === 0) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Heavy);

    const confirmItems = items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      category: item.category,
      estimatedShelfLifeDays: item.estimatedShelfLifeDays,
    }));

    confirmMutation.mutate(confirmItems, {
      onSuccess: (result) => {
        if (result.skipped && result.skipped > 0) {
          toast.info(formatPantryFullSkipped(result.skipped));
        }
        setShowMealPlanPrompt(true);
      },
    });
  }, [items, haptics, confirmMutation, toast]);

  const renderItem = useCallback(
    ({ item }: { item: EditableItem }) => {
      const catColor = CATEGORY_COLORS[item.category] || CATEGORY_COLORS.other;
      const expiryDays = item.estimatedShelfLifeDays;

      return (
        <SwipeableRow
          rightAction={{
            icon: "trash-2",
            label: "Remove",
            backgroundColor: theme.errorSolid,
            onAction: () => handleRemoveItem(item.id),
          }}
        >
          <View
            style={[
              styles.itemRow,
              { backgroundColor: theme.backgroundSecondary },
            ]}
          >
            <View style={styles.itemMain}>
              <FocusTextInput
                // Reads as words in the list until it is tapped.
                outline="focus"
                style={[styles.itemName, { color: theme.text }]}
                value={item.name}
                onChangeText={(text) => handleUpdateName(item.id, text)}
                placeholderTextColor={theme.textSecondary}
                accessibilityLabel={`Item name: ${item.name}`}
              />
              <ThemedText
                style={[styles.originalName, { color: theme.textSecondary }]}
                numberOfLines={1}
              >
                {item.originalName}
              </ThemedText>
            </View>

            <View style={styles.itemMeta}>
              <FocusTextInput
                style={[
                  styles.qtyInput,
                  {
                    color: theme.text,
                    borderColor: withOpacity(theme.text, 0.15),
                  },
                ]}
                value={qtyDrafts[item.id] ?? String(item.quantity)}
                onChangeText={(text) => handleUpdateQuantity(item.id, text)}
                onBlur={() => handleQuantityBlur(item.id)}
                keyboardType="numeric"
                // No floating label here, so the name carries the unit.
                accessibilityLabel={`Quantity for ${item.name}, ${item.unit}`}
              />
              {/* The unit is always visible right after the box (spec §5.4);
                  the box's name already says it, so it is not read twice. */}
              <ThemedText
                type="small"
                style={{ color: theme.textSecondary }}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                testID={`receipt-qty-unit-${item.name}`}
              >
                {item.unit}
              </ThemedText>

              <View
                style={[
                  styles.badge,
                  { backgroundColor: withOpacity(catColor, 0.15) },
                ]}
              >
                <ThemedText style={[styles.badgeText, { color: catColor }]}>
                  {item.category}
                </ThemedText>
              </View>

              <View
                style={[
                  styles.badge,
                  { backgroundColor: withOpacity(theme.textSecondary, 0.1) },
                ]}
              >
                <ThemedText
                  style={[styles.badgeText, { color: theme.textSecondary }]}
                >
                  ~{expiryDays}d
                </ThemedText>
              </View>
            </View>
          </View>
        </SwipeableRow>
      );
    },
    [
      theme.errorSolid,
      theme.backgroundSecondary,
      theme.text,
      theme.textSecondary,
      handleRemoveItem,
      handleUpdateName,
      handleUpdateQuantity,
      handleQuantityBlur,
      qtyDrafts,
    ],
  );

  const separatorColor = useMemo(
    () => withOpacity(theme.text, 0.08),
    [theme.text],
  );
  const renderSeparator = useCallback(
    () => <ItemSeparator color={separatorColor} />,
    [separatorColor],
  );

  const isWaiting = scan.state === "waiting";
  const isBlockingLoad =
    (isWaiting || scan.state === "reading") && items.length === 0;
  useDelayedLoadingAnnouncement(
    isBlockingLoad,
    isWaiting
      ? "Your last receipt is still being read. This one is next."
      : undefined,
  );

  // Loading state — only block if no local preview items yet
  if (isBlockingLoad) {
    return (
      <View
        accessibilityViewIsModal
        style={[
          styles.centered,
          { backgroundColor: theme.backgroundDefault, paddingTop: insets.top },
        ]}
      >
        <ActivityIndicator size="large" color={theme.link} />
        <ThemedText
          style={[styles.loadingText, { color: theme.textSecondary }]}
        >
          {isWaiting
            ? "Your last receipt is still being read"
            : "Analyzing receipt..."}
        </ThemedText>
        <ThemedText
          style={[styles.loadingSubtext, { color: theme.textSecondary }]}
        >
          {isWaiting ? "This one is next" : "This may take a few seconds"}
        </ThemedText>
      </View>
    );
  }

  // Error / failed state — only show when no local OCR items are available as fallback
  if (
    (scan.state === "failed" || scan.state === "stopped") &&
    items.length === 0
  ) {
    return (
      <View
        accessibilityViewIsModal
        style={[
          styles.centered,
          { backgroundColor: theme.backgroundDefault, paddingTop: insets.top },
        ]}
      >
        <Feather name="alert-circle" size={48} color={theme.error} />
        <ThemedText style={[styles.errorText, { color: theme.text }]}>
          {failure.title}
        </ThemedText>
        <ThemedText
          style={[styles.errorSubtext, { color: theme.textSecondary }]}
        >
          {failure.next}
        </ThemedText>
        <Pressable
          onPress={scan.retry}
          style={[styles.retryButton, { backgroundColor: theme.text }]}
          accessibilityRole="button"
          accessibilityLabel="Try again"
        >
          <ThemedText
            style={{
              color: theme.backgroundRoot,
              fontFamily: FontFamily.semiBold,
            }}
          >
            Try Again
          </ThemedText>
        </Pressable>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.skipButton}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ThemedText
            style={{
              color: theme.textSecondary,
              fontFamily: FontFamily.medium,
            }}
          >
            Go Back
          </ThemedText>
        </Pressable>
      </View>
    );
  }

  // Success — prompt to generate meal plan
  if (showMealPlanPrompt) {
    return (
      <View
        accessibilityViewIsModal
        style={[
          styles.centered,
          { backgroundColor: theme.backgroundDefault, paddingTop: insets.top },
        ]}
      >
        <Animated.View style={checkPopStyle}>
          <Feather name="check-circle" size={48} color={theme.link} />
        </Animated.View>
        <ThemedText style={[styles.errorText, { color: theme.text }]}>
          Items added to pantry!
        </ThemedText>
        <ThemedText
          style={[styles.errorSubtext, { color: theme.textSecondary }]}
        >
          Would you like to generate a meal plan from your groceries?
        </ThemedText>
        <Pressable
          onPress={() => navigation.replace("ReceiptMealPlan", {})}
          style={[styles.retryButton, { backgroundColor: theme.text }]}
          accessibilityRole="button"
          accessibilityLabel="Generate meal plan"
        >
          <ThemedText
            style={{
              color: theme.backgroundRoot,
              fontFamily: FontFamily.semiBold,
            }}
          >
            Plan Meals
          </ThemedText>
        </Pressable>
        <Pressable
          onPress={() => navigation.popToTop()}
          style={[styles.skipButton]}
          accessibilityRole="button"
          accessibilityLabel="Skip and go home"
        >
          <ThemedText
            style={{
              color: theme.textSecondary,
              fontFamily: FontFamily.medium,
            }}
          >
            Skip
          </ThemedText>
        </Pressable>
      </View>
    );
  }

  // No items extracted
  if (scan.state === "ready" && items.length === 0) {
    return (
      <View
        accessibilityViewIsModal
        style={[
          styles.centered,
          { backgroundColor: theme.backgroundDefault, paddingTop: insets.top },
        ]}
      >
        <Feather name="shopping-bag" size={48} color={theme.textSecondary} />
        <ThemedText style={[styles.errorText, { color: theme.text }]}>
          No food items found
        </ThemedText>
        <ThemedText
          style={[styles.errorSubtext, { color: theme.textSecondary }]}
        >
          The receipt might not contain recognizable food items
        </ThemedText>
        <Pressable
          onPress={() => navigation.goBack()}
          style={[styles.retryButton, { backgroundColor: theme.text }]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ThemedText
            style={{
              color: theme.backgroundRoot,
              fontFamily: FontFamily.semiBold,
            }}
          >
            Go Back
          </ThemedText>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { backgroundColor: theme.backgroundDefault, paddingTop: listTop },
      ]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={headerHeight + keyboardPush}
      accessibilityViewIsModal
    >
      {/* Partial extraction warning */}
      {isPartial && (
        <View
          style={[
            styles.warningBanner,
            { backgroundColor: withOpacity(theme.warning, 0.15) },
          ]}
        >
          <Feather name="alert-triangle" size={16} color={theme.warning} />
          <ThemedText
            style={[styles.warningText, { color: theme.badgeWarningText }]}
          >
            Some items may be missing — check the list
          </ThemedText>
        </View>
      )}

      <FlatList
        {...FLATLIST_DEFAULTS}
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={renderSeparator}
      />

      {/* AI-updated toast */}
      {showUpdatedToast && (
        <Animated.View
          entering={FadeInUp}
          style={[styles.toast, { backgroundColor: theme.accentSolid }]}
          accessibilityLiveRegion="polite"
        >
          <ThemedText style={[styles.toastText, { color: theme.onAccent }]}>
            Updated with AI analysis
          </ThemedText>
        </Animated.View>
      )}

      {/* Bottom action bar */}
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: theme.backgroundSecondary,
            paddingBottom: insets.bottom + Spacing.sm,
            borderTopColor: withOpacity(theme.text, 0.08),
          },
        ]}
      >
        <Pressable
          onPress={handleConfirm}
          disabled={confirmMutation.isPending || items.length === 0}
          style={[
            styles.confirmButton,
            {
              backgroundColor: theme.text,
              opacity: confirmMutation.isPending ? 0.6 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Add ${items.length} items to pantry`}
          accessibilityState={{
            disabled: confirmMutation.isPending || items.length === 0,
          }}
        >
          {confirmMutation.isPending ? (
            <ActivityIndicator size="small" color={theme.backgroundRoot} />
          ) : (
            <ThemedText
              style={[styles.confirmText, { color: theme.backgroundRoot }]}
            >
              Add to Pantry ({items.length} items)
            </ThemedText>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.xl,
  },
  loadingText: {
    fontSize: 17,
    fontFamily: FontFamily.semiBold,
    marginTop: Spacing.lg,
  },
  loadingSubtext: {
    fontSize: 14,
    marginTop: Spacing.xs,
  },
  errorText: {
    fontSize: 17,
    fontFamily: FontFamily.semiBold,
    marginTop: Spacing.lg,
    textAlign: "center",
  },
  errorSubtext: {
    fontSize: 14,
    marginTop: Spacing.xs,
    textAlign: "center",
  },
  retryButton: {
    marginTop: Spacing.xl,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  skipButton: {
    minHeight: 44,
    justifyContent: "center",
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.xl,
  },
  warningBanner: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
  },
  warningText: {
    fontSize: 13,
  },
  listContent: {
    paddingVertical: Spacing.sm,
  },
  separator: {
    height: 1,
    marginLeft: Spacing.md,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  itemMain: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  // Rounded at rest-invisible field shape so the focus ring follows a radius;
  // the inset is cancelled by the negative margin so the text does not move.
  itemName: {
    fontSize: 15,
    fontFamily: FontFamily.medium,
    borderRadius: BorderRadius.xs,
    paddingHorizontal: 4,
    marginHorizontal: -4,
  },
  originalName: {
    fontSize: 12,
    marginTop: 2,
  },
  itemMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  qtyInput: {
    width: 40,
    fontSize: 14,
    textAlign: "center",
    borderWidth: 1,
    borderRadius: BorderRadius.sm,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: BorderRadius.sm,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: FontFamily.semiBold,
  },
  bottomBar: {
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderTopWidth: 1,
  },
  confirmButton: {
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
    alignItems: "center",
  },
  confirmText: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  toast: {
    position: "absolute",
    bottom: 100,
    alignSelf: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  toastText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
});
