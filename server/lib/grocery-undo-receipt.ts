import crypto from "node:crypto";

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("JWT_SECRET environment variable is required");
}

// Domain-separated subkey, as in password-reset-code.ts: this HMAC never
// shares a key with JWT signing.
const HMAC_KEY = crypto
  .createHmac("sha256", JWT_SECRET)
  .update("grocery-undo-receipt:v1")
  .digest();

function digest(userId: string, listId: number, ids: number[]): Buffer {
  const sorted = [...ids].sort((a, b) => a - b).join(",");
  return crypto
    .createHmac("sha256", HMAC_KEY)
    .update(`${userId}:${listId}:${sorted}`)
    .digest();
}

/**
 * Proof that this user removed these item ids from this list. Remove and
 * clear hand it to the phone with the removed rows; restore takes rows back
 * only with it, so nobody can claim another user's freed ids. No expiry:
 * the Undo has no timer, and the receipt only ever puts the user's own rows
 * back on the user's own list.
 */
export function signGroceryUndoReceipt(
  userId: string,
  listId: number,
  ids: number[],
): string {
  return digest(userId, listId, ids).toString("hex");
}

/** Constant-time check of a receipt against the rows sent back. */
export function groceryUndoReceiptMatches(
  receipt: string,
  userId: string,
  listId: number,
  ids: number[],
): boolean {
  const expected = digest(userId, listId, ids);
  const given = Buffer.from(receipt, "hex");
  return (
    given.length === expected.length && crypto.timingSafeEqual(given, expected)
  );
}
