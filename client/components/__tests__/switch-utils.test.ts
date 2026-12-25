import { describe, it, expect } from "vitest";

import { ACCENT_IDS, themeFor } from "@/constants/accents";
import { contrastRatio } from "../../../test/utils/wcag-contrast";
import { switchColors } from "../switch-utils";

describe("switchColors", () => {
  describe.each(ACCENT_IDS)("%s", (accent) => {
    it.each(["light", "dark"] as const)("shows both states in %s", (scheme) => {
      const t = themeFor(scheme, accent);
      const c = switchColors(t);

      expect(c.trackColor.true).toBe(t.control);
      expect(c.trackColor.false).toBe(t.controlOff);
      expect(c.ios_backgroundColor).toBe(t.controlOff);
      expect(c.thumbColor).toBe(t.onControl);

      for (const track of [c.trackColor.true, c.trackColor.false]) {
        expect(contrastRatio(c.thumbColor, track)).toBeGreaterThanOrEqual(3);
      }
    });
  });
});
