// Checks the built site, not the source. Run after `npm run build` (web/):
// `npm run test:build`.
//
// 1. The landing page and the Cookbooks placeholder say what the owner ruled
//    (docs/superpowers/specs/2026-12-02-web-landing-page-design.md, L1–L6).
// 2. Every link and file reference in every built page resolves.
// 3. Nothing in the build points at Google Fonts.
// 4. Shared code runs at build time and inside a browser island.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const failures = [];
const fail = (message) => failures.push(message);

function read(relativePath) {
  try {
    return readFileSync(join(dist, relativePath), "utf8");
  } catch {
    fail(`dist/${relativePath} is missing: run \`npm run build\` first`);
    return "";
  }
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** The text a visitor reads: tags, scripts and styles removed. */
function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

/** Does a site path ("/privacy", "/media/a.mp4") exist in the build? */
function resolves(sitePath) {
  const clean = decodeURIComponent(sitePath).replace(/\/$/, "");
  return ["", ".html", "/index.html"].some((suffix) => {
    const candidate = join(dist, `${clean}${suffix}`);
    return existsSync(candidate) && statSync(candidate).isFile();
  });
}

/** Every href/src/srcset/poster target of a page, as written. */
function references(html) {
  const found = [];
  for (const match of html.matchAll(/\s(?:href|src|poster)="([^"]*)"/g)) {
    found.push(match[1]);
  }
  for (const match of html.matchAll(/\ssrcset="([^"]*)"/g)) {
    for (const part of match[1].split(",")) {
      found.push(part.trim().split(/\s+/)[0]);
    }
  }
  return found.filter(Boolean);
}

// --- 1. Landing page -------------------------------------------------------

const landing = read("index.html");
if (landing) {
  const text = visibleText(landing);
  const must = [
    ["Cookbook Studio · Coming soon", "the studio's coming-soon label (L1)"],
    ["Get the App", "the main button before web sign-in ships (L2)"],
    ["Coming to iPhone and Android", "the store text (L4)"],
  ];
  for (const [phrase, what] of must) {
    if (!text.includes(phrase)) fail(`index.html lacks ${what}: "${phrase}"`);
  }
  const mustNot = [
    ["Start a Cookbook", "L2: no such button until the studio exists"],
    ["Sign In", "L2: no sign-in link until web sign-in ships"],
    ["Open Meal Plan", "L2: only once web sign-in ships"],
    ["The home PDF is free", "L3: not true yet"],
    ["Free", "L3: the print cards show no price"],
    ["business days", "L3: no shipping time"],
    ["Get It for", "L4: no store buttons until the listings exist"],
  ];
  for (const [phrase, why] of mustNot) {
    if (text.includes(phrase)) fail(`index.html says "${phrase}" (${why})`);
  }
  if (/\[[A-Z][A-Z ]*\]/.test(text)) {
    fail("index.html still shows a [PLACEHOLDER] from the mockup");
  }
  const h1Count = (landing.match(/<h1[\s>]/g) ?? []).length;
  if (h1Count !== 1) fail(`index.html has ${h1Count} h1 headings, wanted 1`);
  for (const id of ["how", "print", "app"]) {
    if (!new RegExp(`\\sid="${id}"`).test(landing)) {
      fail(`index.html has no section with id="${id}"`);
    }
  }
  for (const label of ["Main", "Footer"]) {
    if (!new RegExp(`<nav[^>]*aria-label="${label}"`).test(landing)) {
      fail(`index.html has no nav labelled "${label}"`);
    }
  }
  const wanted = [
    "/privacy",
    "/health-privacy",
    "/terms",
    "/delete-account",
    "/cookbooks",
    "mailto:support@ocrecipes.com",
  ];
  for (const href of wanted) {
    if (!landing.includes(`href="${href}"`)) {
      fail(`index.html has no link to ${href} (L5, L6)`);
    }
  }
  // The "recipe changed" card is a picture: its buttons are not live.
  if (/<button[\s>]/.test(landing)) fail("index.html has a <button>");
  if (/<meta[^>]*name="robots"[^>]*noindex/.test(landing)) {
    fail("index.html is marked noindex");
  }
  // The clip must not be fetched on a phone, with reduced motion, or in the
  // other theme, so each source carries all three conditions.
  const sources = [...landing.matchAll(/<source[^>]*\.mp4[^>]*>/g)].map(
    (match) => match[0],
  );
  if (sources.length !== 2) {
    fail(`index.html has ${sources.length} clip sources, wanted 2`);
  }
  for (const source of sources) {
    for (const condition of [
      "min-width",
      "prefers-color-scheme",
      "prefers-reduced-motion: no-preference",
    ]) {
      if (!source.includes(condition)) {
        fail(`a clip source has no "${condition}" condition: ${source}`);
      }
    }
  }
}

