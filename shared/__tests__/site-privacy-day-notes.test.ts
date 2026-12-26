import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { AI_SHARED_DATA } from "../lib/ai-sharing";

// The owner approved these words (2026-12-25): they are live with the Coach's
// notes about past days.
describe("site: the privacy pages name the notes about past days", () => {
  const privacy = fs.readFileSync("site/privacy/index.html", "utf8");
  const health = fs.readFileSync("site/health-privacy/index.html", "utf8");

  it("in what Coach remembers", () => {
    expect(privacy).toMatch(
      /<strong>What Coach remembers\.<\/strong>.*When you open the Coach on a later day, it sends that earlier day’s messages to the AI to write a short note about what you decided or liked\. The Coach receives its latest notes when you chat\. We tell it to leave out numbers, health conditions, medicines and allergies, and we check each note before saving it\. You can read, delete or turn off these notes in What Coach knows\./,
    );
  });

  it("in the health data shared", () => {
    expect(health).toContain(
      "the coach’s notes, its short notes about the days you’ve chatted, your food logs",
    );
  });

  it("matches the in-app disclosure", () => {
    expect(AI_SHARED_DATA.join(" ")).toContain(
      "short notes about the days you've chatted",
    );
  });
});
