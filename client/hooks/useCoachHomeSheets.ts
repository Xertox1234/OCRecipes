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
 *
 * Two quick taps can ask for both before the first covers the chat. The second
 * is ignored: gorhom would only minimise the first sheet and bring it back
 * after the second closed, with nothing here saying so. Each close clears its
 * own sheet only.
 */
export function useCoachHomeSheets() {
  const [sheet, setSheet] = useState<"day" | "week" | null>(null);
  const weekOpen = sheet === "week";
  const weekOpener = useRef<RefObject<ViewInstance | null> | null>(null);

  const onDayOpenChange = useCallback(
    (open: boolean) =>
      setSheet((now) => (open ? (now ?? "day") : now === "day" ? null : now)),
    [],
  );
  const openWeek = useCallback((opener: RefObject<ViewInstance | null>) => {
    // It would stay up over the sheet.
    Keyboard.dismiss();
    weekOpener.current = opener;
    setSheet((now) => now ?? "week");
  }, []);
  const onWeekClosed = useCallback(
    () => setSheet((now) => (now === "week" ? null : now)),
    [],
  );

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
