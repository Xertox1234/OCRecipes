import { describe, it, expect } from "vitest";
import { chipColors } from "../chip-utils";
import { Colors, withOpacity } from "@/constants/theme";
import {
  contrastRatio as contrast,
  compositeOver,
} from "../../../test/utils/wcag-contrast";

describe("chipColors", () => {
  it("keeps the outline chip's look off the sand fill", () => {
    const t = Colors.light;
    expect(chipColors(t, "outline", true, false)).toEqual({
      backgroundColor: withOpacity(t.link, 0.06),
      borderWidth: 1,
      borderColor: t.link,
      textColor: t.link,
    });
  });

  // On backgroundSecondary a link tint drops link-coloured text under AA
  // (4.1:1 outline, 3.8:1 filter), so a selected chip lifts to the page fill.
  describe.each(["light", "dark"] as const)("%s, on the sand fill", (mode) => {
    const t = Colors[mode];
    it.each(["outline", "filter"] as const)(
      "a selected %s chip's label reaches 4.5:1 on its own fill",
      (variant) => {
        const c = chipColors(t, variant, true, true);
        expect(c.backgroundColor).toBe(t.backgroundDefault);
        expect(contrast(c.textColor, c.backgroundColor)).toBeGreaterThanOrEqual(
          4.5,
        );
      },
    );

    it("an unselected filter chip's label reaches 4.5:1 over the card", () => {
      const c = chipColors(t, "filter", false, true);
      const bg = compositeOver(t.text, 0.04, t.backgroundSecondary);
      expect(contrast(c.textColor, bg)).toBeGreaterThanOrEqual(4.5);
    });

    it("an unselected outline chip stays clear, so the card shows through", () => {
      expect(chipColors(t, "outline", false, true).backgroundColor).toBe(
        withOpacity(t.backgroundDefault, 0),
      );
    });
  });
});
