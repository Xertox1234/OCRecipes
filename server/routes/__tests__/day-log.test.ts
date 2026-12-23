import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { storage } from "../../storage";
import { civilDateString } from "../../lib/civil-date";
import { register } from "../day-log";

vi.mock("../../storage", () => ({
  storage: { getDailyLogItems: vi.fn(), getUneatenPlannedMeals: vi.fn() },
}));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

const LA = "America/Los_Angeles";

describe("GET /api/daily-log", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getDailyLogItems).mockResolvedValue([]);
    vi.mocked(storage.getUneatenPlannedMeals).mockResolvedValue([]);
  });

  it("is the signed-in user's meals on the day asked, in their zone", async () => {
    vi.mocked(storage.getDailyLogItems).mockResolvedValue([
      {
        id: 7,
        mealPlanItemId: 3,
        name: "Oat bar",
        mealType: "breakfast",
        servings: "2.00",
        calories: 400.5,
        protein: 20,
        carbs: 50,
        fat: null,
        loggedAt: new Date("2026-12-22T16:00:00Z"),
      },
    ]);
    const res = await request(createApp())
      .get("/api/daily-log?date=2026-12-22")
      .set("Authorization", "Bearer token")
      .set("X-Timezone", LA);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      date: "2026-12-22",
      items: [
        {
          id: 7,
          mealPlanItemId: 3,
          name: "Oat bar",
          mealType: "breakfast",
          servings: 2,
          calories: 400.5,
          protein: 20,
          carbs: 50,
          fat: null,
          loggedAt: "2026-12-22T16:00:00.000Z",
        },
      ],
      planned: [],
    });
    const [userId, instant, tz] = vi.mocked(storage.getDailyLogItems).mock
      .calls[0]!;
    expect(userId).toBe("1");
    expect(tz).toBe(LA);
    expect(civilDateString(instant, LA)).toBe("2026-12-22");
  });

  it("lists the day's planned meals not eaten yet", async () => {
    vi.mocked(storage.getUneatenPlannedMeals).mockResolvedValue([
      {
        id: 3,
        name: "Lentil soup",
        mealType: "dinner",
        servings: "2.00",
        calories: "600",
        forFamily: true,
      },
    ]);
    const res = await request(createApp())
      .get("/api/daily-log?date=2026-12-22")
      .set("Authorization", "Bearer token");
    expect(res.body.planned).toEqual([
      {
        id: 3,
        name: "Lentil soup",
        mealType: "dinner",
        servings: 2,
        calories: 600,
        forFamily: true,
      },
    ]);
    expect(storage.getUneatenPlannedMeals).toHaveBeenCalledWith(
      "1",
      "2026-12-22",
    );
  });

  it("sends numbers when the database sums arrive as strings", async () => {
    vi.mocked(storage.getDailyLogItems).mockResolvedValue([
      {
        id: 8,
        mealPlanItemId: null,
        name: null,
        mealType: null,
        servings: null,
        calories: "310.25" as unknown as number,
        protein: null,
        carbs: null,
        fat: null,
        loggedAt: new Date("2026-12-22T16:00:00Z"),
      },
    ]);
    const res = await request(createApp())
      .get("/api/daily-log?date=2026-12-22")
      .set("Authorization", "Bearer token");
    expect(res.body.items[0]).toMatchObject({
      name: null,
      servings: 1,
      calories: 310.25,
    });
  });

  it("is the user's own today when no date is given", async () => {
    // 03:30 UTC on the 27th is still the 26th in Los Angeles.
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-11-27T03:30:00Z"),
    });
    try {
      const res = await request(createApp())
        .get("/api/daily-log")
        .set("Authorization", "Bearer token")
        .set("X-Timezone", LA);
      expect(res.status).toBe(200);
      expect(res.body.date).toBe("2026-11-26");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["2026-02-30", "today", "2026-11-20T00:00:00Z"])(
    "rejects %s, not a calendar day (400)",
    async (date) => {
      const res = await request(createApp())
        .get(`/api/daily-log?date=${date}`)
        .set("Authorization", "Bearer token");
      expect(res.status).toBe(400);
      expect(storage.getDailyLogItems).not.toHaveBeenCalled();
    },
  );

  it("is a 500 when the day can't be read", async () => {
    vi.mocked(storage.getDailyLogItems).mockRejectedValue(new Error("db down"));
    const res = await request(createApp())
      .get("/api/daily-log?date=2026-11-20")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(500);
  });
});
