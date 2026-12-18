import { describe, expect, it } from "vitest";
import { PHOTO_STEP_MS, photoThinkingStep } from "../coach-thinking-utils";

describe("photoThinkingStep", () => {
  it("names the steps of a photo as time passes", () => {
    expect(photoThinkingStep("photo", 0)).toBe("Looking at your photo");
    expect(photoThinkingStep("photo", PHOTO_STEP_MS)).toBe("Finding the foods");
    expect(photoThinkingStep("photo", PHOTO_STEP_MS * 2)).toBe(
      "Checking the nutrition",
    );
    // It stays on the last step however long the answer takes.
    expect(photoThinkingStep("photo", PHOTO_STEP_MS * 20)).toBe(
      "Checking the nutrition",
    );
  });

  it("has one step for a barcode", () => {
    expect(photoThinkingStep("barcode", 0)).toBe("Looking up that barcode");
    expect(photoThinkingStep("barcode", PHOTO_STEP_MS * 3)).toBe(
      "Looking up that barcode",
    );
  });
});
