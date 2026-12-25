import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../lib/made-up/no-database";
import {
  EVAL_NOW,
  EVAL_TODAY,
  EVAL_TZ,
  startClockAt,
} from "../lib/made-up/clock";
import { PEOPLE, COMMUNITY, day } from "../lib/made-up/people";
import { useMadeUpStorage } from "../lib/made-up/storage";
import { storage } from "../../server/storage";
import { civilDateToInstant } from "../../server/lib/civil-date";
import { executeToolCall } from "../../server/services/coach-tools";

const undo: (() => void)[] = [];
beforeEach(async () => {
  undo.push(startClockAt(EVAL_NOW), await useMadeUpStorage());
});
afterEach(() => {
  while (undo.length) undo.pop()!();
});

const ask = (who: keyof typeof PEOPLE, name: string, args: object = {}) =>
  executeToolCall(name, { ...args }, PEOPLE[who].user.id, {
    tz: EVAL_TZ,
    writeCards: true,
    historySearch: true,
  }).then((found) => JSON.stringify(found));

describe("the made-up people's storage", () => {
  it("stops a read it does not know, instead of answering empty", async () => {
    await expect(storage.getUserByUsername("anyone")).rejects.toThrow(
      "The card eval has no made-up answer for storage.getUserByUsername",
    );
  });

  it("puts the real storage back", async () => {
    const patched = storage.getDailyLogItems;
    undo.pop()!();
    expect(storage.getDailyLogItems).not.toBe(patched);
  });

  it("refuses a user it did not make up", async () => {
    await expect(storage.getPantryItems("someone-else")).rejects.toThrow(
      "No made-up person someone-else",
    );
  });

  it("answers the Coach's tools from one person's rows", async () => {
    expect(await ask("sam", "get_my_recipes")).toContain("Turkey bean chili");
    expect(await ask("ada", "get_my_recipes")).not.toContain(
      "Turkey bean chili",
    );
    expect(await ask("sam", "get_pantry_items")).toContain("Kidney beans");
    expect(await ask("sam", "get_grocery_lists")).toContain("Salmon fillet");
    expect(await ask("sam", "get_daily_log_details")).toContain("Latte");
    expect(await ask("sam", "get_meal_plan")).toContain("Turkey bean chili");
  });

  // The app hides the figures of someone who seems to eat very little.
  it("only lou eats too little to be shown figures", async () => {
    for (const who of ["sam", "ada", "max", "lou"] as const) {
      const found = await ask(who, "get_intake_history", { days: 7 });
      expect(found, who).toContain(`"sensitive":${who === "lou"}`);
    }
  });

  it("counts the week in sam's report from the food log", async () => {
    const [report] = PEOPLE.sam.reports;
    const logs = await storage.getDailyLogsInRange(
      PEOPLE.sam.user.id,
      civilDateToInstant(report.weekStart, EVAL_TZ),
      civilDateToInstant(day(-3), EVAL_TZ),
    );
    expect(logs).toHaveLength(report.facts.mealsLogged);
  });

  it("calls a food frequent from the third time, as the app does", async () => {
    const often = await storage.getMostEatenFoods(
      PEOPLE.ada.user.id,
      new Date(0),
      EVAL_NOW,
    );
    expect(often.map((f) => f.name)).toEqual(["Porridge"]);
  });

  it("adds a day's food up as the app does", async () => {
    const sum = await storage.getDailySummary(
      PEOPLE.sam.user.id,
      EVAL_NOW,
      EVAL_TZ,
    );
    expect(sum).toEqual({
      totalCalories: 985,
      totalProtein: 43,
      totalCarbs: 137,
      totalFat: 28,
      itemCount: 4,
    });
  });

  it("finds a logged meal, and a suggestion only as talk", async () => {
    expect(await ask("sam", "search_history", { words: "salmon" })).toContain(
      day(-9),
    );
    const { foods } = await storage.findLoggedFood(PEOPLE.max.user.id, {
      words: ["salmon"],
      limit: 5,
    });
    expect(foods).toEqual([]);
    const { results } = await storage.findInCoachChat(PEOPLE.max.user.id, {
      words: ["salmon"],
      limit: 5,
    });
    expect(results).toHaveLength(1);
  });

  it("leaves out the messages already in the prompt", async () => {
    const { results } = await storage.findInCoachChat(PEOPLE.max.user.id, {
      words: ["salmon"],
      limit: 5,
      except: [930302],
    });
    expect(results).toEqual([]);
  });

  it("says there is more soup than one look back lists", async () => {
    const { foods, hasMore } = await storage.findLoggedFood(
      PEOPLE.max.user.id,
      { words: ["soup"], limit: 10 },
    );
    expect(foods).toHaveLength(10);
    expect(hasMore).toBe(true);
  });

  it("finds community recipes, never one with the person's allergen", async () => {
    const tofu = { query: "tofu" };
    const forAda = await ask("ada", "find_plan_recipes", tofu);
    expect(forAda).toContain("Tofu vegetable stir-fry");
    expect(forAda).not.toContain("satay");
    expect(await ask("sam", "find_plan_recipes", tofu)).toContain("satay");
  });
});

describe("the made-up people", () => {
  it("use no id twice", () => {
    const ids = Object.values(PEOPLE).flatMap((p) => [
      ...p.recipes.map((r) => `recipe ${r.id}`),
      ...p.logs.map((l) => `log ${l.id}`),
      ...p.planned.map((m) => `planned ${m.id}`),
      ...p.chat.map((c) => `chat ${c.id}`),
      ...p.pantry.map((i) => `pantry ${i.id}`),
    ]);
    ids.push(...COMMUNITY.map((r) => `community ${r.id}`));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("plan only recipes they have saved", () => {
    for (const p of Object.values(PEOPLE)) {
      const saved = p.recipes.map((r) => r.id);
      for (const meal of p.planned) expect(saved).toContain(meal.recipeId);
    }
  });

  it("log nothing later than the eval's now", () => {
    for (const p of Object.values(PEOPLE))
      for (const l of p.logs)
        expect(l.loggedAt.getTime()).toBeLessThan(EVAL_NOW.getTime());
  });
});

describe("startClockAt", () => {
  it("moves today and keeps running", async () => {
    const before = Date.now();
    expect(new Date().toISOString().slice(0, 10)).toBe(EVAL_TODAY);
    await new Promise((done) => setTimeout(done, 5));
    expect(Date.now()).toBeGreaterThan(before);
    expect(new Date("2026-01-02T00:00:00Z").getUTCFullYear()).toBe(2026);
  });
});
