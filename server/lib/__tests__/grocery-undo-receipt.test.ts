import {
  signGroceryUndoReceipt,
  groceryUndoReceiptMatches,
} from "../grocery-undo-receipt";

const user = "user-a";

describe("grocery undo receipt", () => {
  it("matches the user, list and ids it was signed for, in any order", () => {
    const receipt = signGroceryUndoReceipt(user, 7, [3, 1, 2]);
    expect(groceryUndoReceiptMatches(receipt, user, 7, [1, 2, 3])).toBe(true);
  });

  it("refuses another user, another list or other ids", () => {
    const receipt = signGroceryUndoReceipt(user, 7, [1, 2]);
    expect(groceryUndoReceiptMatches(receipt, "user-b", 7, [1, 2])).toBe(false);
    expect(groceryUndoReceiptMatches(receipt, user, 8, [1, 2])).toBe(false);
    expect(groceryUndoReceiptMatches(receipt, user, 7, [1, 2, 99])).toBe(false);
    expect(groceryUndoReceiptMatches(receipt, user, 7, [1])).toBe(false);
  });

  it("refuses a malformed receipt without throwing", () => {
    expect(groceryUndoReceiptMatches("", user, 7, [1])).toBe(false);
    expect(groceryUndoReceiptMatches("zz", user, 7, [1])).toBe(false);
    expect(groceryUndoReceiptMatches("a".repeat(64), user, 7, [1])).toBe(false);
  });
});
