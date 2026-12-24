import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api-error";
import {
  beverageLogErrorMessage,
  isNumericCalorieInput,
  hasModifiers,
  formatBeverageConfirmation,
  capitalize,
} from "../beverage-picker-utils";

describe("isNumericCalorieInput", () => {
  it("returns true for whole numbers", () => {
    expect(isNumericCalorieInput("150")).toBe(true);
    expect(isNumericCalorieInput("0")).toBe(true);
    expect(isNumericCalorieInput("5000")).toBe(true);
  });

  it("returns true for decimal numbers", () => {
    expect(isNumericCalorieInput("200.5")).toBe(true);
    expect(isNumericCalorieInput("0.5")).toBe(true);
  });

  it("returns false for text", () => {
    expect(isNumericCalorieInput("matcha latte")).toBe(false);
    expect(isNumericCalorieInput("")).toBe(false);
    expect(isNumericCalorieInput("7Up")).toBe(false);
  });

  it("trims whitespace", () => {
    expect(isNumericCalorieInput("  150  ")).toBe(true);
  });

  it("rejects mixed input", () => {
    expect(isNumericCalorieInput("150cal")).toBe(false);
    expect(isNumericCalorieInput("150 kcal")).toBe(false);
  });
});

describe("hasModifiers", () => {
  it("returns true for coffee and tea", () => {
    expect(hasModifiers("coffee")).toBe(true);
    expect(hasModifiers("tea")).toBe(true);
  });

  it("returns false for other beverages", () => {
    expect(hasModifiers("water")).toBe(false);
    expect(hasModifiers("milk")).toBe(false);
    expect(hasModifiers("soda")).toBe(false);
    expect(hasModifiers("custom")).toBe(false);
  });
});

describe("formatBeverageConfirmation", () => {
  it("formats confirmation with size initial", () => {
    expect(formatBeverageConfirmation("Coffee", "medium")).toBe(
      "Coffee (M) added",
    );
  });

  it("capitalizes size initial", () => {
    expect(formatBeverageConfirmation("Tea", "small")).toBe("Tea (S) added");
    expect(formatBeverageConfirmation("Milk", "large")).toBe("Milk (L) added");
  });
});

describe("capitalize", () => {
  it("capitalizes the first letter", () => {
    expect(capitalize("cream")).toBe("Cream");
    expect(capitalize("sugar")).toBe("Sugar");
  });

  it("handles single character", () => {
    expect(capitalize("a")).toBe("A");
  });

  it("handles empty string", () => {
    expect(capitalize("")).toBe("");
  });
});

describe("beverageLogErrorMessage", () => {
  it("passes on the advice to enter calories when the drink was not found", () => {
    expect(
      beverageLogErrorMessage(
        new ApiError("422: {}", "NUTRITION_LOOKUP_FAILED", 422),
      ),
    ).toBe(
      "Couldn't find nutrition data for this drink. Choose Custom and enter its calories instead.",
    );
  });

  it("says to try again when the lookup is down (same code, 503)", () => {
    expect(
      beverageLogErrorMessage(
        new ApiError("503: {}", "NUTRITION_LOOKUP_FAILED", 503),
      ),
    ).toBe("Nutrition lookup is temporarily unavailable. Please try again.");
  });

  it("does not blame the nutrition lookup for a 503 without its code", () => {
    expect(
      beverageLogErrorMessage(
        new ApiError("503: <html></html>", undefined, 503),
      ),
    ).toBe("Couldn't log this drink. Please try again.");
  });

  it("does not blame the nutrition lookup for a 422 without its code", () => {
    expect(
      beverageLogErrorMessage(new ApiError("422: {}", undefined, 422)),
    ).toBe("Couldn't log this drink. Please try again.");
  });

  it("says the drink is already being logged when the first request is still running", () => {
    expect(
      beverageLogErrorMessage(
        new ApiError("409: {}", "REQUEST_IN_FLIGHT", 409),
      ),
    ).toBe("This drink is already being logged.");
  });

  it("asks to wait when rate limited", () => {
    expect(
      beverageLogErrorMessage(new ApiError("429: {}", "RATE_LIMITED", 429)),
    ).toBe("Too many requests. Please wait a moment and try again.");
  });

  it("does not blame the network, or show the raw body, for any other server error", () => {
    expect(
      beverageLogErrorMessage(new ApiError('500: {"error":"boom"}', "X", 500)),
    ).toBe("Couldn't log this drink. Please try again.");
  });

  it("blames the network only when no server answered", () => {
    expect(
      beverageLogErrorMessage(new TypeError("Network request failed")),
    ).toBe("Network error. Please try again.");
  });
});
