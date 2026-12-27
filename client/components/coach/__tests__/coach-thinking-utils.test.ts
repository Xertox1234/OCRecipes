import { describe, expect, it } from "vitest";
import { photoSettleOutcome, photoThinkingStep } from "../coach-thinking-utils";

describe("photoThinkingStep", () => {
  it("says what was sent, and claims no progress", () => {
    expect(photoThinkingStep("photo")).toBe("Looking at your photo");
    expect(photoThinkingStep("barcode")).toBe("Looking up that barcode");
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

  it("treats a lost answer as sent once the turn is in the timeline", () => {
    // The upload got no answer, but the refetch found the stored turn: no
    // error beside the Coach's reply (it would invite a second paid send).
    const lost = {
      atDailyLimit: false,
      message: "That photo may not have gone through.",
      maybeSaved: true,
    };
    expect(
      photoSettleOutcome({ arrived: true, failure: lost, replyText: null }),
    ).toEqual({
      releaseTurn: false,
      refreshSoon: false,
      error: null,
      announce: null,
    });
    // Not there yet: keep the warning and look again.
    expect(
      photoSettleOutcome({ arrived: false, failure: lost, replyText: null }),
    ).toEqual({
      releaseTurn: true,
      refreshSoon: true,
      error: "That photo may not have gone through.",
      announce: null,
    });
  });
});
