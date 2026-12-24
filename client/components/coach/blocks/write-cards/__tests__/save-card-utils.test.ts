import { describe, it, expect } from "vitest";
import { ApiError, OfflineError } from "@/lib/api-error";
import {
  getWriteCardSession,
  type WriteCardSession,
} from "../write-card-session";
import {
  saveCardTitle,
  saveCardView,
  saveFailure,
  undoFailure,
} from "../save-card-utils";
import type {
  WriteCardKind,
  WriteCardPayload,
} from "@shared/schemas/coach-write-cards";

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

describe("saveCardTitle", () => {
  const meal = (mealType: "dinner" | "lunch") => ({
    plannedDate: "2026-12-23",
    mealType,
    recipe: {
      source: "mine" as const,
      id: 1,
      title: "Bean chili",
      calories: 560,
      protein: 30,
    },
    alternatives: [],
    alreadyPlanned: null,
  });
  const row = {
    action: "add" as const,
    name: "Rice",
    quantity: null,
    unit: null,
    itemId: null,
    held: null,
    all: false,
    expiresInDays: null,
  };
  const item = { name: "Rice", quantity: null, unit: null, ticked: true };
  const list = { lists: [], defaultListId: null, newListName: "Groceries" };
  const goal = (key: "protein" | "carbs") => ({
    key,
    current: 100,
    proposed: 120,
  });

  it.each<[WriteCardKind, WriteCardPayload, string]>([
    [
      "food",
      { items: [], mealType: "breakfast", day: "today" },
      "For your food log",
    ],
    [
      "plan",
      { rows: [meal("dinner"), meal("dinner")], shoppingListId: null },
      "2 dinners for your plan",
    ],
    [
      "plan",
      { rows: [meal("dinner"), meal("lunch")], shoppingListId: null },
      "2 meals for your plan",
    ],
    ["grocery", { items: [item], ...list }, "1 item for your list"],
    ["grocery", { items: [item, item], ...list }, "2 items for your list"],
    ["pantry", { rows: [row] }, "1 change to your pantry"],
    ["goals", { rows: [goal("protein")] }, "A new daily goal"],
    ["goals", { rows: [goal("protein"), goal("carbs")] }, "New daily goals"],
    ["allergy", { allergen: "tree_nuts" }, "Add tree nuts to your allergies"],
    [
      "reminders",
      { changes: [{ key: "commitment", on: true }] },
      "Changes to your reminders",
    ],
    ["family", { name: "Sam", allergens: [] }, "Add Sam to your family"],
    [
      "family",
      { profileId: 4, name: "Sam", allergens: ["milk"] },
      "Add to Sam's allergies",
    ],
  ])("%s: %#", (kind, payload, title) => {
    expect(saveCardTitle(kind, payload, {})).toBe(title);
  });

  it("follows what the user takes off the card", () => {
    const p = {
      rows: [meal("dinner"), meal("dinner")],
      shoppingListId: null,
    };
    expect(saveCardTitle("plan", p, { removed: [true, false] })).toBe(
      "1 dinner for your plan",
    );
  });
});
