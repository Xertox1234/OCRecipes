import { describe, it, expect } from "vitest";

import { ACCENT_IDS, themeFor } from "@/constants/accents";
import { contrastRatio } from "../../../test/utils/wcag-contrast";
import { switchColors } from "../switch-utils";

describe("switchColors", () => {
  describe.each(ACCENT_IDS)("%s", (accent) => {
    describe.each(["light", "dark"] as const)("%s", (scheme) => {
      const t = themeFor(scheme, accent);

      it.each([true, false])(
        "iOS: the knob shows on its track, on=%s",
        (on) => {
          const c = switchColors(t, on, "ios");
          expect(c.trackColor).toEqual({
            false: t.controlOff,
            true: t.control,
          });
          expect(c.ios_backgroundColor).toBe(t.controlOff);
          expect(
            contrastRatio(c.thumbColor, on ? t.control : t.controlOff),
          ).toBeGreaterThanOrEqual(3);
        },
      );

      // Android's knob is wider than its track, so it lies on the card: in
      // dark mode a knob in the page colour disappeared there.
      it.each([true, false])(
        "Android: the knob shows on the card, on=%s",
        (on) => {
          const c = switchColors(t, on, "android");
          for (const card of [t.surface, t.backgroundRoot]) {
            expect(contrastRatio(c.thumbColor, card)).toBeGreaterThanOrEqual(3);
          }
          expect(c.thumbColor).toBe(on ? t.control : t.controlOff);
        },
      );
    });
  });
});
