// Copies the legal pages from site/ into the built site, so /privacy,
// /health-privacy, /terms and /delete-account keep their addresses when the
// landing page takes over the root. site/ stays the one place they are
// edited; its index.html (the old stub) is not copied.
// Runs as the second half of `npm run build`.
import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const site = fileURLToPath(new URL("../../site/", import.meta.url));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const entries = [
  "privacy",
  "health-privacy",
  "terms",
  "delete-account",
  "legal.css",
  "404.html",
];

if (!existsSync(dist)) {
  console.error("copy-legal: dist/ is missing; run `astro build` first");
  process.exit(1);
}
for (const entry of entries) {
  if (!existsSync(`${site}${entry}`)) {
    console.error(`copy-legal: site/${entry} is missing`);
    process.exit(1);
  }
  if (existsSync(`${dist}${entry}`)) {
    console.error(`copy-legal: the web app already builds /${entry}`);
    process.exit(1);
  }
  cpSync(`${site}${entry}`, `${dist}${entry}`, { recursive: true });
}
console.log(`copy-legal: copied ${entries.length} entries from site/`);
