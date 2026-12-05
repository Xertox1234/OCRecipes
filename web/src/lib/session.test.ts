// Run with `npm test` (web/): Node's own test runner, no browser.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isSignedOut,
  problemOf,
  problemText,
  readLogin,
  readMe,
  readVerify,
  safeNext,
  signInUrl,
  type Reply,
} from "./session.ts";

const SITE = "https://ocrecipes.com";
const reply = (status: number, body: unknown = {}): Reply => ({ status, body });
const offline: Reply = { status: 0, body: null };

describe("safeNext", () => {
  it("keeps a path on this site, with its query and hash", () => {
    assert.equal(safeNext("/meal-plan?x=1", SITE), "/meal-plan?x=1");
    assert.equal(safeNext("/cookbooks#top", SITE), "/cookbooks#top");
    assert.equal(safeNext("/account", SITE), "/account");
  });

  for (const [name, raw] of [
    ["nothing", null],
    ["an empty string", ""],
    ["another site", "https://evil.example/"],
    ["a scheme-relative address", "//evil.example"],
    ["a backslash address", "/\\evil.example"],
    ["a backslash pair", "\\\\evil.example"],
    ["a tab hidden in the slashes", "/\t/evil.example"],
    ["a newline hidden in the slashes", "/\n/evil.example"],
    // These parse as THIS site, but the parsed path starts with `//`, which a
    // browser reads as another site.
    ["a dot before a double slash", "/.//evil.example"],
    ["an encoded dot before a double slash", "/%2e//evil.example"],
    ["a folder climbed back out of", "/x/..//evil.example"],
    ["a dot before a backslash", "/./\\evil.example"],
    ["a dot before a double slash and an @", "/.//@evil.example"],
    ["a double slash that does not parse", "/.//%2fevil.example"],
    ["a script address", "javascript:alert(1)"],
    ["a path with no leading slash", "meal-plan"],
    ["this site written in full", `${SITE}/meal-plan`],
    ["the sign-in page itself", "/sign-in"],
    ["the sign-in page with a next", "/sign-in?next=/account"],
  ] as const) {
    it(`falls back to the meal plan for ${name}`, () => {
      assert.equal(safeNext(raw, SITE), "/meal-plan/");
    });
  }

  // Whatever comes back is handed to the browser, so it is judged the way the
  // browser will read it: every spelling, not a list of known ones.
  it("never returns an address the browser would take off this site", () => {
    const prefixes = ["", ".", "..", "%2e", "%2E%2e", "a/..", ".;", "./."];
    const seps = [
      "/",
      "\\",
      "//",
      "/\\",
      "\\/",
      "/\t/",
      "/./",
      "/%2f",
      "%2f",
      "/%5c",
    ];
    const tails = [
      "evil.example",
      "evil.example/x",
      "evil.example?x#y",
      "@evil.example",
    ];
    let checked = 0;
    for (const prefix of prefixes) {
      for (const one of seps) {
        for (const two of seps) {
          for (const tail of tails) {
            const out = safeNext(`/${prefix}${one}${two}${tail}`, SITE);
            assert.equal(new URL(out, `${SITE}/sign-in`).origin, SITE, out);
            checked += 1;
          }
        }
      }
    }
    assert.equal(checked, 3200);
  });

  it("returns the parsed path, never the text it was given", () => {
    assert.equal(safeNext("/a/../meal-plan", SITE), "/meal-plan");
  });
});

describe("signInUrl", () => {
  it("carries the current path as next", () => {
    assert.equal(
      signInUrl("/meal-plan?x=1"),
      "/sign-in?next=%2Fmeal-plan%3Fx%3D1",
    );
  });

  it("carries nothing for the page a sign-in lands on anyway", () => {
    assert.equal(signInUrl("/meal-plan/"), "/sign-in");
    assert.equal(signInUrl("/meal-plan"), "/sign-in");
    assert.equal(signInUrl("/sign-in"), "/sign-in");
  });

  it("keeps the day when the meal plan was open on one", () => {
    assert.equal(
      signInUrl("/meal-plan/?day=2026-12-07"),
      "/sign-in?next=%2Fmeal-plan%2F%3Fday%3D2026-12-07",
    );
  });

  it("comes back to the account page", () => {
    assert.equal(signInUrl("/account/"), "/sign-in?next=%2Faccount%2F");
  });
});

