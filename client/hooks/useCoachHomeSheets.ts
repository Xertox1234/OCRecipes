import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Keyboard, type ViewInstance } from "react-native";

import { focusForScreenReader } from "@/lib/a11y-focus";

/**
 * Which full-height sheet is open over the new Coach home: the day or the
 * week, one at a time. The screen hides the chat from TalkBack meanwhile.
 */
export function useCoachHomeSheets() {
  const [sheet, setSheet] = useState<"day" | "week" | null>(null);
  const weekOpen = sheet === "week";
  const weekOpener = useRef<RefObject<ViewInstance | null> | null>(null);

  const onDayOpenChange = useCallback(
    (open: boolean) => setSheet(open ? "day" : null),
    [],
  );
  const openWeek = useCallback((opener: RefObject<ViewInstance | null>) => {
    // It would stay up over the sheet.
    Keyboard.dismiss();
    weekOpener.current = opener;
    setSheet("week");
  }, []);
  const onWeekClosed = useCallback(() => setSheet(null), []);

  // After the render that shows TalkBack the chat again: a hidden button
  // cannot take the focus. (The Today line does the same for the day.)
  useEffect(() => {
    if (weekOpen || !weekOpener.current) return;
    focusForScreenReader(weekOpener.current);
    weekOpener.current = null;
  }, [weekOpen]);

  return {
    anyOpen: sheet !== null,
    dayOpen: sheet === "day",
    onDayOpenChange,
    weekOpen,
    openWeek,
    onWeekClosed,
  };
}
