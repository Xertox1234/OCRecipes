import { describe, it, expect } from "vitest";
import { cutText } from "../cut-text";

describe("cutText", () => {
  it("keeps text that fits, and cuts the rest to the limit", () => {
    expect(cutText("soup", 4)).toBe("soup");
    expect(cutText("soups", 4)).toBe("soup");
  });

  // Postgres jsonb refuses half an emoji, so the row holding it is lost.
  it("drops an emoji the cut would split, and keeps one that fits", () => {
    expect(cutText("abc😀d", 4)).toBe("abc");
    expect(cutText("abc😀d", 5)).toBe("abc😀");
  });
});
