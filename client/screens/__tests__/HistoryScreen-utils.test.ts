import { describe, it, expect } from "vitest";
import { getHistoryMetaLine, groupHistoryByDay } from "../HistoryScreen-utils";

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

describe("groupHistoryByDay", () => {
  // Local-time dates, so the test holds in any time zone.
  const now = new Date(2026, 11, 14, 20, 0);
  const at = (y: number, m: number, d: number, h: number) =>
    new Date(y, m, d, h).toISOString();
  const item = (id: number, scannedAt: string) => ({ id, scannedAt });

  it("labels today and yesterday, and keeps newest-first order inside a day", () => {
    const sections = groupHistoryByDay(
      [
        item(1, at(2026, 11, 14, 18)),
        item(2, at(2026, 11, 14, 8)),
        item(3, at(2026, 11, 13, 23)),
      ],
      now,
    );
    expect(sections.map((s) => s.title)).toEqual(["Today", "Yesterday"]);
    expect(sections[0].data.map((i) => i.id)).toEqual([1, 2]);
    expect(sections[1].data.map((i) => i.id)).toEqual([3]);
  });

  it("names older days by weekday and date, adding the year only for another year", () => {
    const sections = groupHistoryByDay(
      [item(1, at(2026, 11, 10, 12)), item(2, at(2025, 11, 30, 12))],
      now,
    );
    expect(sections.map((s) => s.title)).toEqual([
      "Thursday, Dec 10",
      "Tuesday, Dec 30, 2025",
    ]);
  });

  it("returns no sections for no items", () => {
    expect(groupHistoryByDay([], now)).toEqual([]);
  });
});
