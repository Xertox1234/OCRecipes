import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { storage } from "../../storage";
import { register } from "../chat-search";

vi.mock("../../storage", () => ({ storage: { searchCoachChat: vi.fn() } }));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

const get = (query: Record<string, string>) => {
  const app = express();
  register(app);
  return request(app)
    .get("/api/chat/search")
    .query(query)
    .set("Authorization", "Bearer token");
};

describe("GET /api/chat/search", () => {
  const found = {
    results: [
      {
        messageId: 7,
        createdAt: "2026-12-10T12:00:00.000Z",
        role: "assistant" as const,
        text: null,
        lines: [{ kind: "meals" as const, text: "Chicken soup" }],
      },
    ],
    hasMore: true,
  };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.searchCoachChat).mockResolvedValue(found);
  });

  it("looks for the words in the user's own chats", async () => {
    const res = await get({ q: "Soup  chicken" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(found);
    expect(storage.searchCoachChat).toHaveBeenCalledWith("1", {
      words: ["soup", "chicken"],
      kinds: [],
      before: undefined,
    });
  });

  it("takes filters and the page before a message", async () => {
    await get({ q: "soup", kinds: "meals,photos", before: "7" });
    expect(storage.searchCoachChat).toHaveBeenCalledWith("1", {
      words: ["soup"],
      kinds: ["meals", "photos"],
      before: 7,
    });
  });

  it.each([
    {},
    { q: "" },
    { q: "a" },
    { q: "%_" },
    { q: "a\u0000bc" },
    { q: "a".repeat(101) },
    { q: "soup", kinds: "" },
    { q: "soup", kinds: "drinks" },
    { q: "soup", before: "0" },
    { q: "soup", before: "99999999999" },
    { q: "soup", userId: "2" },
  ])("refuses %j", async (query) => {
    const res = await get(query as Record<string, string>);
    expect(res.status).toBe(400);
    expect(storage.searchCoachChat).not.toHaveBeenCalled();
  });
});
