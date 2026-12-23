import { describe, it, expect, vi } from "vitest";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import {
  signRecipeReviewToken,
  verifyRecipeReviewToken,
} from "../recipe-review-token";
import {
  signVerificationToken,
  verifyVerificationToken,
} from "../verification-token";
import { generateToken, requireAuth } from "../../middleware/auth";

// A user every token's id matches, so only the token itself can be refused.
vi.mock("../../storage", () => ({
  storage: {
    getUser: vi.fn(async (id: string) => ({ id, tokenVersion: 0 })),
  },
}));

// JWT_SECRET comes from test/setup.ts, before this file is loaded.
const forge = (
  overrides: { sub?: string; purpose?: string } = {},
  options: jwt.SignOptions = {},
) =>
  jwt.sign(
    { purpose: overrides.purpose ?? "recipe-review" },
    process.env.JWT_SECRET as string,
    {
      subject: overrides.sub ?? "7",
      audience: "ocrecipes-recipe-review",
      issuer: "ocrecipes-api",
      expiresIn: "90d",
      ...options,
    },
  );

describe("recipe review token", () => {
  it("round-trips the recipe id", () => {
    expect(verifyRecipeReviewToken(signRecipeReviewToken(7))).toBe(7);
  });

  it("lasts 90 days", () => {
    const { iat, exp } = jwt.decode(signRecipeReviewToken(7)) as {
      iat: number;
      exp: number;
    };
    expect(exp - iat).toBe(90 * 24 * 60 * 60);
  });

  // The control: the forged tokens below differ from this one in one thing.
  it("accepts a well-formed token", () => {
    expect(verifyRecipeReviewToken(forge())).toBe(7);
  });

  it.each([
    ["expired", forge({}, { expiresIn: -10 })],
    ["for another audience", forge({}, { audience: "ocrecipes-other" })],
    ["from another issuer", forge({}, { issuer: "someone-else" })],
    ["for another purpose", forge({ purpose: "email-verify" })],
    ["signed another way", forge({}, { algorithm: "HS512" })],
    ["for no number", forge({ sub: "abc" })],
    ["for 0", forge({ sub: "0" })],
    ["for a negative id", forge({ sub: "-7" })],
    ["for a fraction", forge({ sub: "7.5" })],
    ["for a number with extras", forge({ sub: "7 OR 1=1" })],
    ["for an id past the column's range", forge({ sub: "99999999999" })],
    ["not a token", "nonsense"],
    ["empty", ""],
  ])("refuses a token %s", (_name, token) => {
    expect(verifyRecipeReviewToken(token)).toBeNull();
  });

  it("refuses a tampered token", () => {
    const [head, , signature] = signRecipeReviewToken(7).split(".");
    const body = Buffer.from(
      JSON.stringify({
        ...(jwt.decode(signRecipeReviewToken(7)) as object),
        sub: "8",
      }),
    ).toString("base64url");
    expect(verifyRecipeReviewToken(`${head}.${body}.${signature}`)).toBeNull();
  });

  it("refuses our sign-in and email tokens", () => {
    expect(verifyRecipeReviewToken(generateToken("7", 0, true))).toBeNull();
    expect(
      verifyRecipeReviewToken(signVerificationToken("7", "a@b.com")),
    ).toBeNull();
  });

  it("can't be used to confirm an email or to sign in", async () => {
    const token = signRecipeReviewToken(7);
    expect(verifyVerificationToken(token)).toBeNull();

    const signIn = async (bearer: string) => {
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();
      await requireAuth(
        {
          headers: { authorization: `Bearer ${bearer}` },
          header: () => undefined,
        } as unknown as Request,
        res as unknown as Response,
        next,
      );
      return { res, next };
    };
    // The control: a real sign-in token for the same id gets through.
    expect((await signIn(generateToken("7", 0, true))).next).toHaveBeenCalled();

    const { res, next } = await signIn(token);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
