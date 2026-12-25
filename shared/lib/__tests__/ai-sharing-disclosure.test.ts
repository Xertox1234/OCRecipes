import { describe, it, expect } from "vitest";
import {
  AI_SHARED_DATA,
  AI_SHARING_VERSION,
  UNVERSIONED_AI_SHARING_VERSION,
  isAiSharingOutdated,
} from "../ai-sharing";

describe("AI-sharing disclosure", () => {
  it("names the weekly report's week of food totals and recipe titles", () => {
    const text = AI_SHARED_DATA.join(" ");
    expect(text).toMatch(/weekly report/i);
    expect(text).toMatch(/recipe titles/i);
    expect(text).not.toMatch(/what you ate today/);
  });

  it("names the pantry and grocery lists Coach can look at", () => {
    const text = AI_SHARED_DATA.join(" ");
    expect(text).toMatch(/pantry items and grocery lists/i);
    expect(AI_SHARING_VERSION).not.toBe("2026-11-10.2");
  });

  it("is versioned after the weekly report changed what is sent", () => {
    expect(AI_SHARING_VERSION).not.toBe("2026-11-10");
  });

  it("names the family profiles Coach looks up", () => {
    expect(AI_SHARED_DATA.join(" ")).toMatch(
      /names and allergies of your family profiles/,
    );
  });

  it("names OpenAI for Coach voice calls and is versioned after it", () => {
    expect(AI_SHARED_DATA).toContain(
      "For Coach voice calls: your voice as audio, with what you say and what Coach knows about you, sent to OpenAI",
    );
    expect(AI_SHARING_VERSION).not.toBe("2026-12-06");
  });

  // Owner, 2026-12-24: the exact words, and everyone is asked once more.
  it("names looking back and the day notes, and is versioned after them", () => {
    expect(AI_SHARED_DATA).toContain(
      "Your earlier Coach messages and meals, when Coach looks back at them, and short notes about the days you've chatted",
    );
    expect(AI_SHARING_VERSION).toBe("2026-12-24");
    expect(UNVERSIONED_AI_SHARING_VERSION).toBe("2026-12-06.2");
  });

  it.each([
    ["a yes to the older list", true, "2026-12-06.2", true],
    ["a yes with no version on record", true, null, true],
    ["a yes to this list", true, AI_SHARING_VERSION, false],
    ["a yes to a newer list", true, "2999-01-01", false],
    ["a no", false, null, false],
  ])("asks again after %s: %s", (_name, allowed, version, outdated) => {
    expect(isAiSharingOutdated({ allowed, answered: true, version })).toBe(
      outdated,
    );
  });
});
