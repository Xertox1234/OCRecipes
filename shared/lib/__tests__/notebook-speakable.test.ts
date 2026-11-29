import { describe, it, expect } from "vitest";
import { isSpeakableNotebookEntry } from "../notebook-speakable";

const base = { type: "goal", status: "active", confirmedAt: new Date() };

describe("isSpeakableNotebookEntry", () => {
  it("accepts active, confirmed goal, preference and commitment entries", () => {
    for (const type of ["goal", "preference", "commitment"]) {
      expect(isSpeakableNotebookEntry({ ...base, type })).toBe(true);
    }
  });
  it("rejects other types, unconfirmed and non-active entries", () => {
    expect(isSpeakableNotebookEntry({ ...base, type: "insight" })).toBe(false);
    expect(isSpeakableNotebookEntry({ ...base, confirmedAt: null })).toBe(
      false,
    );
    expect(isSpeakableNotebookEntry({ ...base, status: "archived" })).toBe(
      false,
    );
  });
});
