import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("JWT_SECRET environment variable is required");
}
const jwtSecret: string = JWT_SECRET;

// The link in a recipe report email. Whoever holds it can take that one recipe
// down or put it back, and nothing else: its own audience keeps it apart from
// sign-in and email tokens (same scheme as verification-token.ts).
const REVIEW_ISSUER = "ocrecipes-api";
const REVIEW_AUDIENCE = "ocrecipes-recipe-review";
const REVIEW_PURPOSE = "recipe-review";
const REVIEW_TTL = "90d";
// recipe ids are Postgres integers; a larger number would make the query throw.
const MAX_RECIPE_ID = 2_147_483_647;

export function signRecipeReviewToken(recipeId: number): string {
  return jwt.sign({ purpose: REVIEW_PURPOSE }, jwtSecret, {
    subject: String(recipeId),
    audience: REVIEW_AUDIENCE,
    issuer: REVIEW_ISSUER,
    expiresIn: REVIEW_TTL,
  });
}

/** The recipe id the link is for, or null for any bad or expired token. */
export function verifyRecipeReviewToken(token: string): number | null {
  try {
    const payload = jwt.verify(token, jwtSecret, {
      algorithms: ["HS256"],
      audience: REVIEW_AUDIENCE,
      issuer: REVIEW_ISSUER,
    });
    if (typeof payload === "string" || payload.purpose !== REVIEW_PURPOSE) {
      return null;
    }
    if (!/^[1-9]\d*$/.test(payload.sub ?? "")) return null;
    const recipeId = Number(payload.sub);
    return recipeId <= MAX_RECIPE_ID ? recipeId : null;
  } catch {
    return null;
  }
}
