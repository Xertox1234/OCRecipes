import {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import { useContentWidth } from "@/hooks/useContentWidth";
import { pagePlace } from "./coach-drawer-utils";

const MAX_WIDTH = 320;

/** How wide the menu's words are, and so how far the page steps aside. */
export function useMenuWidth(): number {
  // From the content column, not the window (tablets cap the column).
  return Math.min(MAX_WIDTH, Math.round(useContentWidth() * 0.82));
}

/**
 * The page that steps aside for the side menu. The screen gives `progress` and
 * `drag` to `CoachDrawer`, which moves them, and `pageStyle` to its page.
 */
export function useMenuPage(): {
  progress: SharedValue<number>;
  drag: SharedValue<number>;
  pageStyle: ReturnType<typeof useAnimatedStyle>;
} {
  const width = useMenuWidth();
  const progress = useSharedValue(0);
  const drag = useSharedValue(0);
  const pageStyle = useAnimatedStyle(() => {
    const open = progress.get() * (1 + drag.get() / width);
    const { x, scale, radius } = pagePlace(open, width);
    return {
      borderRadius: radius,
      // Clipped only while it is aside: on a tablet the message bar's tint
      // reaches past the page.
      overflow: open > 0 ? "hidden" : "visible",
      transform: [{ translateX: x }, { scale }],
    };
  });
  return { progress, drag, pageStyle };
}
