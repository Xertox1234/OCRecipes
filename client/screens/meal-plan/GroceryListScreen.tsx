import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Platform,
  StyleSheet,
  View,
  Pressable,
  SectionList,
  RefreshControl,
  Share,
  type TextInputInstance,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { FocusTextInput } from "@/components/FocusTextInput";
import { InlineMicButton } from "@/components/InlineMicButton";
import { useVoiceField } from "@/hooks/useVoiceField";
import { useHeaderHeight } from "@react-navigation/elements";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { useAccessibility } from "@/hooks/useAccessibility";

import { ThemedText } from "@/components/ThemedText";
import { SwipeableRow } from "@/components/SwipeableRow";
import { SkeletonBox, SkeletonProvider } from "@/components/SkeletonLoader";
import { IngredientIcon } from "@/components/IngredientIcon";
import { EmptyState } from "@/components/EmptyState";
import { useTheme } from "@/hooks/useTheme";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { useHaptics } from "@/hooks/useHaptics";
import { ApiError } from "@/lib/api-error";
import { useToast } from "@/context/ToastContext";
import {
  formatGroceryListFullSkipped,
  formatPantryFullSkipped,
} from "@/lib/log-success";
import { formatGroceryListTitle } from "@/lib/format";
import {
  formatGroceryAmount,
  stepGroceryAmount,
} from "@shared/lib/grocery-amount";
import { GroceryAmountPicker } from "@/components/GroceryAmountPicker";
import {
  spokenGroceryAmount,
  type GroceryAmountChoice,
} from "@/components/grocery-amount-utils";
import { buildGroceryAdd } from "./grocery-add-utils";
import { groceryMenuOptions } from "./grocery-remove-utils";
import { useGroceryRemoval } from "@/hooks/useGroceryRemoval";
import {
  GROCERY_UNDO_BAR_HEIGHT,
  GroceryUndoBar,
} from "@/components/GroceryUndoBar";
import { usePremiumContext } from "@/context/PremiumContext";
import {
  Spacing,
  BorderRadius,
  FontFamily,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
} from "@/constants/theme";
import { FLATLIST_DEFAULTS } from "@/constants/performance";
import {
  useGroceryListDetail,
  useToggleGroceryItem,
  useAddManualGroceryItem,
  useAddGroceryItemToPantry,
  useUpdateGroceryItemAmount,
} from "@/hooks/useGroceryList";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { GroceryListItem } from "@shared/schema";
import { MAX_GROCERY_AMOUNT } from "@shared/constants/grocery";

/** Whether a step lands within what the list can hold. */
function withinGroceryCap(amount: { quantity: number; count: number }) {
  return (
    amount.quantity <= MAX_GROCERY_AMOUNT && amount.count <= MAX_GROCERY_AMOUNT
  );
}

type GroceryListScreenRoute = RouteProp<MealPlanStackParamList, "GroceryList">;

/** − or +: a 44 pt target around a small round button. */
function AmountStepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "minus" | "plus";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    // Not `disabled`: a disabled Pressable refuses the touch, which then
    // falls through to the row and ticks the item. The caller ignores it.
    <Pressable
      onPress={onPress}
      style={styles.stepButton}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <View
        style={[
          styles.stepCircle,
          { borderColor: withOpacity(theme.text, disabled ? 0.12 : 0.3) },
        ]}
      >
        <Feather
          name={icon}
          size={14}
          color={disabled ? withOpacity(theme.text, 0.3) : theme.text}
        />
      </View>
    </Pressable>
  );
}

