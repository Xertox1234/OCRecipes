import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { RECIPE_REPORT_REASONS } from "../constants/recipe-report";

describe("site: privacy policy covers reports on shared recipes", () => {
  const page = fs.readFileSync("site/privacy/index.html", "utf8");

  it("says what a report saves", () => {
    expect(page).toContain("<strong>Reports on shared recipes.</strong>");
  });

  it("says a report is emailed to us without the reporter", () => {
    expect(page).toContain(
      "We get an email that names the recipe and the reason, not you.",
    );
  });

  it("says a reported recipe may stop being shared", () => {
    expect(page).toContain("We may stop sharing a recipe that is reported.");
  });

  it("says when a report is deleted", () => {
    expect(page).toContain(
      "<strong>Reports on shared recipes:</strong> deleted when the recipe is deleted, or when you delete your account.",
    );
  });
});

// The CHECK is written by hand in the migration; a reason added to the shared
// list without it would be refused by the database at runtime.
describe("recipe report reasons", () => {
  it.each(["migrations/0056_recipe_reports.sql", "shared/schema.ts"])(
    "match the database CHECK in %s",
    (file) => {
      const ids = RECIPE_REPORT_REASONS.map((r) => `'${r.id}'`).join(", ");
      expect(fs.readFileSync(file, "utf8")).toContain(`IN (${ids})`);
    },
  );
});
