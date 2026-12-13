import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";

// The web planner bundles shared/constants/allergens.ts; a zod or schema
// import there drags drizzle-orm and zod into the page (todo 2026-12-05).
describe("allergens.ts stays dependency-free", () => {
  it("imports neither zod nor the schema module", () => {
    const src = readFileSync(resolve(__dirname, "../allergens.ts"), "utf8");
    expect(src).not.toMatch(/from\s+["']zod["']/);
    expect(src).not.toMatch(/from\s+["'][^"']*schema["']/);
  });
});
