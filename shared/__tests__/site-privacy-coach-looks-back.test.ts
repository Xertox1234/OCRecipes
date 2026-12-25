import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { AI_SHARED_DATA } from "../lib/ai-sharing";

// The owner approved these words (2026-12-24): they are live with the Coach's
// search_history tool, and the in-app list says the same.
describe("site: the privacy pages say that the Coach looks back", () => {
  const privacy = fs.readFileSync("site/privacy/index.html", "utf8");
  const health = fs.readFileSync("site/health-privacy/index.html", "utf8");

  it("in what the AI companies receive", () => {
    expect(privacy).toMatch(
      /<td>OpenRouter<\/td>.*When you ask about something from before, the AI coach looks through your earlier Coach messages and logged meals, and receives the ones that match\./,
    );
  });

  it("in what is kept of the chat", () => {
    expect(privacy).toContain(
      "The coach can look back at these conversations and at your logged meals to answer you. It can only find what we still keep.",
    );
  });

  it("in the health data shared", () => {
    expect(health).toContain(
      "your food logs, including earlier days when the coach looks back at them, and the messages and photos you send to an AI feature, including earlier messages to the coach when it looks back at them",
    );
  });

  it("matches the in-app disclosure", () => {
    expect(AI_SHARED_DATA.join(" ")).toMatch(
      /earlier Coach messages and meals/,
    );
  });
});
