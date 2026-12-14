import { describe, expect, it } from "vitest";
import { ACTION_PILL, ACTION_PILL_TEXT, actionPillTint } from "../action-pill";
import {
  BorderRadius,
  Colors,
  LINK_TEXT_TINT_OPACITY,
  withOpacity,
} from "@/constants/theme";

describe("action pill", () => {
  it("is a full-round, outline-free pill with a 44pt touch target", () => {
    expect(ACTION_PILL.borderRadius).toBe(BorderRadius.full);
    expect(ACTION_PILL.borderWidth).toBeUndefined();
    expect(ACTION_PILL.minHeight).toBe(44);
  });

  it("sets its label in 13pt medium", () => {
    expect(ACTION_PILL_TEXT.fontSize).toBe(13);
  });

  it.each(["light", "dark"] as const)(
    "%s: tints with the link colour at the contrast-safe opacity",
    (mode) => {
      const link = Colors[mode].link;
      expect(actionPillTint(link)).toBe(
        withOpacity(link, LINK_TEXT_TINT_OPACITY),
      );
    },
  );
});
