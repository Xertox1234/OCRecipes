import { describe, it, expect, beforeEach, vi } from "vitest";
import { storage } from "../../storage";
import { addCivilDays } from "../../lib/civil-date";
import { createMockUser } from "../../__tests__/factories";
import { readIntakeWindow } from "../intake-window";

vi.mock("../../storage", () => ({
  storage: {
    getDailySummary: vi.fn(),
    getUser: vi.fn(),
  },
}));

const TO = "2026-12-06";

const summary = (calories: number, protein: number, itemCount = 3) => ({
  totalCalories: calories,
  totalProtein: protein,
  totalCarbs: 100,
  totalFat: 50,
  itemCount,
});

describe("readIntakeWindow", () => {
  beforeEach(() => {
    vi.mocked(storage.getDailySummary).mockReset();
    vi.mocked(storage.getUser).mockReset();
    vi.mocked(storage.getUser).mockResolvedValue(
      createMockUser({
        id: "user-1",
        dailyCalorieGoal: 2000,
        dailyProteinGoal: 100,
        dailyCarbsGoal: null,
        dailyFatGoal: null,
      }),
    );
    vi.mocked(storage.getDailySummary).mockResolvedValue(summary(2000, 120));
  });

  it("reads count days ending at to, oldest first", async () => {
    const w = await readIntakeWindow("user-1", "UTC", TO, 3);
    expect(w.days.map((d) => d.date)).toEqual([
      addCivilDays(TO, -2),
      addCivilDays(TO, -1),
      TO,
    ]);
    expect(w.from).toBe(addCivilDays(TO, -2));
    expect(w.to).toBe(TO);
  });

  it("judges the guard over at least seven days even for a short window", async () => {
    const lowDay = summary(300, 10);
    vi.mocked(storage.getDailySummary).mockImplementation(
      async (_u, instant) => {
        // The last read is `to`; every earlier day is low.
        const isTo = vi.mocked(storage.getDailySummary).mock.calls.length === 7;
        void instant;
        return isTo ? summary(2000, 120) : lowDay;
      },
    );
    const w = await readIntakeWindow("user-1", "UTC", TO, 1);
    expect(w.sensitive).toBe(true);
    expect(w.days).toHaveLength(1);
  });

  it("an unset or zero goal is null", async () => {
    vi.mocked(storage.getUser).mockResolvedValue(
      createMockUser({
        id: "user-1",
        dailyCalorieGoal: 2000,
        dailyProteinGoal: 0,
        dailyCarbsGoal: null,
        dailyFatGoal: null,
      }),
    );
    const w = await readIntakeWindow("user-1", "UTC", TO, 1);
    expect(w.goals.protein).toBeNull();
    expect(w.goals.calories).toBe(2000);
  });
});
