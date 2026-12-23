import { describe, it, expect } from "vitest";
import { ApiError, OfflineError } from "@/lib/api-error";
import {
  getWriteCardSession,
  type WriteCardSession,
} from "../write-card-session";
import { saveCardView, saveFailure, undoFailure } from "../save-card-utils";

const session = (patch: Partial<WriteCardSession> = {}): WriteCardSession => ({
  ...getWriteCardSession("none"),
  ...patch,
});

describe("saveCardView", () => {
  it("follows the server's status until this phone did something", () => {
    expect(saveCardView("live", session())).toBe("open");
    expect(saveCardView("saved", session())).toBe("saved");
    expect(saveCardView("expired", session())).toBe("closed");
    expect(saveCardView("replaced", session())).toBe("closed");
  });

  it("says a save was undone, also once the card has closed", () => {
    const undone = session({ status: "live", undone: true });
    expect(saveCardView("live", undone)).toBe("undone");
    expect(saveCardView("expired", undone)).toBe("undone");
    // Saved again somewhere else.
    expect(saveCardView("saved", undone)).toBe("saved");
  });

  it("never says a card this phone just saved was not", () => {
    // A newer card locks it here before the saved copy has arrived.
    expect(saveCardView("expired", session({ status: "saved" }))).toBe("saved");
  });
});

describe("saveFailure", () => {
  it("says nothing changed when the server failed, and offers another try", () => {
    expect(saveFailure(new ApiError("500: x", undefined, 500))).toEqual({
      message: "That didn't save. Nothing changed.",
      retry: true,
      stale: false,
    });
  });

  it("says nothing changed when it was never sent", () => {
    expect(saveFailure(new OfflineError())).toEqual({
      message: "You're offline. Nothing changed.",
      retry: true,
      stale: false,
    });
  });

  it("does not claim to know when the answer never came", () => {
    expect(saveFailure(new TypeError("Network request failed"))).toEqual({
      message:
        "Can't tell if that saved. Check your connection and try again: it won't be added twice.",
      retry: true,
      stale: true,
    });
  });

  it.each([502, 503, 504])(
    "does not claim to know when a gateway answered with %i",
    (status) => {
      const err = new ApiError(`${status}: x`, undefined, status);
      expect(saveFailure(err)).toMatchObject({
        message: expect.stringMatching(/^Can't tell if that saved/),
        retry: true,
        stale: true,
      });
      expect(undoFailure(err)).toMatchObject({
        message: expect.stringMatching(/^Can't tell if that was undone/),
        retry: true,
        stale: true,
      });
    },
  );

  it("asks to wait when there were too many", () => {
    const f = saveFailure(new ApiError("429: x", "RATE_LIMITED", 429));
    expect(f.message).toBe(
      "Too many saves at once. Nothing changed. Wait a moment and try again.",
    );
    expect(f.retry).toBe(true);
  });

  it("gives the server's reason and reads the card again when it refused", () => {
    expect(
      saveFailure(
        new ApiError(
          '400: {"error":"This card is from an earlier day."}',
          "VALIDATION_ERROR",
          400,
        ),
      ),
    ).toEqual({
      message: "This card is from an earlier day.",
      retry: false,
      stale: true,
    });
    expect(saveFailure(new ApiError("409: x", "CARD_LOCKED", 409))).toEqual({
      message: "This card was replaced by a newer one.",
      retry: false,
      stale: true,
    });
    expect(saveFailure(new ApiError("404: x", "NOT_FOUND", 404))).toMatchObject(
      { retry: false, stale: true },
    );
  });
});

describe("undoFailure", () => {
  it("speaks of the undo, not of a save", () => {
    expect(undoFailure(new ApiError("500: x", undefined, 500))).toEqual({
      message: "That wasn't undone. Try again.",
      retry: true,
      stale: false,
    });
    expect(undoFailure(new TypeError("Network request failed"))).toEqual({
      message: "Can't tell if that was undone. Check your connection.",
      retry: true,
      stale: true,
    });
  });

  it("does not speak of a save when the server refused with no reason", () => {
    expect(undoFailure(new ApiError("404: x", "NOT_FOUND", 404))).toEqual({
      message: "That can't be undone.",
      retry: false,
      stale: true,
    });
  });

  it("is final when it is too late", () => {
    expect(undoFailure(new ApiError("409: x", "UNDO_EXPIRED", 409))).toEqual({
      message: "It's too late to undo this.",
      retry: false,
      stale: true,
    });
  });
});
