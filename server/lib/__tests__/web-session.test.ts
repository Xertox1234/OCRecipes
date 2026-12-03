import type { Request, Response } from "express";
import {
  SESSION_TTL_SECONDS,
  clearSessionCookie,
  isWebRequest,
  readSessionCookie,
  sendSession,
  sessionCookieName,
  setSessionCookie,
  webOrigin,
} from "../web-session";

const WEB = "https://ocrecipes.com";

function makeReq(headers: Record<string, string> = {}): Request {
  return { headers } as unknown as Request;
}

function makeRes() {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    cookie: vi.fn().mockReturnThis(),
    clearCookie: vi.fn().mockReturnThis(),
    setHeader: vi.fn().mockReturnThis(),
  };
  return res;
}
const asRes = (res: ReturnType<typeof makeRes>) => res as unknown as Response;

function production(origin?: string) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("WEB_ORIGIN", origin ?? "");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("webOrigin", () => {
  it("is WEB_ORIGIN in production", () => {
    production(WEB);
    expect(webOrigin()).toBe(WEB);
  });

  it("is undefined in production when WEB_ORIGIN is unset or empty", () => {
    production();
    expect(webOrigin()).toBeUndefined();
  });

  it("defaults to the Astro dev server outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("WEB_ORIGIN", "");
    expect(webOrigin()).toBe("http://localhost:4321");
  });

  it("prefers WEB_ORIGIN outside production when it is set", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("WEB_ORIGIN", "https://staging.example");
    expect(webOrigin()).toBe("https://staging.example");
  });
});

describe("isWebRequest", () => {
  it("is true only for the exact web origin", () => {
    production(WEB);
    expect(isWebRequest(makeReq({ origin: WEB }))).toBe(true);
  });

  it.each([
    ["no Origin header (the phone)", {}],
    ["another https origin", { origin: "https://evil.example" }],
    ["a sibling subdomain", { origin: "https://img.ocrecipes.com" }],
    ["the www host", { origin: "https://www.ocrecipes.com" }],
    ["http instead of https", { origin: "http://ocrecipes.com" }],
    ["a trailing slash", { origin: `${WEB}/` }],
    ["the literal null origin", { origin: "null" }],
    ["an Expo origin", { origin: "exp://192.168.1.2:8081" }],
  ])("is false for %s", (_name, headers) => {
    production(WEB);
    expect(isWebRequest(makeReq(headers))).toBe(false);
  });

  // The phone sends no Origin. With WEB_ORIGIN unset a bare `===` would be
  // `undefined === undefined` and every phone request would count as web.
  it("is false for a request with no Origin when WEB_ORIGIN is unset in production", () => {
    production();
    expect(isWebRequest(makeReq())).toBe(false);
  });

  it("is false for any Origin when WEB_ORIGIN is unset in production", () => {
    production();
    expect(isWebRequest(makeReq({ origin: WEB }))).toBe(false);
    expect(isWebRequest(makeReq({ origin: "http://localhost:4321" }))).toBe(
      false,
    );
  });
});

