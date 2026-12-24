import { describe, it, expect } from "vitest";
import { searchSnippet } from "../chat-search-text";

describe("searchSnippet", () => {
  it("is the whole of a short message, without its markup", () => {
    expect(
      searchSnippet("## Dinner\n- **Chicken** soup\n- `Rice`", ["soup"]),
    ).toBe("Dinner Chicken soup Rice");
  });

  it("is the stretch around the first word found, on whole words", () => {
    const text = `${"before ".repeat(40)}chicken ${"after ".repeat(60)}`;
    const snippet = searchSnippet(text, ["chicken"]);
    expect(snippet).toMatch(/^…(before )+chicken (after )+after…$/);
    expect(snippet.length).toBeLessThanOrEqual(162);
  });

  it("keeps a word found at the very end", () => {
    const snippet = searchSnippet(`${"before ".repeat(40)}chicken`, [
      "chicken",
    ]);
    expect(snippet).toMatch(/^…(before )+chicken$/);
  });

  it("keeps the word when the text has no spaces to cut at", () => {
    const snippet = searchSnippet(`${"x".repeat(300)}soup${"y".repeat(300)}`, [
      "soup",
    ]);
    expect(snippet).toContain("soup");
    expect(snippet.length).toBeLessThanOrEqual(162);
  });
});
