import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import helmet from "helmet";
import request from "supertest";
import { storage } from "../../storage";
import { signRecipeReviewToken } from "../../lib/recipe-review-token";
import { signVerificationToken } from "../../lib/verification-token";
import { register } from "../recipe-review";

vi.mock("../../storage", () => ({
  storage: {
    getRecipeForReview: vi.fn(),
    takeDownRecipe: vi.fn(),
    putBackRecipe: vi.fn(),
  },
}));
vi.mock("express-rate-limit");

function createApp() {
  const app = express();
  // As in server/index.ts: helmet first, then the form parser.
  app.use(helmet());
  app.use(express.urlencoded({ extended: false }));
  register(app);
  return app;
}

const token = signRecipeReviewToken(7);
const recipe = {
  id: 7,
  title: "Soup",
  description: null,
  imageUrl: null,
  ingredients: [],
  instructions: ["Boil"],
  isPublic: true,
  takenDownAt: null,
  sharedWhenTakenDown: null,
  reports: [{ reason: "unsafe" as const, count: 1 }],
};

describe("recipe review routes", () => {
  let app: express.Express;
  const open = (t: string) =>
    request(app).get("/recipe-review").query({ token: t });
  const press = (body: object) =>
    request(app).post("/recipe-review").type("form").send(body);
  const expectNothingChanged = () => {
    expect(storage.takeDownRecipe).not.toHaveBeenCalled();
    expect(storage.putBackRecipe).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("R2_PUBLIC_BASE_URL", "https://img.example.test/base");
    app = createApp();
    vi.mocked(storage.getRecipeForReview).mockResolvedValue(recipe);
    vi.mocked(storage.takeDownRecipe).mockResolvedValue(true);
    vi.mocked(storage.putBackRecipe).mockResolvedValue(true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("opening the link shows the recipe and changes nothing", async () => {
    const res = await open(token);
    expect(res.status).toBe(200);
    expect(res.type).toBe("text/html");
    expect(res.text).toContain("Take it down</button>");
    expect(storage.getRecipeForReview).toHaveBeenCalledWith(7);
    expectNothingChanged();
  });

  it("an action in the address does nothing", async () => {
    await request(app)
      .get("/recipe-review")
      .query({ token, action: "take_down" });
    await request(app).head("/recipe-review").query({ token });
    expectNothingChanged();
  });

  it("is never cached, runs no scripts and loads pictures from our host only", async () => {
    const res = await open(token);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    const csp = res.headers["content-security-policy"];
    expect(csp.split("; ")).toEqual([
      "default-src 'none'",
      "img-src 'self' https://img.example.test",
      "style-src 'unsafe-inline'",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ]);
  });

  it.each([
    ["take_down", "takeDownRecipe", "putBackRecipe"],
    ["put_back", "putBackRecipe", "takeDownRecipe"],
  ] as const)(
    "%s does only that, then returns to the page",
    async (action, called, other) => {
      const res = await press({ token, action });
      expect(res.status).toBe(303);
      expect(res.headers.location).toBe(`/recipe-review?token=${token}`);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(storage[called]).toHaveBeenCalledExactlyOnceWith(7);
      expect(storage[other]).not.toHaveBeenCalled();
    },
  );

  it("the recipe comes from the link, not from the form", async () => {
    await press({ token, action: "take_down", recipeId: "8", id: "8" });
    expect(storage.takeDownRecipe).toHaveBeenCalledExactlyOnceWith(7);
  });

  it("refuses an unknown or missing action", async () => {
    for (const body of [{ token }, { token, action: "delete" }]) {
      expect((await press(body)).status).toBe(400);
    }
    expectNothingChanged();
  });

  it.each([
    ["no token", ""],
    ["nonsense", "nonsense"],
    ["an email-verify token", signVerificationToken("7", "a@b.com")],
  ])("refuses %s on both", async (_name, bad) => {
    for (const res of [
      await open(bad),
      await press({ token: bad, action: "take_down" }),
    ]) {
      expect(res.status).toBe(400);
      expect(res.text).toContain("This link no longer works");
    }
    expect(storage.getRecipeForReview).not.toHaveBeenCalled();
    expectNothingChanged();
  });

  it("refuses a repeated token instead of crashing", async () => {
    const res = await request(app).get(
      `/recipe-review?token=${token}&token=${token}`,
    );
    expect(res.status).toBe(400);
  });

  it("says when the recipe is gone", async () => {
    vi.mocked(storage.getRecipeForReview).mockResolvedValue(null);
    const res = await open(token);
    expect(res.status).toBe(404);
    expect(res.text).toContain("has been deleted");
  });

  it("answers a failure with a page, without the cause", async () => {
    vi.mocked(storage.getRecipeForReview).mockRejectedValue(new Error("db-x"));
    vi.mocked(storage.takeDownRecipe).mockRejectedValue(new Error("db-x"));
    for (const res of [
      await open(token),
      await press({ token, action: "take_down" }),
    ]) {
      expect(res.status).toBe(500);
      expect(res.text).toContain("Something went wrong");
      expect(res.text).not.toContain("db-x");
    }
  });
});
