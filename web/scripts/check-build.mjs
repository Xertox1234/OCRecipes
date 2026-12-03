// Checks the built site, not the source: that the page was rendered with a
// value computed by shared/ code at build time, and that the React island
// using the same shared code was bundled for the browser.
// Run after `npm run build` (web/): `npm run test:build`.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const failures = [];

let html = "";
try {
  html = readFileSync(`${dist}index.html`, "utf8");
} catch {
  failures.push("dist/index.html is missing: run `npm run build` first");
}

if (html) {
  if (!/data-shared-static="0 of 16 planned"/.test(html)) {
    failures.push(
      'index.html has no data-shared-static="0 of 16 planned": the page did not render the shared grid count at build time',
    );
  }
  if (!/<astro-island[^>]*component-url="[^"]+"/.test(html)) {
    failures.push("index.html has no hydrated island (astro-island)");
  }
  const url = /<astro-island[^>]*component-url="([^"]+)"/.exec(html)?.[1];
  if (url) {
    const dir = `${dist}${url.split("/").slice(1, -1).join("/")}`;
    const scripts = readdirSync(dir).filter((f) => f.endsWith(".js"));
    if (!scripts.includes(url.split("/").at(-1))) {
      failures.push(`the island's script ${url} is not in the build output`);
    }
    // The island's text comes from shared/ code, so it must be in a script
    // the browser downloads.
    const hasSharedText = scripts.some((f) =>
      readFileSync(`${dir}/${f}`, "utf8").includes(" planned"),
    );
    if (!hasSharedText) {
      failures.push("no browser script contains the shared planner text");
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}
console.log("PASS: built page renders shared code and ships its island");
