import { describe, it, expect, vi } from "vitest";
import { searchSnippet, shownText } from "../chat-search-text";

describe("shownText", () => {
  const reply = (content: string) =>
    shownText({ role: "assistant", content, metadata: null });

  it("is a reply as its bubble shows it, without link addresses or pictures", () => {
    expect(
      reply(
        "- **Try** [this *guide*](https://example.com/chicken-soup)\n![Rice](https://example.com/r.png)\nEnjoy",
      ),
    ).toBe("Try this guide\nEnjoy");
  });

  it("is what the user typed, as typed", () => {
    const content = "- **Try** [this](x)";
    expect(shownText({ role: "user", content, metadata: null })).toBe(content);
  });
});

describe("searchSnippet", () => {
  it("is the whole of a short message, on one line", () => {
    expect(searchSnippet("Dinner\n\nChicken  soup\nRice", ["soup"])).toBe(
      "Dinner Chicken soup Rice",
    );
  });

  it("is the stretch around the first word found, on whole words", () => {
    const text = `${"before ".repeat(40)}chicken ${"after ".repeat(60)}`;
    const snippet = searchSnippet(text, ["chicken"]);
    expect(snippet).toMatch(/^…(before )+chicken (after )+after…$/);
    expect(snippet.length).toBeLessThanOrEqual(162);
  });

  it("is the first stretch with the most of the words", () => {
    const text = `Soup is good. ${"before ".repeat(40)}red lentil soup ${"after ".repeat(40)}lentil soup`;
    const snippet = searchSnippet(text, ["lentil", "soup"]);
    expect(snippet).toMatch(/^…(before )+red lentil soup (after )+after…$/);
    // One word often doesn't beat two once.
    expect(
      searchSnippet(`${"soup ".repeat(60)}lentil soup`, ["lentil", "soup"]),
    ).toContain("lentil");
  });

  it("is the start of a long message when there are no words, without searching it", () => {
    const search = vi.spyOn(String.prototype, "matchAll");
    try {
      const snippet = searchSnippet("before ".repeat(100), []);
      expect(snippet).toMatch(/^(before )+before…$/);
      expect(search).not.toHaveBeenCalled();
    } finally {
      search.mockRestore();
    }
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