function GroceryItemRow({
  item,
  listId,
  onChecked,
  onToggle,
  onStep,
  onOpenAmount,
  completesList = false,
}: {
  item: GroceryListItem;
  listId: number;
  onChecked?: (item: GroceryListItem) => void;
  /** Any tap on the row; the screen closes its Undo bar on it. */
  onToggle?: () => void;
  /** − (-1) or + (1) on the row's amount. */
  onStep: (item: GroceryListItem, step: 1 | -1) => void;
  /** The Amount ▾ picker for this row. */
  onOpenAmount: (item: GroceryListItem) => void;
  /** True when this is the only unchecked item: checking it finishes the list. */
  completesList?: boolean;
}) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { reducedMotion } = useAccessibility();
  const toggleMutation = useToggleGroceryItem();

  // Strikethrough animation: progress 0 → 1 draws a line across the name
  const strikeProgress = useSharedValue(item.isChecked ? 1 : 0);
  // The name's measured width, in points. A percentage width on the absolute
  // line resolved against the whole row, not the shrink-wrapped name (QA #21).
  const [nameWidth, setNameWidth] = useState(0);

  const handleToggle = useCallback(() => {
    onToggle?.();
    const willBeChecked = !item.isChecked;
    // The toggle is optimistic, so the "All done!" footer appears at tap —
    // finishing the list is a Success moment there, instead of the tick.
    // EmptyState has no live region, so announce on both platforms.
    if (willBeChecked && completesList) {
      haptics.notification(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(
        "All done! Everything on your list is checked off.",
      );
    } else {
      haptics.selection();
    }
    toggleMutation.mutate(
      {
        listId,
        itemId: item.id,
        isChecked: willBeChecked,
      },
      {
        onSuccess: () => {
          if (willBeChecked) {
            strikeProgress.value = reducedMotion
              ? 1
              : withTiming(1, { duration: 250 });
            onChecked?.(item);
          } else {
            strikeProgress.value = 0;
          }
        },
      },
    );
  }, [
    haptics,
    completesList,
    toggleMutation,
    listId,
    item,
    onChecked,
    onToggle,
    strikeProgress,
    reducedMotion,
  ]);

  const strikethroughStyle = useAnimatedStyle(() => ({
    width: strikeProgress.value * nameWidth,
  }));

  const quantityStr = formatGroceryAmount(item) ?? "";
  const spokenAmount = spokenGroceryAmount(item);
  // − stops at 1 (or at a smaller generated amount): nothing to take off.
  const less = stepGroceryAmount(item, -1);
  const canLess =
    !!quantityStr &&
    (less.count !== (item.count ?? 1) ||
      less.quantity !== parseFloat(item.quantity ?? ""));
  // + stops at the largest amount the server accepts.
  const canMore = !!quantityStr && withinGroceryCap(stepGroceryAmount(item, 1));
  const step = (direction: 1 | -1) => {
    if (direction === -1 && !canLess) return;
    if (direction === 1 && !canMore) return;
    onStep(item, direction);
  };

  return (
    <Pressable
      onPress={handleToggle}
      style={styles.itemRow}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.isChecked ?? false }}
      accessibilityLabel={`${item.name}${spokenAmount ? `, ${spokenAmount}` : ""}${item.addedToPantry ? ", added to pantry" : ""}`}
      // The row is one focusable element, so the buttons inside it are
      // reached as actions by VoiceOver and TalkBack.
      accessibilityActions={
        quantityStr
          ? [
              ...(canMore ? [{ name: "more", label: "More" }] : []),
              ...(canLess ? [{ name: "less", label: "Less" }] : []),
              { name: "amount", label: "Change amount" },
            ]
          : [{ name: "amount", label: "Set amount" }]
      }
      onAccessibilityAction={(event) => {
        const action = event.nativeEvent.actionName;
        if (action === "more") step(1);
        else if (action === "less") step(-1);
        else if (action === "amount") onOpenAmount(item);
      }}
    >
      <View
        style={[
          styles.checkbox,
          {
            borderColor: item.isChecked
              ? theme.accentSolid
              : withOpacity(theme.text, 0.3),
            backgroundColor: item.isChecked ? theme.accentSolid : "transparent",
          },
        ]}
      >
        {item.isChecked && (
          <Feather name="check" size={12} color={theme.buttonText} />
        )}
      </View>
      <IngredientIcon
        name={item.name}
        category={item.category ?? undefined}
        size={24}
      />
      <View style={styles.itemContent}>
        <View
          style={styles.itemNameContainer}
          onLayout={(e) => setNameWidth(e.nativeEvent.layout.width)}
          testID={`grocery-item-name-${item.id}`}
        >
          <ThemedText
            style={[
              styles.itemName,
              item.isChecked && { color: theme.textSecondary },
            ]}
            numberOfLines={1}
          >
            {item.name}
          </ThemedText>
          <Animated.View
            style={[
              styles.strikethroughLine,
              { backgroundColor: theme.textSecondary },
              strikethroughStyle,
            ]}
            pointerEvents="none"
            testID={`grocery-item-strike-${item.id}`}
          />
        </View>
        {/* Under the name, so at large text sizes it wraps, never clips. */}
        {quantityStr ? (
          <View style={styles.amountRow}>
            <AmountStepButton
              icon="minus"
              label={`Less ${item.name}`}
              disabled={!canLess}
              onPress={() => step(-1)}
            />
            <Pressable
              onPress={() => onOpenAmount(item)}
              style={styles.amountButton}
              accessibilityRole="button"
              accessibilityLabel={`Change amount for ${item.name}, ${quantityStr}`}
            >
              <ThemedText
                style={[styles.itemQuantity, { color: theme.textSecondary }]}
              >
                {quantityStr}
              </ThemedText>
            </Pressable>
            <AmountStepButton
              icon="plus"
              label={`More ${item.name}`}
              disabled={!canMore}
              onPress={() => step(1)}
            />
          </View>
        ) : (
          <Pressable
            onPress={() => onOpenAmount(item)}
            style={[styles.amountButton, styles.setAmountButton]}
            accessibilityRole="button"
            accessibilityLabel={`Set amount for ${item.name}`}
          >
            <ThemedText style={[styles.setAmountText, { color: theme.link }]}>
              Amount
            </ThemedText>
            <Feather name="chevron-down" size={14} color={theme.link} />
          </Pressable>
        )}
      </View>
      {item.addedToPantry && (
        <Feather name="home" size={14} color={theme.success} />
      )}
      {item.isManual && (
        <View
          style={[
            styles.manualBadge,
            {
              backgroundColor: withOpacity(theme.link, LINK_TEXT_TINT_OPACITY),
            },
          ]}
        >
          <ThemedText style={[styles.manualBadgeText, { color: theme.link }]}>
            manual
          </ThemedText>
        </View>
      )}
    </Pressable>
  );
}

