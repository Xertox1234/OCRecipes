import jwt from "jsonwebtoken";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import request from "supertest";
import { rateLimit } from "express-rate-limit";
import {
  requireAuth,
  generateToken,
  invalidateTokenVersionCache,
} from "../middleware/auth";
import { sendSession } from "../lib/web-session";
import { storage } from "../storage";

// Exercise the REAL requireAuth — mock only its storage dependency.
// A previous version mocked "../middleware/auth" itself with a hand-written
// reimplementation, so these tests passed against a copy that had drifted from
// production (it lacked the tokenVersion cache and issuer/audience checks).
// Never mock the module under test here. (vi.mock is hoisted above imports,
// so the storage import above still resolves to this mock.)
vi.mock("../storage", () => ({
  storage: { getUser: vi.fn(), touchLastActive: vi.fn() },
}));

const mockGetUser = vi.mocked(storage.getUser);
const mockTouchLastActive = vi.mocked(storage.touchLastActive);

// The activity write runs in the background after next(); let it start
// before asserting whether it happened.
const flushBackground = () => new Promise((r) => setImmediate(r));

// JWT_SECRET is set by test/setup.ts before this module loads.
const JWT_SECRET = process.env.JWT_SECRET as string;
// Must match the private constants in server/middleware/auth.ts.
const JWT_ISSUER = "ocrecipes-api";
const JWT_AUDIENCE = "ocrecipes-client";

// Unique id per test so the middleware's process-local tokenVersion cache
// (module state, not reset between tests) cannot bleed across cases.
let userCounter = 0;
const nextUserId = () => `user-${++userCounter}`;

type DbUser = NonNullable<Awaited<ReturnType<typeof storage.getUser>>>;
const userRow = (id: string, tokenVersion: number): DbUser =>
  ({ id, tokenVersion }) as unknown as DbUser;

function signToken(
  payload: Record<string, unknown>,
  opts: jwt.SignOptions = {},
): string {
  return jwt.sign(payload, JWT_SECRET, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    ...opts,
  });
}

function makeReq(authorization?: string): Request {
  return {
    headers: authorization ? { authorization } : {},
  } as unknown as Request;
}

function makeRes() {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  return res;
}

const callAuth = (req: Request, res: ReturnType<typeof makeRes>) => {
  const next = vi.fn();
  return {
    next,
    promise: requireAuth(req, res as unknown as Response, next as NextFunction),
  };
};

