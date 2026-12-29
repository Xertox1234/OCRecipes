import { describe, it, expect } from "vitest";
import { Colors, withOpacity } from "@/constants/theme";
import { coachCardSurface } from "@/components/coach/blocks/coach-card-style";
import { recipeCardColors } from "../recipe-card-style";

describe("recipeCardColors", () => {
  it.each(["light", "dark"] as const)(
    "gives the %s card the Coach cards' outline, and its warning a tint",
    (scheme) => {
      const theme = Colors[scheme];
      const c = recipeCardColors(theme);
      expect(c.surface).toEqual(coachCardSurface(theme));
      expect(c.link).toBe(theme.link);
      // The page's own colour would not show.
      expect(c.warning).toEqual({
        fill: withOpacity(theme.error, 0.12),
        text: theme.badgeErrorText,
      });
    },
  );
});
