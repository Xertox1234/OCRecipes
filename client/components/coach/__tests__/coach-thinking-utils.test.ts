import { describe, expect, it } from "vitest";
import {
  PHOTO_STEP_MS,
  photoSettleOutcome,
  photoThinkingStep,
} from "../coach-thinking-utils";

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

describe("photoSettleOutcome", () => {
  const limit = { atDailyLimit: true, message: "ignored", maybeSaved: false };
  const failed = {
    atDailyLimit: false,
    message: "Upload failed",
    maybeSaved: false,
  };
  const silent = { atDailyLimit: false, message: null, maybeSaved: false };

  it.each([
    [
      "arrived, with a reply to read out",
      { arrived: true, failure: null, replyText: "Looks like toast" },
      {
        releaseTurn: false,
        refreshSoon: false,
        error: null,
        announce: "Looks like toast",
      },
    ],
    [
      "arrived, with no reply text",
      { arrived: true, failure: null, replyText: null },
      { releaseTurn: false, refreshSoon: false, error: null, announce: null },
    ],
    [
      "went through but not in the timeline yet",
      { arrived: false, failure: null, replyText: "Looks like toast" },
      {
        releaseTurn: true,
        refreshSoon: true,
        error: "Your photo went through. The answer will show here shortly.",
        announce: null,
      },
    ],
    [
      "failed at the daily limit",
      { arrived: true, failure: limit, replyText: null },
      {
        releaseTurn: true,
        refreshSoon: false,
        error: "You've reached today's Coach limit.",
        announce: null,
      },
    ],
    [
      "failed with a message, and not in the timeline",
      { arrived: false, failure: failed, replyText: null },
      {
        releaseTurn: true,
        refreshSoon: true,
        error: "Upload failed",
        announce: null,
      },
    ],
    [
      "failed with nothing to show",
      { arrived: true, failure: silent, replyText: null },
      { releaseTurn: true, refreshSoon: false, error: null, announce: null },
    ],
  ])("%s", (_name, input, expected) => {
    expect(photoSettleOutcome(input)).toEqual(expected);
  });
});
