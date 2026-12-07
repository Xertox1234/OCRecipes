import { ErrorCode } from "@shared/constants/error-codes";
import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api-error";
import {
  atOnceUndoShown,
  cardUiState,
  dayChipLabel,
  mealChipLabel,
  saveErrorMessage,
  stackCardRow,
  stepCount,
  reminderRowText,
  receiptParts,
  receiptWithSavedBy,
  savedMotion,
} from "../write-card-utils";

describe("stackCardRow", () => {
  // iOS body text: Large (default) 1.0, XXXL ≈ 1.35, the largest
  // accessibility size ≈ 3.1. Side by side, the tag and amount left the name
  // one letter wide at the largest size (sim check 2026-11-22).
  it("keeps the row on one line at the default sizes", () => {
    expect(stackCardRow(1)).toBe(false);
    expect(stackCardRow(1.24)).toBe(false);
  });
  it("stacks the row from XXXL up", () => {
    expect(stackCardRow(1.35)).toBe(true);
    expect(stackCardRow(3.1)).toBe(true);
  });
});

describe("stepCount", () => {
  it("stepCount clamps at 0 and 20", () => {
    expect(stepCount(0, -1)).toBe(0);
    expect(stepCount(20, 1)).toBe(20);
    expect(stepCount(2, 1)).toBe(3);
    expect(stepCount(2, -1)).toBe(1);
  });
});

describe("cardUiState", () => {
  const idle = { saving: false, error: null };
  it("cardUiState: saving overrides live; server saved wins", () => {
    expect(cardUiState("live", idle)).toBe("live");
    expect(cardUiState("live", { saving: true, error: null })).toBe("saving");
    expect(cardUiState("live", { saving: false, error: "x" })).toBe("failed");
    expect(cardUiState("saved", { saving: false, error: "x" })).toBe("saved");
    expect(cardUiState("replaced", idle)).toBe("replaced");
    expect(cardUiState("expired", { saving: true, error: null })).toBe(
      "expired",
    );
  });
});

describe("labels", () => {
  it("names meals and days", () => {
    expect(mealChipLabel("breakfast")).toBe("Breakfast");
    expect(dayChipLabel("today")).toBe("Today");
    expect(dayChipLabel("yesterday")).toBe("Yesterday");
  });
});

describe("saveErrorMessage", () => {
  // L54: only a request that got no answer is a connection problem.
  it("tells a rate-limited user to wait, not to check the connection", () => {
    expect(
      saveErrorMessage(new ApiError("429: x", ErrorCode.RATE_LIMITED, 429)),
    ).toBe("Too many saves at once. Please wait a moment and try again.");
  });
  it.each([
    ["a server error", new ApiError("500: x", undefined, 500)],
    ["an unmapped refusal", new ApiError("409: x", "SOMETHING_ELSE", 409)],
  ])("does not blame the connection for %s", (_label, err) => {
    expect(saveErrorMessage(err)).toBe("Couldn't save. Please try again.");
  });

  it("speaks to the cause", () => {
    expect(saveErrorMessage(new ApiError("409: x", "CARD_LOCKED", 409))).toBe(
      "This card was replaced by a newer one.",
    );
    expect(saveErrorMessage(new ApiError("409: x", "UNDO_EXPIRED", 409))).toBe(
      "It's too late to undo this.",
    );
    expect(
      saveErrorMessage(
        new ApiError(
          '400: {"error":"That list isn\'t available.","code":"VALIDATION_ERROR"}',
          "VALIDATION_ERROR",
          400,
        ),
      ),
    ).toBe("That list isn't available.");
    expect(saveErrorMessage(new TypeError("Network request failed"))).toBe(
      "Couldn't save. Check your connection and try again.",
    );
  });
});

