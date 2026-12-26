import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { AI_SENDS_RETENTION_DAYS } from "../../server/lib/retention-policy";

// The owner approved these words with the log's spec (2026-12-25).
describe("site: the privacy page names the log of what was sent to AI", () => {
  it("says what it holds, for how long and where to read it", () => {
    expect(fs.readFileSync("site/privacy/index.html", "utf8")).toContain(
      `<li><strong>What was sent to AI:</strong> we keep a list of what kinds of data were sent to the AI companies above, and when, for ${AI_SENDS_RETENTION_DAYS} days, even while you use the app. It holds none of your words, photos or numbers. You can read it in Settings, under <em>What was sent to AI</em>.</li>`,
    );
  });
});
