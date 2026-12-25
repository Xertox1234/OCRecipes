import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import {
  ComposedButtonNotFound,
  readNeedsNow,
  tapComposedCard,
} from "../../services/composed-card/tap";
import { WriteCardEditError } from "../../services/write-cards";
import { register } from "../coach-composed";
import { composedUsedSchema } from "@shared/schemas/composed-card";
import { composedNeedsNowSchema } from "@shared/schemas/composed-tap";

vi.mock("../../services/composed-card/tap", async (actual) => ({
  ...(await actual<typeof import("../../services/composed-card/tap")>()),
  tapComposedCard: vi.fn(),
  readNeedsNow: vi.fn(),
}));
vi.mock("../../storage", () => ({ storage: {} }));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");

const app = express();
app.use(express.json());
register(app);

const used = {
  buttonId: "main",
  choice: 0,
  cardId: "6f1c2b9e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  receipt: "Bean chili is planned for Saturday",
  canUndo: true,
};
const tap = {
  messageId: 7,
  blockIndex: 1,
  buttonId: "main",
  choice: 0,
  people: null,
};
const needs = { messageId: 7, blockIndex: 1, people: 6 };
const send = (path: "tap" | "needs", body: object) =>
  request(app)
    .post(`/api/coach/composed/${path}`)
    .set("X-Timezone", "America/Phoenix")
    .send(body);

beforeEach(() => vi.clearAllMocks());

describe("POST /api/coach/composed/tap", () => {
  it("answers 201 with what was saved, then 200 when it was already", async () => {
    const order: string[] = [];
    vi.mocked(tapComposedCard)
      .mockImplementationOnce(async (_tap, ctx) => {
        ctx.afterCommit?.(() => order.push("after commit"));
        order.push("saved");
        return { status: "saved", used };
      })
      .mockResolvedValueOnce({ status: "already_saved", used });
    const first = await send("tap", tap);
    expect([first.status, first.body]).toEqual([201, used]);
    // What the phone reads it with.
    expect(composedUsedSchema.parse(first.body)).toEqual(used);
    expect(order).toEqual(["saved", "after commit"]);
    expect((await send("tap", tap)).status).toBe(200);
    expect(tapComposedCard).toHaveBeenLastCalledWith(
      tap,
      expect.objectContaining({ userId: "1", tz: "America/Phoenix" }),
    );
  });

  it("takes nothing but the pointer and the pick", async () => {
    for (const body of [
      {},
      { ...tap, recipeId: 5 },
      { ...tap, buttonId: "other" },
      { ...tap, people: 25 },
      { ...tap, choice: 5 },
    ]) {
      expect((await send("tap", body)).status).toBe(400);
    }
    expect(tapComposedCard).not.toHaveBeenCalled();
  });

  it("says why it could not save, and hides what went wrong inside", async () => {
    vi.mocked(tapComposedCard).mockRejectedValueOnce(
      new ComposedButtonNotFound(),
    );
    expect((await send("tap", tap)).status).toBe(404);
    vi.mocked(tapComposedCard).mockRejectedValueOnce(
      new WriteCardEditError("That day is over."),
    );
    const refused = await send("tap", tap);
    expect([refused.status, refused.body.error]).toEqual([
      400,
      "That day is over.",
    ]);
    vi.mocked(tapComposedCard).mockRejectedValueOnce(new Error("secret"));
    const failed = await send("tap", tap);
    expect(failed.status).toBe(500);
    expect(JSON.stringify(failed.body)).not.toContain("secret");
  });
});

describe("POST /api/coach/composed/needs", () => {
  it("answers with the ingredients for the people asked about", async () => {
    const now = {
      needs: {
        part: "needs" as const,
        recipe: { source: "mine" as const, id: 1, title: "Bean chili" },
        servings: 4,
        people: 6,
        rows: [
          { name: "beans", quantity: 2, unit: "can", state: "need" as const },
        ],
      },
      groceries: { label: "Add 1 item to groceries" },
    };
    vi.mocked(readNeedsNow).mockResolvedValueOnce(now);
    const res = await send("needs", needs);
    expect([res.status, res.body]).toEqual([200, now]);
    expect(composedNeedsNowSchema.parse(res.body)).toEqual(now);
    expect((await send("needs", { ...needs, people: 0 })).status).toBe(400);
    vi.mocked(readNeedsNow).mockRejectedValueOnce(new ComposedButtonNotFound());
    expect((await send("needs", needs)).status).toBe(404);
  });
});
