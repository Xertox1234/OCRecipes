import express from "express";
import request from "supertest";
import { corsMiddleware } from "../cors";

const WEB = "https://ocrecipes.com";

function makeApp() {
  const app = express();
  app.use(corsMiddleware());
  app.get("/thing", (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

function preflight(origin: string) {
  return request(makeApp())
    .options("/thing")
    .set("Origin", origin)
    .set("Access-Control-Request-Method", "GET")
    .set("Access-Control-Request-Headers", "x-timezone");
}

describe("corsMiddleware", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEB_ORIGIN", WEB);
    vi.stubEnv("EXPO_PUBLIC_DOMAIN", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers the website's preflight with its origin and credentials", async () => {
    const res = await preflight(WEB);
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("lets the website send its time zone, so a day is read in the person's zone", async () => {
    const res = await preflight(WEB);
    const allowed = (res.headers["access-control-allow-headers"] ?? "")
      .split(",")
      .map((name: string) => name.trim().toLowerCase());
    expect(allowed).toEqual(
      expect.arrayContaining(["content-type", "authorization", "x-timezone"]),
    );
  });

  it("grants nothing to another site", async () => {
    const res = await preflight("https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(res.headers["access-control-allow-headers"]).toBeUndefined();
  });

  it("names no origin for a request without one (the phone app, curl)", async () => {
    const res = await request(makeApp()).get("/thing");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.headers.vary).toContain("Origin");
  });

  it("allows localhost only outside production", async () => {
    const local = "http://localhost:4321";
    const inProduction = await preflight(local);
    expect(inProduction.headers["access-control-allow-origin"]).toBeUndefined();

    vi.stubEnv("NODE_ENV", "development");
    const inDev = await preflight(local);
    expect(inDev.headers["access-control-allow-origin"]).toBe(local);
  });

  it("does not treat a look-alike of the website as the website", async () => {
    for (const origin of [`${WEB}.evil.example`, "http://ocrecipes.com"]) {
      const res = await preflight(origin);
      expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    }
  });
});
