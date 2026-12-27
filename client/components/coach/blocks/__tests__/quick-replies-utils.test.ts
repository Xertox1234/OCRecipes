import { describe, it, expect } from "vitest";
import { Colors } from "@/constants/theme";
import {
  compositeOver,
  contrastRatio,
} from "../../../../../test/utils/wcag-contrast";
import { quickReplyChipColors } from "../quick-replies-utils";

// Coach chat audit 2026-11-24: the chip label is 13px, so WCAG AA needs 4.5:1
// against the chip fill as it renders. The chips sit on the chat list, which
// is backgroundRoot (CoachOverlayContent) or backgroundDefault (CoachHomeScreen).
const SURFACES = ["backgroundRoot", "backgroundDefault"] as const;

/** Splits withOpacity's `#RRGGBBAA` into the colour and its 0–1 alpha. */
function splitAlpha(hex8: string): [string, number] {
  return [hex8.slice(0, 7), parseInt(hex8.slice(7, 9), 16) / 255];
}

describe("quickReplyChipColors", () => {
  for (const mode of ["light", "dark"] as const) {
    for (const surface of SURFACES) {
      it(`label reaches 4.5:1 on the chip fill (${mode}, ${surface})`, () => {
        const theme = Colors[mode];
        const { fill, text } = quickReplyChipColors(theme);
        const [fillColour, alpha] = splitAlpha(fill);
        const rendered = compositeOver(fillColour, alpha, theme[surface]);
        expect(contrastRatio(text, rendered)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
