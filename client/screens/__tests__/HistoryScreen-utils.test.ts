import { describe, it, expect } from "vitest";
import { getHistoryMetaLine } from "../HistoryScreen-utils";

describe("getHistoryMetaLine", () => {
  it("joins brand and serving with a middle dot", () => {
    expect(getHistoryMetaLine("Pret", "1 wrap (245 g)")).toBe(
      "Pret · 1 wrap (245 g)",
    );
  });
  it("drops missing parts and the literal 'null' string", () => {
    expect(getHistoryMetaLine("null", "12 fl oz")).toBe("12 fl oz");
    expect(getHistoryMetaLine(null, undefined)).toBe("");
  });
});
