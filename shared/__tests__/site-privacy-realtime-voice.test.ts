import { describe, it, expect } from "vitest";
import fs from "node:fs";

// Coach voice calls send audio to OpenAI. Both policies must say so before the
// feature ships (Coach roadmap V3, build step 1).
describe("site: privacy policy covers Coach voice calls", () => {
  const page = fs.readFileSync("site/privacy/index.html", "utf8");

  it("says what a voice call sends to OpenAI", () => {
    expect(page).toContain(
      "When you use a Coach voice call, your voice is sent to OpenAI as audio, together with Coach's instructions, which include your goals, health details and, when Coach looks them up, the names and allergies of your family profiles.",
    );
  });

  it("says a written record is kept and the audio is not", () => {
    expect(page).toContain(
      "We keep a written record of the call in your chat. We never store the audio.",
    );
  });

  it("lists OpenAI in the recipients table", () => {
    expect(page).toContain("<tr><td>OpenAI</td>");
  });
});

describe("site: health data policy covers Coach voice calls", () => {
  const page = fs.readFileSync("site/health-privacy/index.html", "utf8");

  it("says voice calls send the voice and health details to OpenAI", () => {
    expect(page).toContain(
      "Coach voice calls send your voice and the health details Coach uses to OpenAI.",
    );
  });
});
