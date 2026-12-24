import { describe, it, expect } from "vitest";
import { searchWords, searchWordsPattern } from "../chat-search";

describe("searchWords", () => {
  it.each([
    ["  Chicken   SOUP ", ["chicken", "soup"]],
    ["chicken, rice.", ["chicken", "rice"]],
    ["mac & cheese", ["mac", "cheese"]],
    ["chick chicken chicken", ["chicken"]],
    ["50% off_", ["50%", "off_"]],
    ["crème", ["crème"]],
    ['"chicken soup"', ["chicken", "soup"]],
    ["(“soup”), 'rice'.", ["soup", "rice"]],
    ["mom's c.d", ["mom's", "c.d"]],
    ["鶏肉", ["鶏肉"]],
    ["a", []],
    ["a !", []],
    ["a a", []],
    ['1 "1"', []],
    ["%_", []],
    ["", []],
  ])("reads %j", (typed, words) => {
    expect(searchWords(typed)).toEqual(words);
  });
});

describe("searchWordsPattern", () => {
  const marked = (text: string, typed: string) =>
    text.match(searchWordsPattern(searchWords(typed)));

  it("finds each word whatever its case", () => {
    expect(marked("Soup with CHICKEN", "chicken soup")).toEqual([
      "Soup",
      "CHICKEN",
    ]);
  });
  it("takes signs as plain characters", () => {
    expect(marked("a (c.d) 50% [x]", "c.d 50%")).toEqual(["c.d", "50%"]);
    expect(marked("cxd", "c.d")).toBeNull();
  });
  it("finds either apostrophe by the other", () => {
    expect(marked("Mom's and Mom’s", "mom’s")).toEqual(["Mom's", "Mom’s"]);
  });
});
