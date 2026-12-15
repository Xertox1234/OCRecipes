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
import { formatGroceryAmount } from "@shared/lib/grocery-amount";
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
} from "@/hooks/useGroceryList";
import type { MealPlanStackParamList } from "@/navigation/MealPlanStackNavigator";
import type { GroceryListItem } from "@shared/schema";

type GroceryListScreenRoute = RouteProp<MealPlanStackParamList, "GroceryList">;

function GroceryItemRow({
  item,
  listId,
  onChecked,
  onToggle,
  completesList = false,
}: {
  item: GroceryListItem;
  listId: number;
  onChecked?: (item: GroceryListItem) => void;
  /** Any tap on the row; the screen closes its Undo bar on it. */
  onToggle?: () => void;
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

  return (
    <Pressable
      onPress={handleToggle}
      style={styles.itemRow}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.isChecked ?? false }}
      accessibilityLabel={`${item.name}${quantityStr ? `, ${quantityStr}` : ""}${item.addedToPantry ? ", added to pantry" : ""}`}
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
        {quantityStr ? (
          <ThemedText
            style={[styles.itemQuantity, { color: theme.textSecondary }]}
          >
            {quantityStr}
          </ThemedText>
        ) : null}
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

  // What the typed text will become: the fields to send and the hint line.
  const addPreview = buildGroceryAdd(newItemName);

  const handleAddItem = useCallback(() => {
    const add = buildGroceryAdd(newItemName);
    if (!add) return;
    haptics.impact(Haptics.ImpactFeedbackStyle.Light);
    releaseVoice();
    dismissUndo();
    addItemMutation.mutate(
      { listId, ...add.fields },
      {
        onSuccess: () => setNewItemName(""),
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
    releaseVoice,
    dismissUndo,
    toast,
  ]);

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
    marginTop: 1,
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
