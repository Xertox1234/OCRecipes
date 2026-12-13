import { describe, it, expect } from "vitest";
import { Colors, BorderRadius } from "@/constants/theme";
import { recipeCardColors } from "../recipe-card-style";

describe("recipeCardColors", () => {
  it.each(["light", "dark"] as const)(
    "puts the %s card on the shared Coach surface",
    (scheme) => {
      const theme = Colors[scheme];
      const c = recipeCardColors(theme);
      expect(c.surface).toEqual({
        backgroundColor: theme.backgroundSecondary,
        borderRadius: BorderRadius.sm,
      });
      // link-coloured text on the sand fill needs the darker token
      expect(c.link).toBe(theme.linkOnSecondary);
      // tags and the allergen banner lift to the page fill
      expect(c.lift).toBe(theme.backgroundDefault);
    },
  );
});
