/** "Removed Beans  Undo", until the next change to a list in the Coach. */
import React, { useContext } from "react";
import { View } from "react-native";

import { Receipt } from "@/components/kit";
import { CoachGroceryContext } from "./coach-grocery-context";

export default function GroceryUndoLine({ listId }: { listId: number }) {
  const removal = useContext(CoachGroceryContext)?.removal;
  const undo = removal?.undo;
  if (!removal || undo?.listId !== listId) return null;
  return (
    // useGroceryRemovals leaves the words to this on Android.
    <View accessibilityLiveRegion="polite">
      <Receipt
        key={undo.receipt}
        tone="info"
        action={undo.message}
        onUndo={removal.isUndoing ? undefined : removal.undoRemoval}
      />
    </View>
  );
}
