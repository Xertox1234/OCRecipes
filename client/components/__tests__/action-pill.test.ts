import { describe, expect, it } from "vitest";
import { ACTION_PILL, ACTION_PILL_TEXT, actionPillTint } from "../action-pill";
import {
  BorderRadius,
  Spacing,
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

  // Owner 2026-12-14: the 13pt pills read smaller than the ones they
  // replaced; one step up, app-wide, with room either side of the label.
  it("sets its label in 15pt medium, with 16pt either side", () => {
    expect(ACTION_PILL_TEXT.fontSize).toBe(15);
    expect(ACTION_PILL.paddingHorizontal).toBe(Spacing.lg);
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