describe("Auth Middleware", () => {
  beforeEach(() => {
    mockGetUser.mockReset();
    mockGetUser.mockResolvedValue(userRow("default-user", 0));
    mockTouchLastActive.mockReset();
    mockTouchLastActive.mockResolvedValue(undefined);
  });

  describe("requireAuth — header validation", () => {
    it("returns 401 NO_TOKEN when no authorization header is provided", async () => {
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "No token provided",
        code: "NO_TOKEN",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 NO_TOKEN when the header does not start with Bearer", async () => {
      const res = makeRes();
      const { next, promise } = callAuth(makeReq("Basic sometoken"), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "No token provided",
        code: "NO_TOKEN",
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("requireAuth — token signature, issuer & audience", () => {
    it("returns 401 TOKEN_INVALID for a malformed token", async () => {
      const res = makeRes();
      const { next, promise } = callAuth(makeReq("Bearer not-a-jwt"), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Invalid token",
        code: "TOKEN_INVALID",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("rejects a token signed with the wrong issuer", async () => {
      const token = jwt.sign(
        { sub: nextUserId(), tokenVersion: 0 },
        JWT_SECRET,
        { issuer: "evil-issuer", audience: JWT_AUDIENCE },
      );
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(`Bearer ${token}`), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Invalid token",
        code: "TOKEN_INVALID",
      });
      expect(next).not.toHaveBeenCalled();
      // Real module enforces issuer; storage is never consulted.
      expect(mockGetUser).not.toHaveBeenCalled();
    });

    it("rejects a token signed with the wrong audience", async () => {
      const token = jwt.sign(
        { sub: nextUserId(), tokenVersion: 0 },
        JWT_SECRET,
        { issuer: JWT_ISSUER, audience: "evil-audience" },
      );
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(`Bearer ${token}`), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Invalid token",
        code: "TOKEN_INVALID",
      });
      expect(next).not.toHaveBeenCalled();
      expect(mockGetUser).not.toHaveBeenCalled();
    });

    it("returns 401 TOKEN_EXPIRED for an expired token", async () => {
      const token = signToken(
        { sub: nextUserId(), tokenVersion: 0 },
        { expiresIn: "-1s" },
      );
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(`Bearer ${token}`), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Token expired",
        code: "TOKEN_EXPIRED",
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("requireAuth — payload validation", () => {
    it("returns 401 TOKEN_INVALID when sub is missing", async () => {
      const token = signToken({ foo: "bar" });
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(`Bearer ${token}`), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Invalid token payload",
        code: "TOKEN_INVALID",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 TOKEN_INVALID when tokenVersion is missing", async () => {
      const token = signToken({ sub: nextUserId() });
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(`Bearer ${token}`), res);
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Invalid token payload",
        code: "TOKEN_INVALID",
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("requireAuth — DB lookup path (cache miss)", () => {
    it("calls next and sets userId for a valid token whose version matches", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      const req = makeReq(`Bearer ${generateToken(userId, 0, true)}`);
      const res = makeRes();
      const { next, promise } = callAuth(req, res);
      await promise;

      expect(req.userId).toBe(userId);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
      expect(mockGetUser).toHaveBeenCalledTimes(1);
    });

    it("returns 401 TOKEN_INVALID when the user no longer exists", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(undefined);
      const res = makeRes();
      const { next, promise } = callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        res,
      );
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "User not found",
        code: "TOKEN_INVALID",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 TOKEN_REVOKED when the DB tokenVersion is newer", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 1));
      const res = makeRes();
      const { next, promise } = callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        res,
      );
      await promise;

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Token has been revoked",
        code: "TOKEN_REVOKED",
      });
      expect(next).not.toHaveBeenCalled();
    });

    // The client signs out on a 401 TOKEN_INVALID. A database that is slow or
    // down says nothing about the token, so it must not end the session: E2E
    // run 42810549290 signed a just-logged-in user out when this read hit a
    // Postgres connection timeout.
    it("returns 500, not a session-ending 401, when the user lookup fails", async () => {
      const userId = nextUserId();
      mockGetUser.mockRejectedValue(
        new Error("Connection terminated due to connection timeout"),
      );
      const res = makeRes();
      const { next, promise } = callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        res,
      );
      await promise;

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: "Internal server error",
        code: "INTERNAL_ERROR",
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("requireAuth — tokenVersion cache", () => {
    it("serves the second request from cache without a second DB lookup", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      const token = generateToken(userId, 0, true);

      const first = callAuth(makeReq(`Bearer ${token}`), makeRes());
      await first.promise;
      expect(mockGetUser).toHaveBeenCalledTimes(1);
      expect(first.next).toHaveBeenCalled();

      const second = callAuth(makeReq(`Bearer ${token}`), makeRes());
      await second.promise;
      expect(mockGetUser).toHaveBeenCalledTimes(1); // still 1 — served from cache
      expect(second.next).toHaveBeenCalled();
    });

    it("rejects from cache with TOKEN_REVOKED when a newer token version arrives", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));

      // Prime the cache with version 0.
      const prime = callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        makeRes(),
      );
      await prime.promise;
      expect(mockGetUser).toHaveBeenCalledTimes(1);

      // A token claiming version 1 is rejected against the cached 0 — no new DB hit.
      const res = makeRes();
      const { next, promise } = callAuth(
        makeReq(`Bearer ${generateToken(userId, 1, true)}`),
        res,
      );
      await promise;

      expect(mockGetUser).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Token has been revoked",
        code: "TOKEN_REVOKED",
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("invalidateTokenVersionCache forces a fresh DB lookup", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      const token = generateToken(userId, 0, true);

      await callAuth(makeReq(`Bearer ${token}`), makeRes()).promise;
      expect(mockGetUser).toHaveBeenCalledTimes(1);

      invalidateTokenVersionCache(userId);

      await callAuth(makeReq(`Bearer ${token}`), makeRes()).promise;
      expect(mockGetUser).toHaveBeenCalledTimes(2); // cache cleared → re-read
    });

    it("does not re-cache a version read before an invalidate that landed mid-read", async () => {
      const userId = nextUserId();
      const token = generateToken(userId, 0, true);

      // The first request's DB read is still in flight when a password reset
      // bumps the version and invalidates the cache.
      let finishRead!: (row: DbUser) => void;
      mockGetUser.mockReturnValueOnce(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );
      const inFlight = callAuth(makeReq(`Bearer ${token}`), makeRes());
      invalidateTokenVersionCache(userId);
      finishRead(userRow(userId, 0)); // the row as it was before the reset
      await inFlight.promise;

      // The old token must be checked against the database again, not
      // against the pre-reset version the in-flight read would have cached.
      mockGetUser.mockResolvedValue(userRow(userId, 1));
      const res = makeRes();
      const { next, promise } = callAuth(makeReq(`Bearer ${token}`), res);
      await promise;

      expect(mockGetUser).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: "Token has been revoked",
        code: "TOKEN_REVOKED",
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe("requireAuth — records app activity for retention", () => {
    it("records activity for a request with a valid token", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      await callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        makeRes(),
      ).promise;
      await flushBackground();

      expect(mockTouchLastActive).toHaveBeenCalledWith(userId);
    });

    it("does not record activity for a revoked token", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 1));
      await callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        makeRes(),
      ).promise;
      await flushBackground();

      expect(mockTouchLastActive).not.toHaveBeenCalled();
    });

    it("does not record activity for an invalid token", async () => {
      await callAuth(makeReq("Bearer not-a-jwt"), makeRes()).promise;
      await flushBackground();

      expect(mockTouchLastActive).not.toHaveBeenCalled();
    });

    it("writes at most once per hour per user from this process", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      const token = generateToken(userId, 0, true);

      await callAuth(makeReq(`Bearer ${token}`), makeRes()).promise;
      await callAuth(makeReq(`Bearer ${token}`), makeRes()).promise;
      await flushBackground();

      expect(mockTouchLastActive).toHaveBeenCalledTimes(1);
    });

    it("lets the request through when the activity write fails", async () => {
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      mockTouchLastActive.mockRejectedValue(new Error("db down"));
      const res = makeRes();
      const { next, promise } = callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        res,
      );
      await promise;
      await flushBackground();

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });

    it("lets the request through when the activity write throws synchronously", async () => {
      // e.g. a route test whose storage mock lacks touchLastActive: a sync
      // throw must never reach requireAuth's catch and turn into a 401.
      const userId = nextUserId();
      mockGetUser.mockResolvedValue(userRow(userId, 0));
      mockTouchLastActive.mockImplementation(() => {
        throw new TypeError("touchLastActive is not a function");
      });
      const res = makeRes();
      const { next, promise } = callAuth(
        makeReq(`Bearer ${generateToken(userId, 0, true)}`),
        res,
      );
      await promise;
      await flushBackground();

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe("generateToken", () => {
    it("signs a verifiable token with sub, tokenVersion, issuer and audience", () => {
      const userId = nextUserId();
      const token = generateToken(userId, 0, true);

      const decoded = jwt.verify(token, JWT_SECRET, {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      }) as jwt.JwtPayload;

      expect(decoded.sub).toBe(userId);
      expect(decoded.tokenVersion).toBe(0);
    });

    it("sets a 7 day expiration", () => {
      const token = generateToken(nextUserId(), 0, true);
      const decoded = jwt.decode(token) as jwt.JwtPayload;

      const now = Math.floor(Date.now() / 1000);
      const sevenDaysInSeconds = 7 * 24 * 60 * 60;
      expect(decoded.exp! - now).toBeGreaterThan(sevenDaysInSeconds - 60);
      expect(decoded.exp! - now).toBeLessThanOrEqual(sevenDaysInSeconds);
    });

    it("embeds the provided tokenVersion", () => {
      const token = generateToken(nextUserId(), 5, true);
      const decoded = jwt.decode(token) as jwt.JwtPayload;
      expect(decoded.tokenVersion).toBe(5);
    });
  });
});

// The website's sign-in: the same JWT in an HttpOnly cookie, honoured only
// when the request's Origin is exactly the web origin.
// Spec: docs/superpowers/specs/2026-12-03-web-sign-in-design.md §4.
describe("requireAuth — web session cookie", () => {
  const WEB = "https://ocrecipes.com";
  const COOKIE = "__Host-ocr_session";

  beforeEach(() => {
    mockGetUser.mockReset();
    mockTouchLastActive.mockReset();
    mockTouchLastActive.mockResolvedValue(undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEB_ORIGIN", WEB);
    vi.stubEnv("EXPO_PUBLIC_DOMAIN", "https://api.ocrecipes.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function webReq(opts: {
    token?: string;
    origin?: string;
    authorization?: string;
    method?: string;
  }): Request {
    const headers: Record<string, string> = {};
    if (opts.token !== undefined)
      headers.cookie = `theme=dark; ${COOKIE}=${opts.token}`;
    if (opts.origin !== undefined) headers.origin = opts.origin;
    if (opts.authorization !== undefined)
      headers.authorization = opts.authorization;
    return { headers, method: opts.method ?? "GET" } as unknown as Request;
  }

  function webRes() {
    return {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
      clearCookie: vi.fn().mockReturnThis(),
      setHeader: vi.fn().mockReturnThis(),
    };
  }

  const run = async (req: Request) => {
    const res = webRes();
    const next = vi.fn();
    await requireAuth(req, res as unknown as Response, next as NextFunction);
    return { res, next };
  };

  /** A user the DB knows at `tokenVersion`, and a valid token for them. */
  function knownUser(tokenVersion = 0) {
    const id = nextUserId();
    mockGetUser.mockResolvedValue(userRow(id, tokenVersion));
    return { id, token: signToken({ sub: id, tokenVersion }) };
  }

  it("accepts a valid cookie from the web origin", async () => {
    const { id, token } = knownUser();
    const req = webReq({ token, origin: WEB });
    const { res, next } = await run(req);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.userId).toBe(id);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  const WRONG_ORIGINS: [string, string | undefined][] = [
    ["no Origin (a link or navigation)", undefined],
    ["another site", "https://evil.example"],
    ["a sibling subdomain", "https://img.ocrecipes.com"],
    ["the API's own public domain", "https://api.ocrecipes.com"],
    ["an Expo origin", "exp://192.168.1.2:8081"],
    ["localhost", "http://localhost:4321"],
    ["the literal null origin", "null"],
  ];

  describe.each(["GET", "POST"])("on %s", (method) => {
    it.each(WRONG_ORIGINS)(
      "refuses a valid cookie from %s with 403",
      async (_name, origin) => {
        const { token } = knownUser();
        const { res, next } = await run(webReq({ token, origin, method }));

        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
          error: "Origin not allowed",
          code: "ORIGIN_NOT_ALLOWED",
        });
        // Another site must not be able to sign the visitor out either.
        expect(res.clearCookie).not.toHaveBeenCalled();
        expect(mockGetUser).not.toHaveBeenCalled();
      },
    );
  });

  it("never honours a cookie when WEB_ORIGIN is unset in production", async () => {
    vi.stubEnv("WEB_ORIGIN", "");
    for (const origin of [undefined, WEB, "http://localhost:4321"]) {
      const { token } = knownUser();
      const { res, next } = await run(webReq({ token, origin }));
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    }
  });

  it("lets the Authorization header decide when both are present", async () => {
    const cookieUser = knownUser();
    const headerId = nextUserId();
    mockGetUser.mockResolvedValue(userRow(headerId, 0));
    const req = webReq({
      token: cookieUser.token,
      origin: WEB,
      authorization: `Bearer ${signToken({ sub: headerId, tokenVersion: 0 })}`,
    });
    const { next } = await run(req);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.userId).toBe(headerId);
  });

  it("applies no origin rule to a header token", async () => {
    const { id, token } = knownUser();
    const req = webReq({
      authorization: `Bearer ${token}`,
      origin: "https://evil.example",
    });
    const { next } = await run(req);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.userId).toBe(id);
  });

  it("does not fall back to a good cookie after a bad header token", async () => {
    const { token } = knownUser();
    const { res, next } = await run(
      webReq({ token, origin: WEB, authorization: "Bearer not-a-jwt" }),
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "Invalid token",
      code: "TOKEN_INVALID",
    });
    // The header's token failed, not the cookie's: the cookie stays.
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it("does not fall back to a good cookie after a non-Bearer header", async () => {
    const { token } = knownUser();
    const { res, next } = await run(
      webReq({ token, origin: WEB, authorization: "Basic abc" }),
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "No token provided",
      code: "NO_TOKEN",
    });
  });

  it("answers 401 NO_TOKEN when only other cookies are present", async () => {
    const req = {
      headers: { cookie: "theme=dark", origin: WEB },
      method: "GET",
    } as unknown as Request;
    const { res, next } = await run(req);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "No token provided",
      code: "NO_TOKEN",
    });
  });

  it("clears the cookie when its token has expired", async () => {
    const id = nextUserId();
    const token = signToken({ sub: id, tokenVersion: 0 }, { expiresIn: -10 });
    const { res, next } = await run(webReq({ token, origin: WEB }));

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "Token expired",
      code: "TOKEN_EXPIRED",
    });
    expect(res.clearCookie).toHaveBeenCalledTimes(1);
    expect(res.clearCookie.mock.calls[0][0]).toBe(COOKIE);
  });

  it("clears the cookie when its token was revoked", async () => {
    const id = nextUserId();
    mockGetUser.mockResolvedValue(userRow(id, 3));
    const token = signToken({ sub: id, tokenVersion: 2 });
    const { res, next } = await run(webReq({ token, origin: WEB }));

    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({
      error: "Token has been revoked",
      code: "TOKEN_REVOKED",
    });
    expect(res.clearCookie).toHaveBeenCalledTimes(1);
  });

  it("clears the cookie when its token is not a valid token", async () => {
    const { res, next } = await run(
      webReq({ token: "not-a-jwt", origin: WEB }),
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({
      error: "Invalid token",
      code: "TOKEN_INVALID",
    });
    expect(res.clearCookie).toHaveBeenCalledTimes(1);
  });

  it("keeps the cookie when the user lookup fails (a 500 is not a sign-out)", async () => {
    const id = nextUserId();
    mockGetUser.mockRejectedValue(new Error("db down"));
    const token = signToken({ sub: id, tokenVersion: 0 });
    const { res, next } = await run(webReq({ token, origin: WEB }));

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.clearCookie).not.toHaveBeenCalled();
  });
});

