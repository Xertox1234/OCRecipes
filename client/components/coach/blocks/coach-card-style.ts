/**
 * One look for every Coach card: the kit's outline over the page, with no
 * fill, and one button shape and height. Nothing on a card may use the page's
 * own colour to stand out (`backgroundDefault`, light `surface`): it would not
 * show.
 */
import { StyleSheet } from "react-native";
import {
  BorderRadius,
  type Colors,
  FontFamily,
  Spacing,
  withOpacity,
} from "@/constants/theme";
import { cardOutline } from "@/components/kit/card-outline";

type Theme = (typeof Colors)[keyof typeof Colors];

export const coachCardSurface = (theme: Theme) => cardOutline(theme);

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
