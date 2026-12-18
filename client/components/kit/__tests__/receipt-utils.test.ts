import { describe, it, expect } from "vitest";

import { receiptSpoken, receiptText } from "../receipt-utils";

describe("receiptText", () => {
  it("joins the parts with middle dots and drops empty ones", () => {
    expect(
      receiptText({
        action: "Logged lunch",
        subject: "Chicken wrap",
        detail: "540 kcal",
      }),
    ).toBe("Logged lunch · Chicken wrap · 540 kcal");
    expect(receiptText({ action: "Added to groceries", subject: "Eggs" })).toBe(
      "Added to groceries · Eggs",
    );
    expect(receiptText({ action: "Saved", subject: "  ", detail: "" })).toBe(
      "Saved",
    );
  });
});

describe("receiptSpoken", () => {
  it("reads as a sentence, using the spoken detail when given", () => {
    expect(
      receiptSpoken({
        action: "Logged lunch",
        subject: "Chicken wrap",
        detail: "540 kcal",
        spokenDetail: "540 calories",
      }),
    ).toBe("Logged lunch, Chicken wrap, 540 calories");
  });

  it("says when the write was undone", () => {
    expect(
      receiptSpoken({ action: "Logged lunch", subject: "Chicken wrap" }, true),
    ).toBe("Undone: Logged lunch, Chicken wrap");
  });
});
