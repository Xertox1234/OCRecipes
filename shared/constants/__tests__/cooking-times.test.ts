import { describe, expect, it } from "vitest";
import { describeCookingTime } from "../cooking-times";

// The profile stores an id ("quick"). Sent raw, a prompt says "quick", which a
// model reads loosely; the label the user picked also carries the real time.
describe("describeCookingTime", () => {
  it.each([
    ["quick", "Quick (under 30 minutes)"],
    ["moderate", "Moderate (30-60 minutes)"],
    ["leisurely", "Leisurely (1+ hours, no rush)"],
  ])("gives the label and the real time for %s", (id, expected) => {
    expect(describeCookingTime(id)).toBe(expected);
  });

  it.each([["15 minutes"], ["under_30_min"], ["Quick"], ["toString"]])(
    "returns a value that is not a stored id unchanged: %s",
    (value) => {
      expect(describeCookingTime(value)).toBe(value);
    },
  );
});
