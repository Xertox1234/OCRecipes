import { describe, expect, it } from "vitest";

import { RECENT_WINDOW_GAP_MS, recentWindow } from "../recent-window";

const at = (iso: string, id: number) => ({ id, createdAt: new Date(iso) });

describe("recentWindow", () => {
  it("keeps the messages since the last gap of three hours or more", () => {
    const rows = [
      at("2026-12-16T08:00:00Z", 1),
      at("2026-12-16T08:05:00Z", 2),
      at("2026-12-16T12:00:00Z", 3),
      at("2026-12-16T12:02:00Z", 4),
    ];
    expect(recentWindow(rows).map((r) => r.id)).toEqual([3, 4]);
  });

  it("keeps everything when there is no such gap", () => {
    const rows = [
      at("2026-12-16T08:00:00Z", 1),
      at("2026-12-16T10:59:00Z", 2),
      at("2026-12-16T12:00:00Z", 3),
    ];
    expect(recentWindow(rows).map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it("treats a gap of exactly three hours as a break", () => {
    const rows = [at("2026-12-16T08:00:00Z", 1), at("2026-12-16T11:00:00Z", 2)];
    expect(RECENT_WINDOW_GAP_MS).toBe(3 * 60 * 60 * 1000);
    expect(recentWindow(rows).map((r) => r.id)).toEqual([2]);
  });

  it("returns an empty list unchanged", () => {
    expect(recentWindow([])).toEqual([]);
  });
});
