import { describe, expect, it } from "vitest";
import { dayLogHead } from "../blocks/day-log-utils";
import { caloriesLeft } from "../calories-left-utils";

const day = (calories: number) => ({ calories, protein: 0, carbs: 0, fat: 0 });

describe("caloriesLeft", () => {
  it.each([
    ["under the goal", 930, 2100, 1170, "left", "1,170 calories left today"],
    ["over it", 2220, 2100, 120, "over", "120 calories over today"],
    ["exactly on it", 2100, 2100, 0, "left", "0 calories left today"],
    ["without a goal", 830, 0, 830, "eaten", "830 calories eaten today"],
  ])("%s", (_name, eaten, goal, value, word, spoken) => {
    expect(caloriesLeft(day(eaten), day(goal))).toEqual({
      value,
      word,
      spoken,
    });
  });

  it.each([
    [930.5, 2100],
    [930.4, 2100.5],
    [2100.4, 2100],
  ])("adds up with what the day log shows: %s of %s", (eaten, goal) => {
    const shown = (words: string) => Number(words.replace(/[^\d]/g, ""));
    const log = dayLogHead(day(eaten), day(goal));
    const { value, word } = caloriesLeft(day(eaten), day(goal));
    expect(word).toBe("left");
    expect(shown(log.calories) + value).toBe(shown(log.goal!));
  });
});
