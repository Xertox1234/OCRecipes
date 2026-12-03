import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

/**
 * `expo lint` ends with `process.exit(error.status)`. When the ESLint child is
 * killed by a signal (an out-of-memory abort is SIGABRT) there is no status,
 * so the wrapper exits 0 and `npm run lint` carries on as if lint had passed.
 * The lint scripts therefore call the `eslint` binary themselves: the shell
 * turns a signal death into a non-zero exit and the `&&` chain stops.
 */

const repoRoot = path.resolve(__dirname, "..", "..");
const scripts: Record<string, string> = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
).scripts;

describe("package.json lint scripts", () => {
  it("never run ESLint through the expo lint wrapper", () => {
    const wrapped = Object.entries(scripts)
      .filter(([, command]) => /\bexpo\s+lint\b/.test(command))
      .map(([name]) => name);
    expect(wrapped).toEqual([]);
  });

  it("lint runs the eslint binary first, then the bailout check", () => {
    expect(scripts.lint).toMatch(
      /^ESLINT_NO_TYPE_AWARE= eslint \. .*&& node scripts\/check-react-compiler-bailouts\.js$/,
    );
  });
});
