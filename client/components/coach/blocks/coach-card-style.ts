/**
 * One look for every Coach card: the sand fill with one corner and no
 * outline, and one button shape and height. Pure values, no React or RN
 * dependencies.
 *
 * Text on this fill: use `linkOnSecondary` and `successOnSecondary`, and
 * pass `onSecondary` to Button and InlineError; `link`, `success` and
 * `error` are under AA here in light mode. Chip needs nothing: its selected
 * fill is the opaque `linkTintSolid` on every surface.
 */
import { StyleSheet } from "react-native";
import {
  BorderRadius,
  Colors,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";

type Theme = (typeof Colors)[keyof typeof Colors];

export function coachCardSurface(theme: Theme) {
  return {
    backgroundColor: theme.backgroundSecondary,
    borderRadius: BorderRadius.sm,
  };
}

/** For a card's own pressable; cards that use `Button` pass `size="compact"`. */
export const coachCardButton = {
  box: {
    minHeight: 44,
    borderRadius: BorderRadius.button,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    fontWeight: "600",
  },
} as const;

/** A line between a card's rows. */
export const rowDivider = (color: string) => ({
  borderBottomWidth: StyleSheet.hairlineWidth,
  borderBottomColor: withOpacity(color, 0.6),
});