describe("session cookie", () => {
  it("is named with the __Host- prefix in production only", () => {
    production(WEB);
    expect(sessionCookieName()).toBe("__Host-ocr_session");
    vi.stubEnv("NODE_ENV", "development");
    expect(sessionCookieName()).toBe("ocr_session");
  });

  it("is set HttpOnly, Secure, SameSite=Lax, Path=/, no Domain, for the token's lifetime", () => {
    production(WEB);
    const res = makeRes();
    setSessionCookie(asRes(res), "a.b.c");
    expect(res.cookie).toHaveBeenCalledTimes(1);
    const [name, value, options] = res.cookie.mock.calls[0];
    expect(name).toBe("__Host-ocr_session");
    expect(value).toBe("a.b.c");
    expect(options).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS * 1000,
    });
    expect(SESSION_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });

  it("drops Secure outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    const res = makeRes();
    setSessionCookie(asRes(res), "a.b.c");
    const [name, , options] = res.cookie.mock.calls[0];
    expect(name).toBe("ocr_session");
    expect(options.secure).toBe(false);
    expect(options.httpOnly).toBe(true);
  });

  it("is cleared with the same name and attributes", () => {
    production(WEB);
    const res = makeRes();
    clearSessionCookie(asRes(res));
    expect(res.clearCookie).toHaveBeenCalledWith("__Host-ocr_session", {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
    });
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });

  it("is read from the Cookie header by exact name", () => {
    production(WEB);
    const read = (cookie: string) => readSessionCookie(makeReq({ cookie }));
    expect(read("__Host-ocr_session=a.b.c")).toBe("a.b.c");
    expect(read("theme=dark; __Host-ocr_session=a.b.c; x=1")).toBe("a.b.c");
    expect(read("theme=dark;__Host-ocr_session=a.b.c")).toBe("a.b.c");
    // The dev name, a longer name and a name suffix are other cookies.
    expect(read("ocr_session=a.b.c")).toBeUndefined();
    expect(read("x__Host-ocr_session=a.b.c")).toBeUndefined();
    expect(read("__Host-ocr_session_old=a.b.c")).toBeUndefined();
    expect(read("__Host-ocr_session=")).toBeUndefined();
    expect(read("")).toBeUndefined();
    expect(readSessionCookie(makeReq())).toBeUndefined();
  });

  // Only space and tab may precede a cookie name. String.trim() also strips
  // U+00A0 (a raw 0xA0 byte, as Node decodes headers as latin1), and a browser
  // does not apply the __Host- rules to a name that starts with that byte, so
  // a sibling subdomain could plant one.
  it("does not read a look-alike name that starts with other whitespace", () => {
    production(WEB);
    const read = (cookie: string) => readSessionCookie(makeReq({ cookie }));
    expect(read("\u00a0__Host-ocr_session=evil")).toBeUndefined();
    expect(read("a=1; \u00a0__Host-ocr_session=evil")).toBeUndefined();
    expect(read("a=1;\u2000__Host-ocr_session=evil")).toBeUndefined();
    expect(
      read("a=1; \u00a0__Host-ocr_session=evil; __Host-ocr_session=real"),
    ).toBe("real");
    expect(read("a=1; \t__Host-ocr_session=a.b.c")).toBe("a.b.c");
  });

  it("takes the first cookie when the name appears twice", () => {
    production(WEB);
    expect(
      readSessionCookie(
        makeReq({ cookie: "__Host-ocr_session=one; __Host-ocr_session=two" }),
      ),
    ).toBe("one");
  });
});

describe("sendSession", () => {
  const session = {
    status: "signed_in" as const,
    user: { id: "u1" },
    token: "a.b.c",
  };

  it("answers a web request with the cookie and no token in the body", () => {
    production(WEB);
    const res = makeRes();
    sendSession(makeReq({ origin: WEB }), asRes(res), {
      ...session,
      trustKey: "trust-me",
    });
    expect(res.cookie).toHaveBeenCalledTimes(1);
    expect(res.cookie.mock.calls[0][1]).toBe("a.b.c");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      status: "signed_in",
      user: { id: "u1" },
    });
  });

  it("answers any other request exactly as before, with no cookie", () => {
    production(WEB);
    const others: Record<string, string>[] = [
      {},
      { origin: "https://evil.example" },
    ];
    for (const headers of others) {
      const res = makeRes();
      const body = { ...session, trustKey: "trust-me" };
      sendSession(makeReq(headers), asRes(res), body);
      expect(res.cookie).not.toHaveBeenCalled();
      expect(res.setHeader).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(body);
    }
  });

  it("gives the phone its token when WEB_ORIGIN is unset in production", () => {
    production();
    const res = makeRes();
    sendSession(makeReq(), asRes(res), session);
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(session);
  });

  it("uses the given status", () => {
    production(WEB);
    const res = makeRes();
    sendSession(makeReq(), asRes(res), session, 201);
    expect(res.status).toHaveBeenCalledWith(201);
  });
});
