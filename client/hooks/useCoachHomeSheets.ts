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
import { clearPendingAudience } from "@/lib/plan-audience";
import { SHEET_ROUTE } from "@/navigation/coach-sheet-utils";
import type { CoachChatNavigationProp } from "@/types/navigation";

/**
 * Which full-height sheet is open over the new Coach home: the day, the week
 * or a grocery list, one at a time. The screen hides the chat from TalkBack meanwhile.
 *
 * Two quick taps can ask for both before the first covers the chat. The second
 * is ignored: gorhom would only minimise the first sheet and bring it back
 * after the second closed, with nothing here saying so. Each close clears its
 * own sheet only.
 */
export function useCoachHomeSheets() {
  const navigation = useNavigation<CoachChatNavigationProp>();
  const [sheet, setSheet] = useState<"day" | "week" | "grocery" | null>(null);
  const weekOpen = sheet === "week";
  const opener = useRef<RefObject<ViewInstance | null> | null>(null);

  const onDayOpenChange = useCallback(
    (open: boolean) =>
      setSheet((now) => (open ? (now ?? "day") : now === "day" ? null : now)),
    [],
  );
  const openWeek = useCallback((button: RefObject<ViewInstance | null>) => {
    // It would stay up over the sheet.
    Keyboard.dismiss();
    opener.current = button;
    setSheet((now) => now ?? "week");
  }, []);
  const [groceryListId, setGroceryListId] = useState<number | null>(null);
  const openGrocery = useCallback(
    (listId: number, button: RefObject<ViewInstance | null>) => {
      Keyboard.dismiss();
      opener.current = button;
      setGroceryListId(listId);
      setSheet((now) => now ?? "grocery");
    },
    [],
  );
  const onGroceryClosed = useCallback(
    () => setSheet((now) => (now === "grocery" ? null : now)),
    [],
  );
  const [weekDay, setWeekDay] = useState<string | null>(null);

  // A sheet stays above every screen, so the week closes for the recipes and
  // opens again on the way back: once, and only straight back.
  const trip = useRef<{
    date: string;
    /** gorhom ignores a sheet asked to open while it is being dismissed. */
    weekGone: boolean;
    backInChat: boolean;
    wentToOtherTab: boolean;
  } | null>(null);
  const endTrip = useCallback(() => {
    const now = trip.current;
    if (!now?.backInChat) return;
    if (now.wentToOtherTab) {
      trip.current = null;
      // The week stays closed, so its card takes the focus back here.
      if (opener.current) focusForScreenReader(opener.current);
      opener.current = null;
    } else if (now.weekGone) {
      trip.current = null;
      setWeekDay(now.date);
      setSheet((open) => open ?? "week");
    }
  }, []);
  const onWeekClosed = useCallback(() => {
    setSheet((now) => (now === "week" ? null : now));
    setWeekDay(null);
    if (trip.current) trip.current.weekGone = true;
    endTrip();
  }, [endTrip]);
  const addMeal = useCallback(
    (date: string) => {
      if (!weekOpen || trip.current) return;
      trip.current = {
        date,
        weekGone: false,
        backInChat: false,
        wentToOtherTab: false,
      };
      setSheet(null);
      // Left over from the Plan tab's add menu, it would save this meal for
      // someone nobody chose here.
      clearPendingAudience();
      navigation.navigate("RecipeBrowser", {
        plannedDate: date,
        mealType: "dinner",
      });
    },
    [navigation, weekOpen],
  );
  useEffect(() => {
    const back = navigation.addListener("focus", () => {
      if (trip.current) trip.current.backInChat = true;
      endTrip();
    });
    // The recipes also lead to other tabs. Coming back from there is no longer
    // this errand. Not the tab's "blur": a recipe opened over the tabs sends
    // that too.
    const tabs = navigation.getParent()?.addListener("state", (event) => {
      const { routes, index } = event.data.state;
      if (trip.current && routes[index].name !== SHEET_ROUTE)
        trip.current.wentToOtherTab = true;
    });
    return () => {
      back();
      tabs?.();
    };
  }, [navigation, endTrip]);

  // After the render that shows TalkBack the chat again: a hidden button
  // cannot take the focus. (The Today line does the same for the day.)
  const cardSheetOpen = weekOpen || sheet === "grocery";
  useEffect(() => {
    if (cardSheetOpen || trip.current || !opener.current) return;
    focusForScreenReader(opener.current);
    opener.current = null;
  }, [cardSheetOpen]);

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
    groceryOpen: sheet === "grocery",
    /** Kept after the list closes: it is still drawn on its way out. */
    groceryListId,
    openGrocery,
    onGroceryClosed,
  };
}
