import React, { useCallback, useMemo, useRef, useState } from "react";

import { DismissReasonSheet } from "@/components/home/DismissReasonSheet";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { CarouselRecipeCard } from "@shared/types/carousel";

/**
 * Hook-returned component pattern (same shape as `useBeverageSheet`) for the
 * "Why hide this recipe?" sheet.
 *
 * Returns `{ open, isOpen, DismissReasonSheet }`. Call it in the SCREEN component —
 * the sheet ref must be owned there or `.present()` silently fails — render
 * `<DismissReasonSheet />` once, and call `open(card)` from the X button.
 * While `isOpen`, hide the screen behind it from TalkBack. It turns false only
 * once the sheet has fully closed.
 */
export function useDismissReasonSheet() {
  const cardRef = useRef<CarouselRecipeCard | null>(null);
  const sheetRef = useRef<BottomSheetModal>(null);
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback((card: CarouselRecipeCard) => {
    cardRef.current = card;
    sheetRef.current?.present();
    setIsOpen(true);
  }, []);

  const Sheet = useMemo(
    () =>
      function StableDismissReasonSheet() {
        return React.createElement(DismissReasonSheet, {
          sheetRef,
          cardRef,
          onClosed: () => setIsOpen(false),
        });
      },
    [],
  );

  return { open, isOpen, DismissReasonSheet: Sheet };
}
