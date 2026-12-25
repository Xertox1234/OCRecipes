import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

import { storage } from "../../storage";
import { forgetAiSharing } from "../../lib/ai-sharing-gate";
import {
  AI_SHARING_VERSION,
  UNVERSIONED_AI_SHARING_VERSION,
} from "@shared/lib/ai-sharing";
import { register } from "../ai-sharing";

vi.mock("../../storage", () => ({
  storage: {
    getAiSharingStatus: vi.fn(),
    setAiSharing: vi.fn(),
  },
}));
vi.mock("../../middleware/auth");
vi.mock("express-rate-limit");
vi.mock("../../lib/ai-sharing-gate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/ai-sharing-gate")>()),
  forgetAiSharing: vi.fn(),
}));

function createApp() {
  const app = express();
  app.use(express.json());
  register(app);
  return app;
}

// Privacy audit H3 — the app reads and records the AI-sharing answer here.
describe("AI-sharing routes", () => {
  let app: express.Express;
  beforeEach(() => {
    app = createApp();
  });

  it("GET returns the user's status", async () => {
    vi.mocked(storage.getAiSharingStatus).mockResolvedValue({
      allowed: false,
      answered: true,
      version: null,
    });

    const res = await request(app).get("/api/user/ai-sharing");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      allowed: false,
      answered: true,
      version: null,
    });
  });

  it("PUT records a yes", async () => {
    vi.mocked(storage.setAiSharing).mockResolvedValue({
      allowed: true,
      answered: true,
      version: AI_SHARING_VERSION,
    });

    const res = await request(app)
      .put("/api/user/ai-sharing")
      .send({ allowed: true, version: AI_SHARING_VERSION });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      allowed: true,
      answered: true,
      version: AI_SHARING_VERSION,
    });
    expect(storage.setAiSharing).toHaveBeenCalledWith(
      expect.any(String),
      true,
      AI_SHARING_VERSION,
    );
  });

  // The app shows its own copy of the list, so a yes without a version came
  // from an app that showed the list from before apps said which.
  it("PUT without a version records the last list such an app can show", async () => {
    vi.mocked(storage.setAiSharing).mockResolvedValue({
      allowed: true,
      answered: true,
      version: UNVERSIONED_AI_SHARING_VERSION,
    });

    await request(app).put("/api/user/ai-sharing").send({ allowed: true });

    expect(storage.setAiSharing).toHaveBeenCalledWith(
      expect.any(String),
      true,
      UNVERSIONED_AI_SHARING_VERSION,
    );
  });

  it("PUT always takes a no, whatever version the app names", async () => {
    vi.mocked(storage.setAiSharing).mockResolvedValue({
      allowed: false,
      answered: true,
      version: null,
    });
    const res = await request(app)
      .put("/api/user/ai-sharing")
      .send({ allowed: false, version: "2999-01-01" });
    expect(res.status).toBe(200);
  });

  it("PUT refuses a yes to a newer or malformed version", async () => {
    for (const version of ["2999-01-01", "latest", "", 3]) {
      const res = await request(app)
        .put("/api/user/ai-sharing")
        .send({ allowed: true, version });
      expect(res.status, String(version)).toBe(400);
    }
    expect(storage.setAiSharing).not.toHaveBeenCalled();
  });

  it("PUT records a no and drops the remembered yes at once", async () => {
    vi.mocked(storage.setAiSharing).mockResolvedValue({
      allowed: false,
      answered: true,
      version: null,
    });

    const res = await request(app)
      .put("/api/user/ai-sharing")
      .send({ allowed: false });

    expect(res.status).toBe(200);
    expect(storage.setAiSharing).toHaveBeenCalledWith(
      expect.any(String),
      false,
      UNVERSIONED_AI_SHARING_VERSION,
    );
    expect(forgetAiSharing).toHaveBeenCalledWith(expect.any(String));
  });

  it("PUT rejects anything but a boolean answer", async () => {
    for (const body of [{}, { allowed: "yes" }, { allowed: 1 }]) {
      const res = await request(app).put("/api/user/ai-sharing").send(body);
      expect(res.status).toBe(400);
    }
    expect(storage.setAiSharing).not.toHaveBeenCalled();
  });

  it("answers 404 when the account is gone", async () => {
    vi.mocked(storage.getAiSharingStatus).mockResolvedValue(undefined);
    vi.mocked(storage.setAiSharing).mockResolvedValue(undefined);

    expect((await request(app).get("/api/user/ai-sharing")).status).toBe(404);
    expect(
      (await request(app).put("/api/user/ai-sharing").send({ allowed: true }))
        .status,
    ).toBe(404);
  });
});
