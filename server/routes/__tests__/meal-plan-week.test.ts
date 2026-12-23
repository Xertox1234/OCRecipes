import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { weekPlanResponseSchema } from "@shared/schemas/week-plan";
import { storage } from "../../storage";
import { getFamilyContext } from "../../services/family-context";
import { register } from "../meal-plan-week";

vi.mock("../../storage", () => ({
  storage: {
    getPlannedMealsInRange: vi.fn(),
    getEffectiveTierForUser: vi.fn(),
  },
}));
vi.mock("../../services/family-context", () => ({ getFamilyContext: vi.fn() }));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

const get = (query = "") =>
  request(createApp())
    .get(`/api/meal-plan/week${query}`)
    .set("Authorization", "Bearer token");

const salmon = {
  id: 3,
  plannedDate: "2026-12-22",
  mealType: "dinner",
  name: "Lemon salmon",
  servings: "2.00",
  calories: "520.00",
  recipeId: 9,
  imageUrl: "https://img.test/salmon.jpg",
  prepTimeMinutes: 10,
  cookTimeMinutes: 15,
  audience: "self" as const,
  familyProfileId: null,
  eaten: false,
};

describe("GET /api/meal-plan/week", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getEffectiveTierForUser).mockResolvedValue("free");
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([]);
    vi.mocked(getFamilyContext).mockResolvedValue({
      active: false,
      profileCount: 0,
    });
  });

  it("is the signed-in user's seven days from the day asked, on Free", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([salmon]);
    const res = await get("?start=2026-12-21");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      startDate: "2026-12-21",
      meals: [
        {
          id: 3,
          plannedDate: "2026-12-22",
          mealType: "dinner",
          name: "Lemon salmon",
          servings: 2,
          calories: 520,
          recipeId: 9,
          imageUrl: "https://img.test/salmon.jpg",
          minutes: 25,
          audience: "self",
          familyProfileId: null,
          eaten: false,
        },
      ],
    });
    expect(weekPlanResponseSchema.safeParse(res.body).success).toBe(true);
    expect(storage.getPlannedMealsInRange).toHaveBeenCalledWith(
      "1",
      "2026-12-21",
      "2026-12-27",
      { includeProfileMeals: false },
    );
  });

  it("asks for one family member's meals only while family planning is on", async () => {
    vi.mocked(getFamilyContext).mockResolvedValue({
      active: true,
      profileCount: 2,
    });
    await get("?start=2026-12-21");
    expect(vi.mocked(storage.getPlannedMealsInRange).mock.calls[0]![3]).toEqual(
      { includeProfileMeals: true },
    );
  });

  it.each([
    [null, 15, 15],
    [10, null, 10],
    [null, null, null],
    [0, 0, null],
  ])("prep %s and cook %s is %s minutes", async (prep, cook, minutes) => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([
      { ...salmon, prepTimeMinutes: prep, cookTimeMinutes: cook },
    ]);
    const res = await get("?start=2026-12-21");
    expect(res.body.meals[0].minutes).toBe(minutes);
  });

  it("keeps unknown calories null and reads no servings as one", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockResolvedValue([
      { ...salmon, calories: null, servings: null },
    ]);
    const res = await get("?start=2026-12-21");
    expect(res.body.meals[0]).toMatchObject({ calories: null, servings: 1 });
  });

  it("starts on the user's own today when no day is given", async () => {
    // 03:30 UTC on the 27th is still the 26th in Los Angeles.
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-11-27T03:30:00Z"),
    });
    try {
      const res = await get().set("X-Timezone", "America/Los_Angeles");
      expect(res.body.startDate).toBe("2026-11-26");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["2026-02-30", "today", "2026-11-20T00:00:00Z"])(
    "rejects %s, not a calendar day (400)",
    async (start) => {
      const res = await get(`?start=${start}`);
      expect(res.status).toBe(400);
      expect(storage.getPlannedMealsInRange).not.toHaveBeenCalled();
    },
  );

  it("is a 500 when the week can't be read", async () => {
    vi.mocked(storage.getPlannedMealsInRange).mockRejectedValue(
      new Error("db down"),
    );
    expect((await get("?start=2026-12-21")).status).toBe(500);
  });
});
