/**
 * A whole grocery list over the Coach home, opened from its card (Coach v2
 * Phase 4, step 6): every item by aisle, and one button that puts the ticked
 * ones in the pantry. Nothing here calls the Coach.
 */
import React, { useContext, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import {
  Button,
  KitText,
  Receipt,
  SkeletonCard,
  useKitHaptics,
} from "@/components/kit";
import { useToast } from "@/context/ToastContext";
import { useAddTickedToPantry } from "@/hooks/useGroceryList";
import { itemCount } from "@/hooks/useShopForWeek";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { formatPantryFullSkipped } from "@/lib/log-success";
import { BorderRadius, FontFamily, Spacing } from "@/constants/theme";
import { groceryAisles } from "./blocks/grocery-list-utils";
import { useGroceryListView, useSayFailed } from "./blocks/useLivingCards";
import { CoachGroceryContext } from "./coach-grocery-context";
import { CoachHomeSheet } from "./CoachHomeSheet";
import GroceryRows from "./GroceryRows";
import GroceryUndoLine from "./GroceryUndoLine";

const FAILED = "Your list didn't load.";

interface Props {
  /** Kept while the sheet goes; null before the first one. */
  listId: number | null;
  open: boolean;
  onClosed: () => void;
}

export default function CoachGrocerySheet({ listId, ...sheet }: Props) {
  return listId === null ? null : <Sheet listId={listId} {...sheet} />;
}

function Sheet({
  listId,
  open,
  onClosed,
}: Omit<Props, "listId"> & { listId: number }) {
  const haptic = useKitHaptics();
  const toast = useToast();
  const { head, items, status, failed, retry } = useGroceryListView(listId);
  const home = useContext(CoachGroceryContext);
  /** How many items the last press put in the pantry. */
  const [added, setAdded] = useState<number | null>(null);
  const pantry = useAddTickedToPantry({
    onAdded: (result) => {
      haptic("success");
      if (open && result.added > 0) setAdded(result.added);
      if (result.left > 0) toast.info(formatPantryFullSkipped(result.left));
    },
    onFailed: () => {
      haptic("error");
      toast.error("Couldn't put the items in the pantry. Try again.");
    },
  });
  const touched = () => {
    setAdded(null);
    home?.removal.dismissUndo();
  };
  const waiting =
    items?.filter((item) => item.isChecked && !item.addedToPantry).length ?? 0;

  const putAway = () => {
    // Sent offline, it would wait and run once back online, unasked.
    if (!onlineManager.isOnline()) {
      toast.error("You're offline. Connect to put items in the pantry.");
      return;
    }
    touched();
    AccessibilityInfo.announceForAccessibility("Putting items in the pantry");
    pantry.mutate({ listId });
  };

  return (
    <CoachHomeSheet
      title={head?.title ?? "Grocery list"}
      open={open}
      onClosed={() => {
        setAdded(null);
        onClosed();
      }}
      // gorhom draws both parts in its portal, out of reach of the home's
      // context: each is given it again.
      footer={
        <CoachGroceryContext.Provider value={home}>
          <Footer
            listId={listId}
            added={added}
            waiting={waiting}
            putting={pantry.isPending}
            onPutAway={putAway}
          />
        </CoachGroceryContext.Provider>
      }
    >
      <CoachGroceryContext.Provider value={home}>
        <SayFailed status={status} />
        {status === "deleted" ? (
          <KitText>This list was deleted.</KitText>
        ) : head && items ? (
          <View style={styles.list}>
            <Progress bought={head.bought} total={head.total} />
            {status === "stale" ? (
              <KitText variant="caption">This may be out of date.</KitText>
            ) : null}
            {items.length === 0 ? <KitText>This list is empty.</KitText> : null}
            {groceryAisles(items).map((aisle) => (
              <View key={aisle.title} style={styles.aisle}>
                <ThemedText
                  type="small"
                  accessibilityRole="header"
                  style={styles.strong}
                >
                  {aisle.title}
                </ThemedText>
                <GroceryRows
                  listId={listId}
                  items={aisle.items}
                  left={head.total - head.bought}
                  onTouched={touched}
                />
              </View>
            ))}
          </View>
        ) : status === "failed" ? (
          <KitText>{FAILED}</KitText>
        ) : (
          <SkeletonCard label="Loading your grocery list" lines={5} />
        )}
        {failed ? (
          <Button
            variant="outline"
            size="compact"
            onPress={retry}
            style={styles.retry}
          >
            Try again
          </Button>
        ) : null}
      </CoachGroceryContext.Provider>
    </CoachHomeSheet>
  );
}

/** Inside the sheet, so it speaks only while the sheet is open. */
function SayFailed({ status }: { status: Parameters<typeof useSayFailed>[0] }) {
  useSayFailed(status, FAILED);
  return null;
}

function Progress({ bought, total }: { bought: number; total: number }) {
  const { theme } = useTheme();
  if (total === 0) return null;
  return (
    <View style={styles.progress}>
      <KitText variant="secondary">{`${bought} of ${total} in the cart`}</KitText>
      <View style={[styles.track, { backgroundColor: theme.border }]}>
        <View
          style={[
            styles.fill,
            {
              width: `${(bought / total) * 100}%`,
              backgroundColor: theme.success,
            },
          ]}
        />
      </View>
    </View>
  );
}

/**
 * Stays in view under the list. It moves the screen reader itself, as gorhom
 * puts a sheet's content on the screen only after the effects of its parent.
 */
function Footer({
  listId,
  added,
  waiting,
  putting,
  onPutAway,
}: {
  listId: number;
  added: number | null;
  waiting: number;
  putting: boolean;
  onPutAway: () => void;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const removal = useContext(CoachGroceryContext)?.removal;
  const addedRef = useRef<ViewInstance>(null);
  // The button pressed may be gone by now.
  useEffect(() => {
    if (added !== null) focusForScreenReader(addedRef);
  }, [added]);

  const button = waiting > 0 || putting;
  if (!button && added === null && removal?.undo?.listId !== listId) {
    return <View style={{ height: insets.bottom }} />;
  }
  return (
    <View
      style={[
        styles.footer,
        {
          borderTopColor: theme.border,
          paddingBottom: insets.bottom + Spacing.xs,
        },
      ]}
    >
      <GroceryUndoLine listId={listId} />
      {added !== null ? (
        <Receipt
          textRef={addedRef}
          action={`${itemCount(added)} put in the pantry`}
        />
      ) : null}
      {button ? (
        <Button
          variant="outline"
          loading={putting}
          loadingText="Putting them away"
          onPress={onPutAway}
        >
          {`Put ${itemCount(waiting)} in the pantry`}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.lg },
  aisle: { gap: Spacing.sm },
  strong: { fontFamily: FontFamily.semiBold, fontWeight: "600" },
  progress: { gap: Spacing.sm },
  track: { height: 6, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill: { height: "100%", borderRadius: BorderRadius.full },
  retry: { marginTop: Spacing.md },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },
});
