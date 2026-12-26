import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { ErrorCode } from "@shared/constants/error-codes";
import type { AiSend } from "@shared/schema";
import { aiSendsPageSchema } from "@shared/schemas/ai-sends";
import { sendError } from "../../lib/api-errors";
import { requireAuth } from "../../middleware/auth";
import { storage } from "../../storage";
import { register } from "../ai-sends";

vi.mock("../../storage", () => ({ storage: { listAiSends: vi.fn() } }));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

const row: AiSend = {
  id: 9,
  userId: "1",
  requestId: "server-event-id",
  occasion: "coach",
  sent: ["message", "goals"],
  lookedUp: ["groceries"],
  companies: ["OpenRouter", "Microsoft Azure"],
  messageId: 41,
  createdAt: new Date("2026-12-25T18:00:00.000Z"),
};

function get(query = "") {
  const app = express();
  register(app);
  return request(app)
    .get(`/api/user/ai-sends${query}`)
    .set("Authorization", "Bearer token");
}

describe("GET /api/user/ai-sends", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.listAiSends).mockResolvedValue({
      sends: [row],
      nextCursor: 9,
    });
  });

  it("returns the signed-in user's entries, without our own ids", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(storage.listAiSends).toHaveBeenCalledWith("1", undefined);
    expect(res.body).toEqual({
      sends: [
        {
          id: 9,
          occasion: "coach",
          sent: ["message", "goals"],
          lookedUp: ["groceries"],
          companies: ["OpenRouter", "Microsoft Azure"],
          messageId: 41,
          createdAt: "2026-12-25T18:00:00.000Z",
        },
      ],
      nextCursor: 9,
    });
    expect(aiSendsPageSchema.parse(res.body)).toEqual(res.body);
  });

  it("asks for the page after the cursor", async () => {
    vi.mocked(storage.listAiSends).mockResolvedValue({
      sends: [],
      nextCursor: null,
    });
    const res = await get("?before=9");
    expect(storage.listAiSends).toHaveBeenCalledWith("1", 9);
    expect(res.body).toEqual({ sends: [], nextCursor: null });
  });

  it.each(["?before=abc", "?before=0", "?before=1.5", "?before=2147483648"])(
    "refuses %s",
    async (query) => {
      const res = await get(query);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VALIDATION_ERROR");
      expect(storage.listAiSends).not.toHaveBeenCalled();
    },
  );

  it("takes no user from the caller", async () => {
    expect((await get("?userId=2")).status).toBe(400);
    expect(storage.listAiSends).not.toHaveBeenCalled();
  });

  it("needs a signed-in user", async () => {
    vi.mocked(requireAuth).mockImplementationOnce(async (_req, res) => {
      sendError(res, 401, "No token", ErrorCode.UNAUTHORIZED);
    });
    expect((await get()).status).toBe(401);
    expect(storage.listAiSends).not.toHaveBeenCalled();
  });

  it("is a 500 when the read fails", async () => {
    vi.mocked(storage.listAiSends).mockRejectedValue(new Error("db down"));
    const res = await get();
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("db down");
  });
});

describe("aiSendsPageSchema", () => {
  it("turns names this app doesn't know into one 'other'", () => {
    const page = aiSendsPageSchema.parse({
      sends: [
        {
          ...row,
          occasion: "new_occasion",
          sent: ["message", "new_a", "new_b"],
          lookedUp: ["new_c"],
          createdAt: row.createdAt.toISOString(),
        },
      ],
      nextCursor: null,
    });
    expect(page.sends[0]).toMatchObject({
      occasion: "other",
      sent: ["message", "other"],
      lookedUp: ["other"],
    });
  });
});
