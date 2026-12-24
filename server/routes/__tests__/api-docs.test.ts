import { describe, it, expect } from "vitest";
import fs from "node:fs";

// API customers must pass the Open Food Facts credit on, and these two pages
// are where they would learn that.
describe("published API docs", () => {
  it.each(["server/routes/api-docs.ts", "docs/API.md"])(
    "%s shows the data credit and asks customers to keep it",
    (file) => {
      const page = fs.readFileSync(file, "utf8");
      expect(page).toContain('"attribution": {');
      expect(page).toContain(
        '"licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/"',
      );
      expect(page).toContain(
        "Keep this credit wherever you show or redistribute the data.",
      );
    },
  );
});
