import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Keyboard, type ViewInstance } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { focusForScreenReader } from "@/lib/a11y-focus";
import type { CoachChatNavigationProp } from "@/types/navigation";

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
  const navigation = useNavigation<CoachChatNavigationProp>();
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
  const [weekDay, setWeekDay] = useState<string | null>(null);
  const onWeekClosed = useCallback(() => {
    setSheet((now) => (now === "week" ? null : now));
    setWeekDay(null);
  }, []);

  // A sheet stays above every screen, so the week closes for the recipes and
  // opens again on the way back: once, and only straight back.
  const addingTo = useRef<string | null>(null);
  const addMeal = useCallback(
    (date: string) => {
      if (!weekOpen || addingTo.current) return;
      addingTo.current = date;
      setSheet(null);
      navigation.navigate("RecipeBrowser", {
        plannedDate: date,
        mealType: "dinner",
      });
    },
    [navigation, weekOpen],
  );
  useEffect(() => {
    const back = navigation.addListener("focus", () => {
      if (!addingTo.current) return;
      setWeekDay(addingTo.current);
      addingTo.current = null;
      setSheet((now) => now ?? "week");
    });
    // The recipes also lead to other tabs. Coming back from there is no longer
    // this errand.
    const away = navigation.getParent()?.addListener("blur", () => {
      addingTo.current = null;
    });
    return () => {
      back();
      away?.();
    };
  }, [navigation]);

  // After the render that shows TalkBack the chat again: a hidden button
  // cannot take the focus. (The Today line does the same for the day.)
  useEffect(() => {
    if (weekOpen || addingTo.current || !weekOpener.current) return;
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
    /** The day a meal was just looked for: the week starts there. */
    weekDay,
    addMeal,
  };
}
