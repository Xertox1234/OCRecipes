import type { TextStyle, ViewStyle } from "react-native";
import {
  BorderRadius,
  FontFamily,
  LINK_TEXT_TINT_OPACITY,
  Spacing,
  withOpacity,
} from "@/constants/theme";

/**
 * The app's action pill: a soft link tint, no outline, link-coloured medium
 * label. First drawn by the Plan tab's top actions (Recipes, Pantry, Grocery
 * Lists); the Coach brief's answers and starters take it too (owner
 * 2026-12-14: one pill style, matching the Plan tab). Not for a selectable
 * chip: that is `Chip`, which carries the selection state and haptic.
 * Owner 2026-12-14: 13pt read smaller than the Coach pills it replaced, so the
 * label is 15pt with 16pt either side, on every screen that uses it.
 */
export const ACTION_PILL: ViewStyle = {
  flexDirection: "row",
  alignItems: "center",
  gap: Spacing.xs,
  paddingHorizontal: Spacing.lg,
  paddingVertical: Spacing.xs,
  borderRadius: BorderRadius.full,
  minHeight: 44,
};

export const ACTION_PILL_TEXT: TextStyle = {
  fontSize: 15,
  lineHeight: 20,
  fontFamily: FontFamily.medium,
};

/**
 * A size down, for replies inside a chat (the Coach brief's answers and
 * starters): owner 2026-12-14, "smaller pills at the bottom". 36pt tall; give
 * it a 4pt vertical `hitSlop` so the touch target still reaches 44pt.
 */
export const ACTION_PILL_COMPACT: ViewStyle = {
  ...ACTION_PILL,
  paddingHorizontal: Spacing.md,
  minHeight: 36,
};

export const ACTION_PILL_COMPACT_TEXT: TextStyle = {
  fontSize: 13,
  lineHeight: 18,
  fontFamily: FontFamily.medium,
};

/** Reaches the 44pt touch target from the compact pill's 36pt. */
export const ACTION_PILL_COMPACT_HIT_SLOP = { top: 4, bottom: 4 } as const;

/**
 * The pill's fill. Its label is `link` text, so the tint stays at the
 * contrast-safe `LINK_TEXT_TINT_OPACITY` (4.5:1 on backgroundRoot and surface
 * in both themes; see theme.test.ts).
 */
export function actionPillTint(link: string): string {
  return withOpacity(link, LINK_TEXT_TINT_OPACITY);
}
