import { Colors, withOpacity } from "@/constants/theme";

type Theme = (typeof Colors)["light"] | (typeof Colors)["dark"];

/**
 * The Quick Replies chip's fill, border and label colours. The label is 13px
 * `link` text on a `link` tint, so it needs 4.5:1 against the tint as
 * composited over the chat background (backgroundRoot / backgroundDefault).
 * A 0.15 tint measured 4.14:1 (light) and 4.50:1 (dark, just under); 0.08
 * gives about 4.56:1 and 4.99:1. The 0.3 border still outlines the chip.
 * Guarded by __tests__/quick-replies-utils.test.ts.
 */
export function quickReplyChipColors(theme: Pick<Theme, "link">): {
  fill: string;
  border: string;
  text: string;
} {
  return {
    fill: withOpacity(theme.link, 0.08),
    border: withOpacity(theme.link, 0.3),
    text: theme.link,
  };
}
