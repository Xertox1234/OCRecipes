/**
 * A whole grocery list over the Coach home, opened from its card (Coach v2
 * Phase 4, step 6): every item by aisle, and one button that puts the ticked
 * ones in the pantry. Nothing here calls the Coach.
 */
import React, { useContext, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { useSharedValue } from "react-native-reanimated";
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
import { stackCardRow } from "./blocks/write-cards/write-card-utils";
import { useGroceryListView, useSayFailed } from "./blocks/useLivingCards";
import { CoachGroceryContext } from "./coach-grocery-context";
import { CoachHomeSheet } from "./CoachHomeSheet";
import GroceryRows from "./GroceryRows";
import GroceryUndoLine from "./GroceryUndoLine";

const FAILED = "Your list didn't load.";
const DELETED = "This list was deleted.";
const addedWords = (added: number) => `${itemCount(added)} put in the pantry`;

interface Props {
  /** Kept while the sheet goes; null before the first one. */
  listId: number | null;
  open: boolean;
  onClosed: () => void;
  /** To the screen with every list. */
  onAllLists: () => void;
}

export default function CoachGrocerySheet({ listId, ...sheet }: Props) {
  return listId === null ? null : <Sheet listId={listId} {...sheet} />;
}

function Sheet({
  listId,
  open,
  onClosed,
  onAllLists,
}: Omit<Props, "listId"> & { listId: number }) {
  const haptic = useKitHaptics();
  const toast = useToast();
  const { head, items, status, failed, retry } = useGroceryListView(listId);
  const home = useContext(CoachGroceryContext);
  /** How many items the last press put in the pantry. */
  const [added, setAdded] = useState<number | null>(null);
  const position = useSharedValue(-1);
  const pantry = useAddTickedToPantry({
    onAdded: (result, addedFrom) => {
      if (result.added > 0) {
        haptic("success");
        // On its way out, gone, or showing another list: a line in it would
        // not be read, or would be about the wrong one.
        if (open && addedFrom === listId && position.get() >= -0.01)
          setAdded(result.added);
        else toast.success(addedWords(result.added));
      }
      if (result.left > 0) toast.info(formatPantryFullSkipped(result.left));
      else if (result.added === 0)
        toast.info("These are in the pantry already.");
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
  const putting = pantry.isPending && pantry.variables.listId === listId;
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

  // At the largest text it and Undo together would leave no room for the list.
  const buttonInList = stackCardRow(useWindowDimensions().fontScale);
  const putAwayButton =
    status !== "deleted" && (waiting > 0 || putting) ? (
      <Button
        variant="outline"
        loading={putting}
        loadingText="Putting them away"
        onPress={putAway}
      >
        {`Put ${itemCount(waiting)} in the pantry`}
      </Button>
    ) : null;

  return (
    <CoachHomeSheet
      title={head?.title ?? "Grocery list"}
      open={open}
      position={position}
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
            button={buttonInList ? null : putAwayButton}
          />
        </CoachGroceryContext.Provider>
      }
    >
      <CoachGroceryContext.Provider value={home}>
        <SayFailed status={status} />
        <Button
          variant="ghost"
          size="compact"
          onPress={onAllLists}
          style={styles.allLists}
        >
          All lists
        </Button>
        {status === "deleted" ? (
          <KitText>{DELETED}</KitText>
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
            {buttonInList ? putAwayButton : null}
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
  useSayFailed(status, status === "deleted" ? DELETED : FAILED);
  return null;
}

function Progress({ bought, total }: { bought: number; total: number }) {
  const { theme } = useTheme();
  if (total === 0) return null;
  const words = `${bought} of ${total} in the cart`;
  return (
    <View
      style={styles.progress}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={words}
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round((bought / total) * 100),
      }}
    >
      <KitText variant="secondary">{words}</KitText>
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
  button,
}: {
  listId: number;
  added: number | null;
  button: React.ReactNode;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const removal = useContext(CoachGroceryContext)?.removal;
  const addedRef = useRef<ViewInstance>(null);
  // The button pressed may be gone by now.
  useEffect(() => {
    if (added !== null) focusForScreenReader(addedRef);
  }, [added]);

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
        <Receipt textRef={addedRef} action={addedWords(added)} />
      ) : null}
      {button}
    </View>
  );
}

const styles = StyleSheet.create({
  // Its words, not its touch area, line up with the list.
  allLists: { alignSelf: "flex-start", marginLeft: -Spacing.lg },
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
