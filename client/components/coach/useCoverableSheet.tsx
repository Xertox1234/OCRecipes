/**
 * Hides a whole sheet from screen readers while another sheet is on top of it:
 * its handle and backdrop too, which gorhom draws outside the content it is
 * given. Two sheets marked accessibilityViewIsModal at once are not enough:
 * on iOS it varied from one opening to the next which of them could be read.
 *
 * The container is drawn in gorhom's portal, out of reach of this component's
 * props and context, so it listens to a value of its own. It must also stay
 * the same component: a new one would mount the sheet again.
 */
import React, { useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";

function createContainer() {
  let covered = false;
  let changed: (() => void) | null = null;
  const subscribe = (listener: () => void) => {
    changed = listener;
    return () => {
      changed = null;
    };
  };
  const read = () => covered;

  function SheetContainer({ children }: React.PropsWithChildren) {
    const hidden = useSyncExternalStore(subscribe, read, read);
    return (
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="box-none"
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
    );
  }
  return {
    SheetContainer,
    setCovered: (now: boolean) => {
      covered = now;
      changed?.();
    },
  };
}

/** The `containerComponent` for a BottomSheetModal that can be covered. */
export function useCoverableSheet(
  covered: boolean,
): React.ComponentType<React.PropsWithChildren> {
  const [{ SheetContainer, setCovered }] = useState(createContainer);
  useEffect(() => setCovered(covered), [covered, setCovered]);
  return SheetContainer;
}
