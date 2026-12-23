import { ApiError } from "@/lib/api-error";
import { groceryGenerateErrorMessage } from "../grocery-generate-utils";

const refusal = (code: string | undefined, status = 400) =>
  new ApiError(`${status}: refused`, code, status);

describe("groceryGenerateErrorMessage", () => {
  it("asks for fewer days when the range has too many items for one list", () => {
    expect(groceryGenerateErrorMessage(refusal("LIMIT_REACHED"))).toBe(
      "Too many items for one list. Choose fewer days.",
    );
  });

  it("asks for fewer days when the range is longer than the plan allows", () => {
    expect(groceryGenerateErrorMessage(refusal("DATE_RANGE_LIMIT"))).toBe(
      "That's more days than your plan allows. Choose fewer days.",
    );
  });

  it("asks to delete a list when there are as many as there can be", () => {
    expect(groceryGenerateErrorMessage(refusal("GROCERY_LISTS_FULL"))).toBe(
      "You have 50 grocery lists, the most you can keep. Delete one first.",
    );
  });

  it("points at the dates when what the sheet sent is refused", () => {
    expect(groceryGenerateErrorMessage(refusal("VALIDATION_ERROR"))).toBe(
      "Couldn't make that list. Check the dates and try again.",
    );
  });

  it("asks to wait after too many requests, with or without the code", () => {
    for (const code of ["RATE_LIMITED", undefined]) {
      expect(groceryGenerateErrorMessage(refusal(code, 429))).toBe(
        "Too many requests. Wait a minute and try again.",
      );
    }
  });

  it("names no cause for a refusal it doesn't know", () => {
    expect(groceryGenerateErrorMessage(refusal("TOKEN_EXPIRED", 401))).toBe(
      "Couldn't make that list. Try again.",
    );
  });

  it("says nothing for a double tap: the first request owns the outcome", () => {
    expect(
      groceryGenerateErrorMessage(refusal("REQUEST_IN_FLIGHT", 409)),
    ).toBeNull();
  });

  it("says nothing for a server error: the global toast already shows it", () => {
    expect(
      groceryGenerateErrorMessage(refusal("INTERNAL_ERROR", 500)),
    ).toBeNull();
    expect(groceryGenerateErrorMessage(new Error("network down"))).toBeNull();
  });
});
