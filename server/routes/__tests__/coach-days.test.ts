import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { storage } from "../../storage";
import { register } from "../coach-days";

vi.mock("../../storage", () => ({ storage: { getCoachDays: vi.fn() } }));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

const get = (query: string, tz?: string) => {
  const app = express();
  register(app);
  const req = request(app)
    .get(`/api/chat/days${query}`)
    .set("Authorization", "Bearer token");
  return tz ? req.set("X-Timezone", tz) : req;
};

describe("GET /api/chat/days", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getCoachDays).mockResolvedValue([]);
  });

  it("returns the month's days where the phone is", async () => {
    const days = [
      {
        date: "2026-12-10",
        chat: true,
        meals: 2,
        recipes: 1,
        planned: 0,
        lists: 0,
      },
    ];
    vi.mocked(storage.getCoachDays).mockResolvedValue(days);
    const res = await get("?month=2026-12", "America/Phoenix");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ days });
    expect(storage.getCoachDays).toHaveBeenCalledWith(
      "1",
      "2026-12",
      "America/Phoenix",
    );
  });

  it.each([
    "",
    "?month=2026-13",
    "?month=2026-1",
    "?month=2026-12-01",
    "?month=1999-12",
    "?month=2026-12&month=2026-11",
    "?month=2026-12&userId=2",
  ])("refuses %s", async (query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(storage.getCoachDays).not.toHaveBeenCalled();
  });
});