describe("isSignedOut", () => {
  for (const code of [
    "NO_TOKEN",
    "TOKEN_EXPIRED",
    "TOKEN_REVOKED",
    "TOKEN_INVALID",
  ]) {
    it(`is true for a 401 with ${code}`, () => {
      assert.equal(isSignedOut(reply(401, { code })), true);
    });
  }

  // These are 401s too, and must leave the person on the page they are on.
  for (const code of [
    "UNAUTHORIZED",
    "MFA_CHALLENGE_EXPIRED",
    "INVALID_SECOND_FACTOR",
  ]) {
    it(`is false for a 401 with ${code}`, () => {
      assert.equal(isSignedOut(reply(401, { code })), false);
    });
  }

  it("is false for other statuses and for a 401 with no code", () => {
    assert.equal(isSignedOut(reply(403, { code: "TOKEN_EXPIRED" })), false);
    assert.equal(
      isSignedOut(reply(403, { code: "ORIGIN_NOT_ALLOWED" })),
      false,
    );
    assert.equal(isSignedOut(reply(401, {})), false);
    assert.equal(isSignedOut(reply(401, null)), false);
    assert.equal(isSignedOut(reply(200, {})), false);
    assert.equal(isSignedOut(offline), false);
  });
});

describe("problemOf", () => {
  for (const [status, code, problem] of [
    [401, "UNAUTHORIZED", "wrong_details"],
    [403, "EMAIL_NOT_VERIFIED", "email_not_verified"],
    [429, "RATE_LIMITED", "too_many"],
    [429, undefined, "too_many"],
    [401, "INVALID_SECOND_FACTOR", "wrong_code"],
    [401, "MFA_CHALLENGE_EXPIRED", "code_expired"],
    [400, "INVALID_RESET_CODE", "wrong_reset_code"],
    [400, "PASSWORD_TOO_SHORT", "weak_password"],
    [400, "PASSWORD_BREACHED", "breached_password"],
    [400, "VALIDATION_ERROR", "invalid"],
    [403, "ORIGIN_NOT_ALLOWED", "setup"],
    [500, "INTERNAL_ERROR", "server"],
    [503, undefined, "server"],
    [418, undefined, "server"],
  ] as const) {
    it(`reads ${status} ${code ?? "(no code)"} as ${problem}`, () => {
      assert.equal(problemOf(reply(status, code ? { code } : {})), problem);
    });
  }

  it("reads a request that never arrived as offline", () => {
    assert.equal(problemOf(offline), "offline");
  });

  it("has plain words for every problem", () => {
    for (const problem of [
      "wrong_details",
      "email_not_verified",
      "too_many",
      "wrong_code",
      "code_expired",
      "wrong_reset_code",
      "weak_password",
      "breached_password",
      "invalid",
      "setup",
      "offline",
      "server",
    ] as const) {
      assert.ok(problemText(problem).length > 10, problem);
    }
  });

  // One message for an unknown account and a wrong password, as the server
  // sends one reply for both.
  it("does not say which of the two sign-in details was wrong", () => {
    assert.doesNotMatch(problemText("wrong_details"), /no account|not found/i);
  });
});