// Coach roadmap T2: a food log the Coach applied at once arrives saved, and
// offers Undo with no Save tap.
describe("atOnceUndoShown", () => {
  const shown = {
    loggedAtOnce: true as const,
    status: "saved" as const,
    isActive: true as boolean | undefined,
    replyInFlight: false,
    closed: false,
  };

  it("shows Undo on the newest reply's card", () => {
    expect(atOnceUndoShown(shown)).toBe(true);
    // The reply still on its way in (the footer copy) has no isActive.
    expect(atOnceUndoShown({ ...shown, isActive: undefined })).toBe(true);
  });

  it("not for a card the user saves with a tap", () => {
    expect(atOnceUndoShown({ ...shown, loggedAtOnce: undefined })).toBe(false);
  });

  it("ends when the user sends the next message", () => {
    expect(atOnceUndoShown({ ...shown, replyInFlight: true })).toBe(false);
    expect(atOnceUndoShown({ ...shown, isActive: false })).toBe(false);
  });

  it("ends once undone, or once the server said it is too late", () => {
    expect(atOnceUndoShown({ ...shown, status: "live" })).toBe(false);
    expect(atOnceUndoShown({ ...shown, closed: true })).toBe(false);
  });
});

describe("reminderRowText (Coach roadmap A3)", () => {
  it("says how a reminder is now and what Save does to it", () => {
    // The Coach proposes on, so it is off now.
    expect(reminderRowText(true, true)).toEqual({
      caption: "Off now · turns on",
      hint: "Off now. Saving the card turns it on.",
    });
    expect(reminderRowText(false, false)).toEqual({
      caption: "On now · turns off",
      hint: "On now. Saving the card turns it off.",
    });
  });

  it("says a row switched back will not change", () => {
    expect(reminderRowText(true, false)).toEqual({
      caption: "Off now · no change",
      hint: "Off now. Saving the card leaves it off.",
    });
  });
});

describe("receiptParts", () => {
  it("takes a leading tick off the receipt so the card can draw its own", () => {
    expect(receiptParts("✓ Logged to Breakfast · 226 cal")).toEqual({
      hasTick: true,
      text: "Logged to Breakfast · 226 cal",
    });
  });

  it("leaves a receipt without a leading tick as it is", () => {
    expect(receiptParts("Saved ✓ twice")).toEqual({
      hasTick: false,
      text: "Saved ✓ twice",
    });
  });

  it("keeps the tick when nothing follows it", () => {
    expect(receiptParts("✓")).toEqual({ hasTick: false, text: "✓" });
  });
});

describe("savedMotion", () => {
  const on = { reducedMotion: false, fadeInSaved: true };

  it("folds when a card on screen becomes saved", () => {
    expect(savedMotion("saving", "saved", on)).toBe("fold");
    expect(savedMotion("live", "saved", on)).toBe("fold");
    expect(savedMotion("failed", "saved", on)).toBe("fold");
  });

  it("does not move a card that mounts already saved", () => {
    expect(savedMotion(null, "saved", on)).toBe("none");
    expect(savedMotion("saving", "saved", { ...on, fadeInSaved: false })).toBe(
      "none",
    );
  });

  it("unfolds when a saved card goes back to its controls", () => {
    expect(savedMotion("saved", "live", on)).toBe("unfold");
    expect(savedMotion("saved", "failed", on)).toBe("unfold");
  });

  it("does not move for a locked card or an unchanged state", () => {
    expect(savedMotion("saved", "replaced", on)).toBe("none");
    expect(savedMotion("saved", "expired", on)).toBe("none");
    expect(savedMotion("saved", "saved", on)).toBe("none");
    expect(savedMotion("live", "saving", on)).toBe("none");
  });

  it("never moves with reduced motion on", () => {
    const reduced = { reducedMotion: true, fadeInSaved: true };
    expect(savedMotion("saving", "saved", reduced)).toBe("none");
    expect(savedMotion("saved", "live", reduced)).toBe("none");
  });
});

describe("receiptWithSavedBy", () => {
  it("adds Saved by voice to a card saved by the user's spoken yes", () => {
    expect(receiptWithSavedBy("✓ Logged to Breakfast · 226 cal", "voice")).toBe(
      "✓ Logged to Breakfast · 226 cal · Saved by voice",
    );
  });

  it("says Saved by voice when the card has no receipt of its own", () => {
    expect(receiptWithSavedBy(undefined, "voice")).toBe("✓ Saved by voice");
  });

  it("leaves a tapped save's receipt alone", () => {
    expect(receiptWithSavedBy("✓ Added 3 items", undefined)).toBe(
      "✓ Added 3 items",
    );
    expect(receiptWithSavedBy(undefined, undefined)).toBeUndefined();
  });
});
