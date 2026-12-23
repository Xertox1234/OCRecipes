import { describe, expect, it } from "vitest";
import {
  cookFill,
  cookRequest,
  spokenSeconds,
  timerView,
} from "../cook-panel-utils";
import { Colors } from "@/constants/theme";

describe("cookRequest", () => {
  const params = { recipeId: 7, recipeType: "community", title: "Bean chili" };
  it("reads a card's Start cooking", () => {
    expect(
      cookRequest({
        type: "navigate",
        screen: "CookMode",
        params: { ...params, servings: 8 },
      }),
    ).toEqual({ ...params, servings: 8 });
  });
  it("takes a card that names no servings or title", () => {
    expect(
      cookRequest({
        type: "navigate",
        screen: "CookMode",
        params: { recipeId: 7 },
      }),
    ).toEqual({
      recipeId: 7,
      recipeType: "community",
      title: "",
      servings: null,
    });
  });
  it("leaves every other action alone", () => {
    expect(
      cookRequest({ type: "navigate", screen: "FeaturedRecipeDetail", params }),
    ).toBeNull();
    expect(
      cookRequest({ type: "navigate", screen: "CookMode", params: {} }),
    ).toBeNull();
  });
});

describe("spokenSeconds", () => {
  it.each([
    [402, "6 minutes 42 seconds"],
    [60, "1 minute"],
    [3661, "1 hour 1 minute 1 second"],
    [0, "0 seconds"],
  ])("says %i", (seconds, words) => {
    expect(spokenSeconds(seconds)).toBe(words);
  });
});

describe("timerView", () => {
  const timer = { seconds: 480, label: "8 min" };
  const name = { id: "3:0", label: "8 min", stepNumber: 3 };
  it("offers, runs and pauses", () => {
    expect(timerView(timer, undefined, 0)).toMatchObject({
      state: "idle",
      time: "8:00",
      hint: "Tap to start the timer",
      spoken: "Start the 8 min timer",
    });
    expect(timerView(timer, { ...name, endsAt: 402_000 }, 0)).toMatchObject({
      state: "running",
      time: "6:42",
      spoken: "Pause timer, 6 minutes 42 seconds left",
    });
    expect(timerView(timer, { ...name, leftMs: 60_000 }, 9e9)).toMatchObject({
      state: "paused",
      time: "1:00",
      hint: "Paused. Tap to carry on",
      spoken: "Carry on with the timer, 1 minute left",
    });
  });
});

describe("cookFill", () => {
  it.each(["light", "dark"] as const)(
    "shows on the step card in %s",
    (mode) => {
      const theme = Colors[mode];
      expect(cookFill(theme, mode === "dark")).not.toBe(
        theme.backgroundSecondary,
      );
    },
  );
});