describe("readLogin", () => {
  it("is signed in when the reply holds the user and no token", () => {
    assert.deepEqual(
      readLogin(reply(200, { user: { id: "u1", username: "a" } })),
      {
        kind: "signed_in",
      },
    );
  });

  it("asks for the emailed code on a two-step account", () => {
    assert.deepEqual(
      readLogin(
        reply(200, {
          status: "mfa_required",
          challenge: "c".repeat(40),
          emailHint: "a•••@example.com",
          codeSent: true,
        }),
      ),
      {
        kind: "code",
        challenge: "c".repeat(40),
        emailHint: "a•••@example.com",
        codeSent: true,
      },
    );
  });

  // The server puts the token in the body (and sets no cookie) when it does
  // not see this site's origin. That is a setup fault: never a sign-in.
  it("treats a reply that carries a token as a setup fault", () => {
    assert.deepEqual(
      readLogin(
        reply(200, { user: { id: "u1", username: "a" }, token: "x.y.z" }),
      ),
      { kind: "problem", problem: "setup" },
    );
  });

  it("treats an unrecognised 200 as a server fault", () => {
    assert.deepEqual(readLogin(reply(200, {})), {
      kind: "problem",
      problem: "server",
    });
    assert.deepEqual(readLogin(reply(200, { status: "mfa_required" })), {
      kind: "problem",
      problem: "server",
    });
  });

  it("reports each failure", () => {
    assert.deepEqual(readLogin(reply(401, { code: "UNAUTHORIZED" })), {
      kind: "problem",
      problem: "wrong_details",
    });
    assert.deepEqual(readLogin(reply(403, { code: "EMAIL_NOT_VERIFIED" })), {
      kind: "problem",
      problem: "email_not_verified",
    });
    assert.deepEqual(readLogin(reply(429, { code: "RATE_LIMITED" })), {
      kind: "problem",
      problem: "too_many",
    });
    assert.deepEqual(readLogin(offline), {
      kind: "problem",
      problem: "offline",
    });
  });
});

describe("readVerify", () => {
  it("is signed in on the signed_in status with no token", () => {
    assert.deepEqual(
      readVerify(
        reply(200, { status: "signed_in", user: { id: "u1", username: "a" } }),
      ),
      { kind: "signed_in" },
    );
  });

  it("treats a token or a trust key in the reply as a setup fault", () => {
    const user = { id: "u1", username: "a" };
    assert.deepEqual(
      readVerify(reply(200, { status: "signed_in", user, token: "x.y.z" })),
      { kind: "problem", problem: "setup" },
    );
    assert.deepEqual(
      readVerify(reply(200, { status: "signed_in", user, trustKey: "k" })),
      { kind: "problem", problem: "setup" },
    );
  });

  it("reports a wrong and an expired code", () => {
    assert.deepEqual(
      readVerify(reply(401, { code: "INVALID_SECOND_FACTOR" })),
      {
        kind: "problem",
        problem: "wrong_code",
      },
    );
    assert.deepEqual(
      readVerify(reply(401, { code: "MFA_CHALLENGE_EXPIRED" })),
      {
        kind: "problem",
        problem: "code_expired",
      },
    );
  });
});

describe("readMe", () => {
  it("gives the user on a 200", () => {
    assert.deepEqual(
      readMe(reply(200, { id: "u1", username: "ada", email: "a@example.com" })),
      { kind: "user", username: "ada", email: "a@example.com" },
    );
    assert.deepEqual(readMe(reply(200, { id: "u1", username: "ada" })), {
      kind: "user",
      username: "ada",
      email: undefined,
    });
  });

  it("is signed out on each of the four token codes", () => {
    assert.deepEqual(readMe(reply(401, { code: "NO_TOKEN" })), {
      kind: "signed_out",
    });
    assert.deepEqual(readMe(reply(401, { code: "TOKEN_EXPIRED" })), {
      kind: "signed_out",
    });
  });

  it("is a problem, not signed out, for anything else", () => {
    assert.deepEqual(readMe(offline), { kind: "problem", problem: "offline" });
    assert.deepEqual(readMe(reply(500)), {
      kind: "problem",
      problem: "server",
    });
    assert.deepEqual(readMe(reply(403, { code: "ORIGIN_NOT_ALLOWED" })), {
      kind: "problem",
      problem: "setup",
    });
    assert.deepEqual(readMe(reply(200, { nope: true })), {
      kind: "problem",
      problem: "server",
    });
  });
});
