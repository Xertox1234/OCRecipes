import { describe, it, expect } from "vitest";
import {
  cookBarScrollPadding,
  DESCRIPTION_CLAMP_CHARS,
  hasCaloriesFact,
  formatTimeDisplay,
  isLongDescription,
  parseNutritionData,
  STEP_TEXT_LINE_HEIGHT,
  toDisplayedDietTags,
  uniqueTagsIgnoringCase,
} from "../recipe-detail/recipe-detail-utils";

describe("toDisplayedDietTags", () => {
  // Checkable diets show only as checked icons (owner ruling 2026-10-17);
  // every other tag stays a text chip.
  it("drops the tags the attribute icons check, keeps the rest", () => {
    expect(
      toDisplayedDietTags(["Vegan", "italian", "Gluten-Free", "keto"]),
    ).toEqual(["italian", "keto"]);
  });

  it("keeps order and drops dairy-free and vegetarian too", () => {
    expect(
      toDisplayedDietTags(["dairy free", "Low-Carb", "vegetarian", "thai"]),
    ).toEqual(["Low-Carb", "thai"]);
  });
});

describe("formatTimeDisplay", () => {
  it("returns null when both times are zero", () => {
    expect(formatTimeDisplay(0, 0)).toBeNull();
  });

  it("returns null when both times are null", () => {
    expect(formatTimeDisplay(null, null)).toBeNull();
  });

  it("returns null when both times are undefined", () => {
    expect(formatTimeDisplay(undefined, undefined)).toBeNull();
  });

  it("formats prep only", () => {
    expect(formatTimeDisplay(30, null)).toBe("30 min prep");
  });

  it("formats cook only", () => {
    expect(formatTimeDisplay(null, 20)).toBe("20 min cook");
  });

  it("formats both prep and cook", () => {
    expect(formatTimeDisplay(15, 25)).toBe("15 min prep · 25 min cook");
  });

  it("treats zero as falsy (same as null)", () => {
    expect(formatTimeDisplay(0, 45)).toBe("45 min cook");
  });
});

describe("parseNutritionData", () => {
  it("returns null when caloriesPerServing is null", () => {
    expect(
      parseNutritionData({
        caloriesPerServing: null,
        proteinPerServing: "20",
      }),
    ).toBeNull();
  });

  it("returns null when caloriesPerServing is undefined", () => {
    expect(parseNutritionData({})).toBeNull();
  });

  it("parses calories only (minimal data)", () => {
    const result = parseNutritionData({ caloriesPerServing: "695.5" });
    expect(result).toEqual({
      calories: 695.5,
      protein: undefined,
      carbs: undefined,
      fat: undefined,
    });
  });

  it("parses all macro fields", () => {
    const result = parseNutritionData({
      caloriesPerServing: "450",
      proteinPerServing: "30.5",
      carbsPerServing: "50",
      fatPerServing: "15.2",
    });
    expect(result).toEqual({
      calories: 450,
      protein: 30.5,
      carbs: 50,
      fat: 15.2,
    });
  });

  it("handles empty string caloriesPerServing as falsy", () => {
    expect(parseNutritionData({ caloriesPerServing: "" })).toBeNull();
  });

  it("parses partial macro data", () => {
    const result = parseNutritionData({
      caloriesPerServing: "200",
      proteinPerServing: "10",
    });
    expect(result).toEqual({
      calories: 200,
      protein: 10,
      carbs: undefined,
      fat: undefined,
    });
  });
});

describe("STEP_TEXT_LINE_HEIGHT", () => {
  // iOS draws a Text into a container exactly its frame's size, and with no
  // numberOfLines the last line that fits is clipped instead of wrapped. Deep
  // in a long scroll the frame comes back a hair short (43.99988 for a
  // 2-line step, measured on the simulator), so a line height whose N-line
  // total sits exactly on the 1/3-pt pixel grid leaves zero slack and drops
  // the last line. Every realistic step must measure a little taller than
  // its lines need.
  const PIXEL = 1 / 3;
  const FLOAT_NOISE = 0.001;

  it.each(Array.from({ length: 40 }, (_, i) => i + 1))(
    "leaves slack above the pixel grid for %i lines",
    (lines) => {
      const needed = lines * STEP_TEXT_LINE_HEIGHT;
      const measured = Math.ceil(needed / PIXEL - 1e-9) * PIXEL;
      expect(measured - needed).toBeGreaterThan(FLOAT_NOISE);
    },
  );

  it("stays visually 20pt", () => {
    expect(Math.abs(STEP_TEXT_LINE_HEIGHT - 20)).toBeLessThan(0.01);
  });
});

describe("uniqueTagsIgnoringCase", () => {
  // Visual QA sweep #34: "Mediterranean" and "mediterranean" showed as two
  // chips. The first spelling the recipe used is the one that stays.
  it("keeps the first spelling of a tag that repeats in another case", () => {
    expect(
      uniqueTagsIgnoringCase([
        "Mediterranean",
        "mediterranean",
        "Vegan",
        "MEDITERRANEAN",
      ]),
    ).toEqual(["Mediterranean", "Vegan"]);
  });

  it("ignores surrounding blanks when comparing", () => {
    expect(uniqueTagsIgnoringCase(["keto", " Keto "])).toEqual(["keto"]);
  });
});

describe("isLongDescription", () => {
  it("is false for a short description, which fits in two lines", () => {
    expect(isLongDescription("A quick weeknight pasta.")).toBe(false);
  });

  it("is true past the two-line budget", () => {
    expect(isLongDescription("x".repeat(DESCRIPTION_CLAMP_CHARS + 1))).toBe(
      true,
    );
  });

  it("is false for a missing description", () => {
    expect(isLongDescription(null)).toBe(false);
    expect(isLongDescription(undefined)).toBe(false);
  });
});

describe("isLongDescription — width", () => {
  const text = "x".repeat(120);

  it("is long at phone width", () => {
    expect(isLongDescription(text, 390)).toBe(true);
  });

  it("is not long on a wide layout, where the same text fits in two lines", () => {
    expect(isLongDescription(text, 820)).toBe(false);
  });
});

describe("hasCaloriesFact", () => {
  it("is true for a real calorie count", () => {
    expect(hasCaloriesFact(669.6)).toBe(true);
  });

  it.each([0, NaN, null, undefined])("is false for %s", (value) => {
    expect(hasCaloriesFact(value)).toBe(false);
  });
});

describe("cookBarScrollPadding", () => {
  it("is the default bar height before the bar is measured", () => {
    expect(cookBarScrollPadding(null, 34)).toBe(64);
  });

  it("leaves out the safe-area inset, which the screen already pads", () => {
    expect(cookBarScrollPadding(98, 34)).toBe(64);
  });

  it("grows with a bar made taller by large text", () => {
    expect(cookBarScrollPadding(130, 34)).toBe(96);
  });
});
