import { describe, it, expect } from "vitest";
import fs from "node:fs";

const page = fs.readFileSync("site/terms/index.html", "utf8");

// Every path that creates a recipe for a person saves it as private unless
// they choose to share it, so the terms must not claim the opposite.
describe("site: terms say recipes are private unless shared", () => {
  it("does not claim recipes are public by default", () => {
    expect(page).not.toMatch(/public by default/i);
    expect(page).toContain("private unless you choose to share them");
  });
});

// The Open Database License asks anyone who shows or passes on Open Food Facts
// data to name the source and the licence.
describe("site: terms credit the product data sources", () => {
  it("has a section the app can link to", () => {
    expect(page).toContain('<h2 id="data-sources">Data sources</h2>');
  });

  it("names and links Open Food Facts and its licences", () => {
    expect(page).toContain('href="https://world.openfoodfacts.org"');
    expect(page).toContain(
      'href="https://opendatacommons.org/licenses/odbl/1-0/"',
    );
    expect(page).toContain(
      'href="https://creativecommons.org/licenses/by-sa/3.0/"',
    );
  });
});