// --- 1b. Cookbooks placeholder ---------------------------------------------

const cookbooks = read("cookbooks/index.html");
if (cookbooks) {
  const text = visibleText(cookbooks);
  if (!text.includes("Coming soon")) {
    fail('cookbooks/index.html does not say "Coming soon"');
  }
  const h1Count = (cookbooks.match(/<h1[\s>]/g) ?? []).length;
  if (h1Count !== 1) {
    fail(`cookbooks/index.html has ${h1Count} h1 headings, wanted 1`);
  }
  if (!cookbooks.includes('href="/"')) {
    fail("cookbooks/index.html has no link back to the landing page");
  }
}

// --- 2 and 3. Every page: no form, links resolve, no Google Fonts ----------

const files = existsSync(dist) ? walk(dist) : [];
for (const file of files.filter((f) => f.endsWith(".html"))) {
  const name = file.slice(dist.length);
  const html = readFileSync(file, "utf8");
  // L5: no sign-up form anywhere (it would collect personal data).
  if (/<form[\s>]|<input[\s>]/.test(html)) fail(`${name} has a form field`);
  for (const reference of references(html)) {
    if (/^(mailto:|https?:|data:)/.test(reference)) continue;
    if (reference.startsWith("#")) {
      const id = reference.slice(1);
      if (id && !new RegExp(`\\sid="${id}"`).test(html)) {
        fail(`${name} links to ${reference}, which is not on the page`);
      }
      continue;
    }
    if (!reference.startsWith("/")) {
      fail(`${name} has a relative reference: ${reference}`);
      continue;
    }
    const path = reference.split(/[?#]/)[0];
    if (!resolves(path)) fail(`${name} points at ${reference}, not in dist`);
  }
}
for (const file of files.filter((f) => /\.(html|css|js)$/.test(f))) {
  if (/fonts\.(googleapis|gstatic)\.com/.test(readFileSync(file, "utf8"))) {
    fail(`${file.slice(dist.length)} points at Google Fonts`);
  }
}
if (!files.some((f) => /poppins.*\.woff2$/i.test(f))) {
  fail("no self-hosted Poppins font file in the build");
}

// --- 4. Shared code at build time and in an island -------------------------
// Lives on its own page until the planner (the first real island) replaces it.

const buildCheck = read("build-check/index.html");
if (buildCheck) {
  if (!/data-shared-static="0 of 16 planned"/.test(buildCheck)) {
    fail(
      'build-check has no data-shared-static="0 of 16 planned": the page did not render the shared grid count at build time',
    );
  }
  if (!/<meta[^>]*name="robots"[^>]*noindex/.test(buildCheck)) {
    fail("build-check is not marked noindex");
  }
  const url = /<astro-island[^>]*component-url="([^"]+)"/.exec(buildCheck)?.[1];
  if (!url) {
    fail("build-check has no hydrated island (astro-island)");
  } else {
    const dir = `${dist}${url.split("/").slice(1, -1).join("/")}`;
    const scripts = readdirSync(dir).filter((f) => f.endsWith(".js"));
    if (!scripts.includes(url.split("/").at(-1))) {
      fail(`the island's script ${url} is not in the build output`);
    }
    // The island's text comes from shared/ code, so it must be in a script
    // the browser downloads.
    const hasSharedText = scripts.some((f) =>
      readFileSync(`${dir}/${f}`, "utf8").includes(" planned"),
    );
    if (!hasSharedText) {
      fail("no browser script contains the shared planner text");
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}
console.log(
  `PASS: landing page, placeholder and ${files.length} built files check out`,
);