// The whole path over real HTTP: the cookie Express writes is the cookie
// requireAuth reads. Nothing here is mocked except storage.
describe("web session cookie — round trip", () => {
  const WEB = "https://ocrecipes.com";

  beforeEach(() => {
    mockGetUser.mockReset();
    mockTouchLastActive.mockReset();
    mockTouchLastActive.mockResolvedValue(undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEB_ORIGIN", WEB);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function makeApp(userId: string) {
    const app = express();
    app.post("/sign-in", (req, res) => {
      sendSession(req, res, { token: generateToken(userId, 0, true) });
    });
    // The limiter is inline so CodeQL's js/missing-rate-limiting query can
    // trace it (as in auth-route-wiring.test.ts); its cap is far above what
    // these tests send.
    app.get(
      "/me",
      rateLimit({ windowMs: 60_000, max: 600 }),
      requireAuth,
      (req, res) => {
        res.json({ id: req.userId });
      },
    );
    return app;
  }

  it("signs in from the web origin, then the cookie alone authenticates", async () => {
    const id = nextUserId();
    mockGetUser.mockResolvedValue(userRow(id, 0));
    const app = makeApp(id);

    const signIn = await request(app).post("/sign-in").set("Origin", WEB);
    expect(signIn.body).toEqual({});
    const setCookie = ([] as string[]).concat(
      signIn.headers["set-cookie"] ?? [],
    );
    expect(setCookie).toHaveLength(1);
    // What a browser sends back: the name=value pair only.
    const cookie = setCookie[0].split(";")[0];
    expect(cookie.startsWith("__Host-ocr_session=")).toBe(true);

    const ok = await request(app)
      .get("/me")
      .set("Origin", WEB)
      .set("Cookie", cookie);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ id });

    // The same cookie on a request another site caused, or a navigation.
    const crossSite = await request(app)
      .get("/me")
      .set("Origin", "https://evil.example")
      .set("Cookie", cookie);
    expect(crossSite.status).toBe(403);
    const navigation = await request(app).get("/me").set("Cookie", cookie);
    expect(navigation.status).toBe(403);
  });

  it("the phone's sign-in is untouched: token in the body, header authenticates", async () => {
    const id = nextUserId();
    mockGetUser.mockResolvedValue(userRow(id, 0));
    const app = makeApp(id);

    const signIn = await request(app).post("/sign-in");
    expect(signIn.headers["set-cookie"]).toBeUndefined();
    expect(typeof signIn.body.token).toBe("string");

    const ok = await request(app)
      .get("/me")
      .set("Authorization", `Bearer ${signIn.body.token}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ id });
  });
});
