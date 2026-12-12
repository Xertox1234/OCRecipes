import { describe, it, expect } from "vitest";
import { coachCardSurface, coachCardButton } from "../coach-card-style";
import { BorderRadius, Colors } from "@/constants/theme";

// One look for every Coach card (owner choice "Option A", 2026-12-12): the
// sand fill, one corner, no outline; one button shape and height.
describe("coachCardSurface", () => {
  it.each(["light", "dark"] as const)("%s: sand fill, one corner", (mode) => {
    expect(coachCardSurface(Colors[mode])).toEqual({
      backgroundColor: Colors[mode].backgroundSecondary,
      borderRadius: BorderRadius.sm,
    });
  });
});

describe("coachCardButton", () => {
  it("is a 44pt-minimum box with the app's button corner", () => {
    expect(coachCardButton.box.minHeight).toBe(44);
    expect(coachCardButton.box.borderRadius).toBe(BorderRadius.button);
    expect("height" in coachCardButton.box).toBe(false);
  });

  it("names its font family beside the weight", () => {
    expect(coachCardButton.text.fontFamily).toBeTruthy();
    expect(coachCardButton.text.fontSize).toBe(14);
  });
});
