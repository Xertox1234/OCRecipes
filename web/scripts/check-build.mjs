// Checks the built site, not the source. Run after `npm run build` (web/):
// `npm run test:build`.
//
// 1. The landing page and the Cookbooks placeholder say what the owner ruled
//    (docs/superpowers/specs/2026-12-02-web-landing-page-design.md, L1–L6),
//    and the sign-in pages are built the way their spec says.
// 2. Every link and file reference in every built page resolves.
// 3. Nothing in the build points at Google Fonts.
// 4. Shared code runs at build time and inside a browser island.
// 5. No browser script carries drizzle-orm or zod.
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
    ["Open Meal Plan", "the main button now the planner is here (L2)"],
    ["Sign In", "the header's sign-in link (L2)"],
    ["Coming to iPhone and Android", "the store text (L4)"],
  ];
  for (const [phrase, what] of must) {
    if (!text.includes(phrase)) fail(`index.html lacks ${what}: "${phrase}"`);
  }
  const mustNot = [
    ["Start a Cookbook", "L2: no such button until the studio exists"],
    ["Get the App", "L2: replaced by Open Meal Plan"],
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

// --- 1c. Sign-in pages ------------------------------------------------------
// docs/superpowers/specs/2026-12-03-web-sign-in-design.md, Web design.

const FORM_PAGES = ["sign-in/index.html", "forgot-password/index.html"];
// The meal plan is a signed-in page too, so the same rules hold for it.
const SIGN_IN_PAGES = [
  ...FORM_PAGES,
  "account/index.html",
  "meal-plan/index.html",
];
for (const name of SIGN_IN_PAGES) {
  const html = read(name);
  if (!html) continue;
  // Not for search engines until the landing page links to them (step L3).
  if (!/<meta[^>]*name="robots"[^>]*noindex/.test(html)) {
    fail(`${name} is not marked noindex`);
  }
  const h1Count = (html.match(/<h1[\s>]/g) ?? []).length;
  if (h1Count !== 1) fail(`${name} has ${h1Count} h1 headings, wanted 1`);
  if (!/<astro-island[\s>]/.test(html)) fail(`${name} has no island`);
  // The page lists the fingerprints of its own inline scripts, so an injected
  // inline script does not run (astro.config.mjs: security.csp).
  const policy =
    /<meta http-equiv="content-security-policy" content="([^"]*)"/.exec(
      html,
    )?.[1] ?? "";
  const scriptSrc = /script-src ([^;]*)/.exec(policy)?.[1] ?? "";
  if (!scriptSrc.includes("'sha256-")) {
    fail(`${name} has no script fingerprints in its content security policy`);
  }
  // An allow-list, not a list of bad words: a bare host name, `data:` or
  // 'strict-dynamic' would each widen the rule without matching one.
  const extra = scriptSrc
    .split(/\s+/)
    .filter(
      (t) => t !== "" && !/^(?:'self'|'sha256-[A-Za-z0-9+/]+=*')$/.test(t),
    );
  if (extra.length > 0) {
    fail(`${name} allows scripts it should not: ${extra.join(" ")}`);
  }
  // A signed-in person opens these: nothing on them comes from another host
  // (a script from elsewhere could act as them while the page is open).
  for (const reference of references(html)) {
    if (/^https?:/.test(reference)) {
      fail(`${name} loads from another host: ${reference}`);
    }
  }
}
for (const name of FORM_PAGES) {
  const html = read(name);
  if (!html) continue;
  const forms = html.match(/<form[^>]*>/g) ?? [];
  if (forms.length === 0) fail(`${name} has no form in its built HTML`);
  // The form is in the HTML before its script runs. With no method a browser
  // would send it by GET and put the password in the address bar.
  for (const form of forms) {
    if (!/\smethod="post"/.test(form)) {
      fail(`${name} has a form without method="post": ${form}`);
    }
  }
  // …and its button stays locked until the script has taken over.
  for (const button of html.match(/<button[^>]*type="submit"[^>]*>/g) ?? []) {
    if (!/\sdisabled(=""|[\s>])/.test(button)) {
      fail(`${name} has a submit button that is live before its script`);
    }
  }
}
const signIn = read("sign-in/index.html");
if (signIn) {
  for (const hint of [
    'autocomplete="username"',
    'autocomplete="current-password"',
  ]) {
    // React writes the attribute as `autoComplete`; HTML does not mind case.
    if (!signIn.toLowerCase().includes(hint)) {
      fail(`sign-in/index.html lacks ${hint}`);
    }
  }
  if (!visibleText(signIn).includes("Accounts are created in the app")) {
    fail("sign-in/index.html does not say where accounts are created (C4)");
  }
  if (!signIn.includes('href="/forgot-password"')) {
    fail("sign-in/index.html has no link to /forgot-password");
  }
}

// --- 2 and 3. Every page: forms only where allowed, links resolve, no
// Google Fonts ---------------------------------------------------------------

const files = existsSync(dist) ? walk(dist) : [];
for (const file of files.filter((f) => f.endsWith(".html"))) {
  const name = file.slice(dist.length);
  const html = readFileSync(file, "utf8");
  // L5: no form outside sign-in and forgot-password (it would collect
  // personal data), and no sign-up form anywhere.
  if (!FORM_PAGES.includes(name) && /<form[\s>]|<input[\s>]/.test(html)) {
    fail(`${name} has a form field`);
  }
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
// A built page talks to the real API: a localhost address in a browser
// script means the build picked up a development setting.
for (const file of files.filter((f) => f.endsWith(".js"))) {
  if (/https?:\/\/(localhost|127\.0\.0\.1)/.test(readFileSync(file, "utf8"))) {
    fail(`${file.slice(dist.length)} holds a localhost address`);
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

// --- 5. No drizzle-orm or zod in a browser script ---------------------------
// A shared/ module that imports shared/schema.ts or zod at run time pulls both
// into the page (the planner chunk was ~560 KB that way). The markers are
// strings minification keeps: drizzle's `Symbol.for("drizzle:…")` keys and
// zod's "invalid_type" issue code.
for (const file of files.filter((f) => f.endsWith(".js"))) {
  const js = readFileSync(file, "utf8");
  if (js.includes("drizzle:")) {
    fail(`${file.slice(dist.length)} carries drizzle-orm`);
  }
  if (js.includes("invalid_type")) {
    fail(`${file.slice(dist.length)} carries zod`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}
console.log(
  `PASS: landing page, placeholder, sign-in pages and ${files.length} built files check out`,
);
