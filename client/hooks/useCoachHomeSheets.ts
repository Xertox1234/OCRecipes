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
import { cookStarts, isCookStepOpen } from "@/lib/chat-cook-session";
import { clearPendingAudience } from "@/lib/plan-audience";
import { SHEET_ROUTE } from "@/navigation/coach-sheet-utils";
import type { CoachChatNavigationProp } from "@/types/navigation";

/**
 * Which full-height sheet is open over the new Coach home: the day, the week,
 * a grocery list or the search, one at a time. The screen hides the chat from TalkBack meanwhile.
 *
 * Two quick taps can ask for both before the first covers the chat. The second
 * is ignored: gorhom would only minimise the first sheet and bring it back
 * after the second closed, with nothing here saying so. Each close clears its
 * own sheet only.
 */
export function useCoachHomeSheets() {
  const navigation = useNavigation<CoachChatNavigationProp>();
  const [sheet, setSheet] = useState<
    "day" | "week" | "grocery" | "search" | null
  >(null);
  const weekOpen = sheet === "week";
  const opener = useRef<RefObject<ViewInstance | null> | null>(null);
  // `sheet` as of now, so that an ignored tap changes nothing else either.
  const current = useRef(sheet);
  const show = useCallback((next: NonNullable<typeof sheet>) => {
    if (current.current) return false;
    current.current = next;
    setSheet(next);
    return true;
  }, []);
  const hide = useCallback((gone: NonNullable<typeof sheet>) => {
    if (current.current !== gone) return;
    current.current = null;
    setSheet(null);
  }, []);

  const [logDay, setLogDay] = useState<string | null>(null);
  const onDayClosed = useCallback(() => {
    hide("day");
    setLogDay(null);
  }, [hide]);
  /**
   * Today's, or a day picked in the calendar. From the Today line, the menu or
   * the day at the top: whichever it was gets the focus back.
   */
  const openDay = useCallback(
    (button: RefObject<ViewInstance | null>, date?: string) => {
      if (!show("day")) return;
      Keyboard.dismiss();
      opener.current = button;
      setLogDay(date ?? null);
    },
    [show],
  );
  const openWeek = useCallback(
    (button: RefObject<ViewInstance | null>) => {
      if (!show("week")) return;
      // It would stay up over the sheet.
      Keyboard.dismiss();
      opener.current = button;
    },
    [show],
  );
  const openSearch = useCallback(
    (button: RefObject<ViewInstance | null>) => {
      if (!show("search")) return;
      opener.current = button;
    },
    [show],
  );
  /** `picked`: the chat went to a result, which takes the focus itself. */
  const closeSearch = useCallback(
    (how?: { picked: boolean }) => {
      if (current.current !== "search") return;
      if (how?.picked) opener.current = null;
      hide("search");
    },
    [hide],
  );
  const [groceryListId, setGroceryListId] = useState<number | null>(null);
  const openGrocery = useCallback(
    (listId: number, button: RefObject<ViewInstance | null>) => {
      if (!show("grocery")) return;
      Keyboard.dismiss();
      opener.current = button;
      setGroceryListId(listId);
    },
    [show],
  );
  const onGroceryClosed = useCallback(() => hide("grocery"), [hide]);
  // A sheet stays above every screen, so it goes first.
  const openAllLists = useCallback(() => {
    if (current.current !== "grocery") return;
    opener.current = null;
    hide("grocery");
    navigation.navigate("GroceryLists");
  }, [navigation, hide]);
  const [weekDay, setWeekDay] = useState<string | null>(null);

  // A sheet stays above every screen, so the week closes for the recipes and
  // opens again on the way back: once, and only straight back.
  const trip = useRef<{
    date: string;
    /** gorhom ignores a sheet asked to open while it is being dismissed. */
    weekGone: boolean;
    backInChat: boolean;
    wentToOtherTab: boolean;
    cookStarts: number;
  } | null>(null);
  /**
   * For what comes in front of the chat by itself, and takes the focus. The
   * week that was to open again on the way back stays closed too.
   */
  const closeAny = useCallback(() => {
    trip.current = null;
    opener.current = null;
    if (current.current) hide(current.current);
  }, [hide]);
  const endTrip = useCallback(() => {
    const now = trip.current;
    if (!now?.backInChat) return;
    if (now.cookStarts !== cookStarts()) {
      // Back to cook what they found: its step is in front, and has the focus.
      trip.current = null;
      opener.current = null;
    } else if (now.wentToOtherTab) {
      trip.current = null;
      // The week stays closed, so its card takes the focus back here. An open
      // step takes it itself.
      if (opener.current && !isCookStepOpen())
        focusForScreenReader(opener.current);
      opener.current = null;
    } else if (now.weekGone) {
      trip.current = null;
      setWeekDay(now.date);
      show("week");
    }
  }, [show]);
  const onWeekClosed = useCallback(() => {
    hide("week");
    setWeekDay(null);
    if (trip.current) trip.current.weekGone = true;
    endTrip();
  }, [endTrip, hide]);
  const addMeal = useCallback(
    (date: string) => {
      if (!weekOpen || trip.current) return;
      trip.current = {
        date,
        weekGone: false,
        backInChat: false,
        wentToOtherTab: false,
        cookStarts: cookStarts(),
      };
      hide("week");
      // Left over from the Plan tab's add menu, it would save this meal for
      // someone nobody chose here.
      clearPendingAudience();
      navigation.navigate("RecipeBrowser", {
        plannedDate: date,
        mealType: "dinner",
      });
    },
    [navigation, weekOpen, hide],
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
  // cannot take the focus.
  const anyOpen = sheet !== null;
  useEffect(() => {
    if (anyOpen || trip.current || !opener.current) return;
    focusForScreenReader(opener.current);
    opener.current = null;
  }, [anyOpen]);

  return {
    anyOpen,
    dayOpen: sheet === "day",
    openDay,
    /** The day it shows, or null for today, also past midnight. */
    logDay,
    onDayClosed,
    weekOpen,
    openWeek,
    onWeekClosed,
    /** The day a meal was just looked for: the week starts there. */
    weekDay,
    addMeal,
    searchOpen: sheet === "search",
    openSearch,
    closeSearch,
    closeAny,
    groceryOpen: sheet === "grocery",
    /** Kept after the list closes: it is still drawn on its way out. */
    groceryListId,
    openGrocery,
    openAllLists,
    onGroceryClosed,
  };
}
