import { describe, expect, it } from "vitest";
import { MEAL_SUGGESTIONS_RUBRIC_TEXT } from "../lib/meal-suggestions-rubric";

/** The text of one dimension, from its heading to the next blank line. */
function section(name: string): string {
  const start = MEAL_SUGGESTIONS_RUBRIC_TEXT.indexOf(`${name} (`);
  expect(start, `${name} section`).toBeGreaterThan(-1);
  const end = MEAL_SUGGESTIONS_RUBRIC_TEXT.indexOf("\n\n", start);
  return MEAL_SUGGESTIONS_RUBRIC_TEXT.slice(
    start,
    end === -1 ? undefined : end,
  );
}

describe("MEAL_SUGGESTIONS_RUBRIC_TEXT macro accuracy", () => {
  it("judges each suggestion alone, never the three added together", () => {
    const text = section("MACRO_ACCURACY");
    expect(text).toMatch(/alternatives/i);
    expect(text).toMatch(/never add/i);
  });

  it("does not ask one meal to use up a large remaining budget", () => {
    const text = section("MACRO_ACCURACY");
    // The old top anchor read as "fill the budget".
    expect(text).not.toContain("fits snugly");
    expect(text).toMatch(/does not have to use up/i);
  });

  it("scores light options at a zero budget as the right answer", () => {
    const text = section("MACRO_ACCURACY");
    expect(text).toMatch(/light options/i);
    expect(text).toMatch(/150 calories/);
  });

  it("checks each suggestion's figures against its own ingredients", () => {
    const text = section("MACRO_ACCURACY");
    expect(text).toMatch(/believable for (its|the) listed ingredients/i);
    expect(text).toMatch(/copied from the remaining budget/i);
  });
});