export default function GroceryListScreen() {
  const navigation =
    useNavigation<NativeStackNavigationProp<MealPlanStackParamList>>();
  const route = useRoute<GroceryListScreenRoute>();
  const { listId } = route.params;
  const headerHeight = useHeaderHeight();
  const bottomBudget = useBottomBudget();
  const { theme } = useTheme();
  const haptics = useHaptics();
  const { features } = usePremiumContext();
  const addItemRef = useRef<TextInputInstance>(null);

  const {
    data: list,
    isLoading,
    isError,
    error,
    isRefetching,
    refetch,
  } = useGroceryListDetail(listId);

  // The detail queryFn throws an `ApiError` carrying the server's machine-readable
  // `code`; a `NOT_FOUND` is a genuine "not found", anything else (network, 5xx) is
  // a transient error worth retrying. Branching on `.code` rather than the message
  // string avoids the fragile `"404"`-vs-`"404: …"` mismatch.
  const isNotFound =
    isError && error instanceof ApiError && error.code === "NOT_FOUND";
  const addItemMutation = useAddManualGroceryItem();
  const addToPantryMutation = useAddGroceryItemToPantry();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { mutate: updateAmount } = useUpdateGroceryItemAmount({
    onFailed: () => toast.error("Couldn't change the amount. Try again."),
  });
  // The row whose Amount picker is open.
  const [amountItem, setAmountItem] = useState<GroceryListItem | null>(null);
  const { undo, dismissUndo, removeItem, clearItems, undoRemoval, isUndoing } =
    useGroceryRemoval(listId);
  const addToPantry = useCallback(
    (itemId: number) => {
      dismissUndo();
      addToPantryMutation.mutate(
        { listId, itemId },
        {
          onError: (err) => {
            if (err instanceof ApiError && err.code === "LIMIT_REACHED") {
              toast.info(formatPantryFullSkipped(1));
            }
          },
        },
      );
    },
    [addToPantryMutation, dismissUndo, listId, toast],
  );

  const [newItemName, setNewItemName] = useState("");

  // Voice input REPLACES the single-value field with the dictated words.
  const {
    isListening,
    volume,
    error: speechError,
    toggle: toggleVoice,
    release: releaseVoice,
  } = useVoiceField({ onTranscript: setNewItemName });
  useEffect(() => {
    if (speechError) toast.error(speechError);
  }, [speechError, toast]);
  const handleVoicePress = useCallback(() => {
    haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
    toggleVoice();
  }, [haptics, toggleVoice]);

  const [pantryPromptItem, setPantryPromptItem] =
    useState<GroceryListItem | null>(null);

  useEffect(() => {
    if (pantryPromptItem && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(
        `Add ${pantryPromptItem.name} to pantry?`,
      );
    }
  }, [pantryPromptItem]);

  // What the typed text will become: the fields to send and the hint line,
  // including when it joins a row already on the list.
  const rows = list?.items;
  const addPreview = buildGroceryAdd(newItemName, rows);

  const handleAddItem = useCallback(() => {
    const add = buildGroceryAdd(newItemName, rows);
    if (!add) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    releaseVoice();
    dismissUndo();
    addItemMutation.mutate(
      { listId, ...add.fields },
      {
        onSuccess: (item) => {
          setNewItemName("");
          // A bump changes a row out of sight of the add box: say so.
          if (item.bumped) {
            const amount = spokenGroceryAmount(item);
            AccessibilityInfo.announceForAccessibility(
              `${item.name}${amount ? `, now ${amount}` : ""}`,
            );
          }
        },
        // A 4xx skips the global error toast, so a full list says so here.
        onError: (err) => {
          if (err instanceof ApiError && err.code === "LIMIT_REACHED") {
            toast.info(formatGroceryListFullSkipped(1));
          }
        },
      },
    );
  }, [
    haptics,
    addItemMutation,
    listId,
    newItemName,
    rows,
    releaseVoice,
    dismissUndo,
    toast,
  ]);

  const handleStep = useCallback(
    (item: GroceryListItem, direction: 1 | -1) => {
      // Step from the cache, which holds every earlier tap's amount, not
      // from the row as last drawn: quick taps can land before a re-render.
      const latest =
        queryClient
          .getQueryData<{
            items: GroceryListItem[];
          }>(["/api/meal-plan/grocery-lists", listId])
          ?.items.find((i) => i.id === item.id) ?? item;
      const next = stepGroceryAmount(latest, direction);
      if (!withinGroceryCap(next)) return;
      dismissUndo();
      haptics.selection();
      updateAmount({ listId, itemId: item.id, ...next });
      AccessibilityInfo.announceForAccessibility(
        `${item.name}, ${spokenGroceryAmount(next) ?? ""}`,
      );
    },
    [dismissUndo, haptics, listId, queryClient, updateAmount],
  );

  const handleOpenAmount = useCallback(
    (item: GroceryListItem) => {
      dismissUndo();
      setPantryPromptItem(null);
      setAmountItem(item);
    },
    [dismissUndo],
  );

  // A pick from the Amount picker is also the item's usual amount (ruling E).
  const handlePickAmount = useCallback(
    (amount: GroceryAmountChoice) => {
      if (!amountItem) return;
      haptics.impact(Haptics.ImpactFeedbackStyle.Light);
      updateAmount({
        listId,
        itemId: amountItem.id,
        ...amount,
        remember: true,
      });
      AccessibilityInfo.announceForAccessibility(
        `${amountItem.name}, ${spokenGroceryAmount(amount) ?? ""}`,
      );
      setAmountItem(null);
    },
    [amountItem, haptics, listId, updateAmount],
  );

  const handleRemoveItem = useCallback(
    (item: GroceryListItem) => {
      haptics.impact(Haptics.ImpactFeedbackStyle.Medium);
      // The Undo bar takes the prompt's place; a hidden prompt would time
      // out unseen or come back after Undo.
      setPantryPromptItem(null);
      removeItem(item);
    },
    [haptics, removeItem],
  );

  const handleOptionsMenu = useCallback(() => {
    if (!list) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    const { canClearChecked, canClearAll } = groceryMenuOptions(list.items);
    const confirmClearAll = () =>
      Alert.alert(
        "Clear all items?",
        "Every item comes off this list. This can't be undone.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Clear all",
            style: "destructive",
            onPress: () => {
              setPantryPromptItem(null);
              clearItems("all");
            },
          },
        ],
      );
    Alert.alert("List options", undefined, [
      ...(canClearChecked
        ? [
            {
              text: "Clear ticked items",
              onPress: () => {
                setPantryPromptItem(null);
                clearItems("checked");
              },
            },
          ]
        : []),
      ...(canClearAll
        ? [
            {
              text: "Clear all items…",
              style: "destructive" as const,
              onPress: confirmClearAll,
            },
          ]
        : []),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [clearItems, haptics, list]);

  const handleItemChecked = useCallback(
    (item: GroceryListItem) => {
      if (!features.pantryTracking || item.addedToPantry) return;
      setPantryPromptItem(item);
    },
    [features.pantryTracking],
  );

  const handleAddToPantry = useCallback(() => {
    if (!pantryPromptItem) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    addToPantry(pantryPromptItem.id);
    setPantryPromptItem(null);
  }, [haptics, addToPantry, pantryPromptItem]);

  const handleDismissPantryPrompt = useCallback(() => {
    setPantryPromptItem(null);
  }, []);

  // Auto-dismiss pantry snackbar after 5 seconds
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (pantryPromptItem) {
      dismissTimerRef.current = setTimeout(() => {
        setPantryPromptItem(null);
      }, 5000);
    }
    return () => clearTimeout(dismissTimerRef.current);
  }, [pantryPromptItem]);

  const handleShare = useCallback(async () => {
    if (!list) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);

    const lines: string[] = [formatGroceryListTitle(list.title), ""];
    const grouped = new Map<string, GroceryListItem[]>();
    for (const item of list.items) {
      const cat = item.category || "other";
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }

    for (const [category, items] of grouped) {
      lines.push(`## ${category.charAt(0).toUpperCase() + category.slice(1)}`);
      for (const item of items) {
        const check = item.isChecked ? "[x]" : "[ ]";
        const amount = formatGroceryAmount(item);
        const qty = amount ? ` (${amount})` : "";
        lines.push(`${check} ${item.name}${qty}`);
      }
      lines.push("");
    }

    await Share.share({ message: lines.join("\n") });
  }, [haptics, list]);

  // Group items by category for SectionList
  const listItems = list?.items;
  const sections = React.useMemo(() => {
    if (!listItems) return [];
    const grouped = new Map<string, GroceryListItem[]>();
    for (const item of listItems) {
      const cat = item.category || "other";
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }
    return Array.from(grouped.entries()).map(([title, data]) => ({
      title: title.charAt(0).toUpperCase() + title.slice(1),
      data,
    }));
  }, [listItems]);

  const allChecked =
    list?.items != null &&
    list.items.length > 0 &&
    list.items.every((i) => i.isChecked);
  const uncheckedCount = list?.items.filter((i) => !i.isChecked).length ?? 0;

  if (isLoading) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: headerHeight + Spacing.lg,
            backgroundColor: theme.backgroundRoot,
          },
        ]}
      >
        <SkeletonProvider>
          <View style={styles.skeletons}>
            <SkeletonBox width="60%" height={20} borderRadius={4} />
            <View style={{ height: Spacing.lg }} />
            {[1, 2, 3, 4, 5].map((i) => (
              <SkeletonBox
                key={i}
                width="100%"
                height={40}
                borderRadius={4}
                style={{ marginBottom: Spacing.sm }}
              />
            ))}
          </View>
        </SkeletonProvider>
      </View>
    );
  }

  // Transient load failure (network/5xx) — offer a retry instead of a
  // confident-wrong "not found".
  if (!list && isError && !isNotFound) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: headerHeight + Spacing.lg,
            backgroundColor: theme.backgroundRoot,
          },
        ]}
      >
        <EmptyState
          variant="temporary"
          icon="alert-circle"
          title="Couldn't load this list"
          description="Something went wrong. Check your connection and try again."
          actionLabel="Try Again"
          onAction={() => {
            void refetch();
          }}
        />
      </View>
    );
  }

  if (!list) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: headerHeight + Spacing.lg,
            backgroundColor: theme.backgroundRoot,
          },
        ]}
      >
        <ThemedText style={[styles.errorText, { color: theme.error }]}>
          Grocery list not found.
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundRoot }]}>
      {/* Batching/window defaults, but no clipping: rows slide with
          transforms and clipped rows are unreachable by screen readers
          (perf audit L1). */}
      <SectionList
        {...FLATLIST_DEFAULTS}
        removeClippedSubviews={false}
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <SwipeableRow
            leftAction={
              features.pantryTracking && !item.addedToPantry
                ? {
                    icon: "home",
                    label: "Pantry",
                    backgroundColor: theme.successSolid,
                    onAction: () => {
                      addToPantry(item.id);
                    },
                  }
                : undefined
            }
            // The other side is always Remove, with or without Pantry.
            rightAction={{
              icon: "trash-2",
              label: "Remove",
              backgroundColor: theme.errorSolid,
              onAction: () => handleRemoveItem(item),
            }}
          >
            <GroceryItemRow
              item={item}
              listId={listId}
              onChecked={handleItemChecked}
              onToggle={dismissUndo}
              onStep={handleStep}
              onOpenAmount={handleOpenAmount}
              completesList={!item.isChecked && uncheckedCount === 1}
            />
          </SwipeableRow>
        )}
        renderSectionHeader={({ section }) => (
          <View
            style={[
              styles.sectionHeader,
              { backgroundColor: theme.backgroundRoot },
            ]}
          >
            <View style={styles.sectionHeaderContent}>
              <IngredientIcon
                name={section.title}
                category={section.title.toLowerCase()}
                size={20}
              />
              <ThemedText
                accessibilityRole="header"
                style={styles.sectionTitle}
              >
                {section.title}
              </ThemedText>
            </View>
          </View>
        )}
        contentContainerStyle={{
          paddingTop: headerHeight + Spacing.md,
          paddingHorizontal: Spacing.lg,
          // The untimed Undo bar floats over the list's end: room for it, so
          // the last row stays reachable while it shows.
          paddingBottom:
            bottomBudget +
            Spacing.xl +
            (undo ? GROCERY_UNDO_BAR_HEIGHT + Spacing.md : 0),
        }}
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => refetch().then(() => haptics.impact())}
            progressViewOffset={headerHeight}
            tintColor={theme.link}
          />
        }
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <View style={styles.titleRow}>
              <ThemedText style={styles.listTitle} numberOfLines={2}>
                {formatGroceryListTitle(list.title)}
              </ThemedText>
              <Pressable
                onPress={handleShare}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Copy list to clipboard"
              >
                <Feather name="clipboard" size={20} color={theme.link} />
              </Pressable>
              {list.items.length > 0 && (
                <Pressable
                  onPress={handleOptionsMenu}
                  style={styles.optionsButton}
                  accessibilityRole="button"
                  accessibilityLabel="List options"
                >
                  <Feather
                    name="more-horizontal"
                    size={20}
                    color={theme.link}
                  />
                </Pressable>
              )}
            </View>
            <ThemedText
              style={[styles.itemCountText, { color: theme.textSecondary }]}
            >
              {list.items.length} {list.items.length === 1 ? "item" : "items"} -{" "}
              {list.items.filter((i) => i.isChecked).length} checked
            </ThemedText>
          </View>
        }
        ListFooterComponent={
          <>
            {allChecked && (
              <EmptyState
                variant="temporary"
                icon="check-circle"
                title="All done!"
                description="You've checked off everything on your list."
              />
            )}
            <View style={styles.addItemRow}>
              <FocusTextInput
                ref={addItemRef}
                label="Add item"
                style={[
                  styles.addItemInput,
                  {
                    color: theme.text,
                    borderColor: withOpacity(theme.text, 0.15),
                    backgroundColor: withOpacity(theme.text, 0.03),
                  },
                ]}
                value={newItemName}
                onChangeText={setNewItemName}
                placeholder="e.g. milk 2L"
                placeholderTextColor={theme.textSecondary}
                returnKeyType="done"
                onSubmitEditing={handleAddItem}
              />
              <InlineMicButton
                isListening={isListening}
                volume={volume}
                onPress={handleVoicePress}
                disabled={addItemMutation.isPending}
              />
              <Pressable
                onPress={handleAddItem}
                disabled={!newItemName.trim() || addItemMutation.isPending}
                style={[
                  styles.addItemButton,
                  {
                    backgroundColor: theme.accentSolid,
                    opacity:
                      !newItemName.trim() || addItemMutation.isPending
                        ? 0.4
                        : 1,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Add item to list"
              >
                <Feather name="plus" size={20} color={theme.buttonText} />
              </Pressable>
            </View>
            {addPreview ? (
              <ThemedText
                style={[styles.addItemHint, { color: theme.textSecondary }]}
              >
                {addPreview.hint}
              </ThemedText>
            ) : null}
          </>
        }
        ListEmptyComponent={
          <EmptyState
            variant="firstTime"
            icon="shopping-cart"
            title="No items yet"
            description="Generate a shopping list from your meal plan in one tap, or add items yourself."
            actionLabel="Build from Meal Plan"
            onAction={() =>
              // Tab-qualified: this screen is also registered in the Profile
              // stack, where a bare "MealPlanHome" resolves nowhere.
              navigation
                .getParent()
                ?.navigate("MealPlanTab", { screen: "MealPlanHome" })
            }
            secondaryLabel="or add items manually"
            onSecondaryAction={() => addItemRef.current?.focus()}
          />
        }
        stickySectionHeadersEnabled
      />
      <GroceryAmountPicker
        itemName={amountItem?.name ?? null}
        current={
          amountItem && formatGroceryAmount(amountItem) ? amountItem : null
        }
        onPick={handlePickAmount}
        onClose={() => setAmountItem(null)}
      />
      {undo && (
        <GroceryUndoBar
          message={undo.message}
          onUndo={undoRemoval}
          disabled={isUndoing}
          bottom={bottomBudget + Spacing.md}
        />
      )}
      {/* One bar at a time at the bottom: an Undo hides the pantry prompt
          (a tick, which brings the prompt, closes the Undo). */}
      {pantryPromptItem && !undo && (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.pantrySnackbar,
            {
              backgroundColor: theme.backgroundSecondary,
              bottom: bottomBudget + Spacing.md,
            },
          ]}
        >
          <ThemedText style={styles.pantrySnackbarText} numberOfLines={1}>
            Add {pantryPromptItem.name} to pantry?
          </ThemedText>
          <Pressable
            onPress={handleAddToPantry}
            style={[
              styles.pantrySnackbarBtn,
              { backgroundColor: theme.accentSolid },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Add ${pantryPromptItem.name} to pantry`}
          >
            <ThemedText
              style={[
                styles.pantrySnackbarBtnText,
                { color: theme.buttonText },
              ]}
            >
              Yes
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={handleDismissPantryPrompt}
            style={styles.pantrySnackbarDismiss}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          >
            <Feather name="x" size={18} color={theme.textSecondary} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  skeletons: {
    padding: Spacing.lg,
  },
  errorText: {
    textAlign: "center",
    padding: Spacing.lg,
  },
  listHeader: {
    marginBottom: Spacing.lg,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.xs,
  },
  listTitle: {
    fontSize: 20,
    fontFamily: FontFamily.bold,
    flex: 1,
    marginRight: Spacing.sm,
  },
  // A 44pt box; the negative margin keeps the title row's height.
  optionsButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: -Spacing.sm,
    marginLeft: Spacing.xs,
    marginRight: -Spacing.sm,
  },
  itemCountText: {
    fontSize: 13,
  },
  sectionHeader: {
    paddingVertical: Spacing.sm,
  },
  sectionHeaderContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  sectionTitle: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: Spacing.sm,
    gap: Spacing.md,
    minHeight: 44,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  itemContent: {
    flex: 1,
  },
  itemNameContainer: {
    position: "relative",
    // Shrink-wrap the name so the strike-through spans the text, not the row.
    alignSelf: "flex-start",
    justifyContent: "center",
  },
  itemName: {
    fontSize: 15,
    fontFamily: FontFamily.medium,
  },
  strikethroughLine: {
    position: "absolute",
    height: 1.5,
    left: 0,
    top: "50%",
  },
  itemQuantity: {
    fontSize: 12,
  },
  amountRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    // The 44 pt targets overhang the row's padding, not its height.
    marginVertical: -Spacing.xs,
    marginLeft: -Spacing.sm,
  },
  // 44 pt boxes, not hitSlop: the three sit side by side and would overlap.
  stepButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  stepCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  amountButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: Spacing.xs,
  },
  setAmountButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 2,
    marginVertical: -Spacing.xs,
    marginLeft: -Spacing.xs,
  },
  setAmountText: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  manualBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  manualBadgeText: {
    fontSize: 11,
    fontFamily: FontFamily.medium,
  },
  addItemHint: {
    fontSize: 13,
    marginTop: Spacing.xs,
  },
  addItemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  addItemInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: BorderRadius.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    fontSize: 14,
  },
  addItemButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pantrySnackbar: {
    position: "absolute",
    left: Spacing.lg,
    right: Spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    shadowColor: "#000", // hardcoded
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  pantrySnackbarText: {
    flex: 1,
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  pantrySnackbarBtn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.xs,
  },
  // 44pt box, not hitSlop (it would overlap the Yes button). Negative vertical
  // margin keeps the snackbar's height; the box still fits inside it.
  pantrySnackbarDismiss: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: -Spacing.sm,
    marginRight: -Spacing.sm,
  },
  pantrySnackbarBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
});
