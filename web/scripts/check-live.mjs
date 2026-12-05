// Checks a DEPLOYED copy of the site: pages answer, the 404 is a real 404,
// and the response headers set in web/Caddyfile are present.
//   node scripts/check-live.mjs https://ocrecipes.com
// Read-only: plain GETs, no sign-in. `npm run test:build` checks the built
// files; this checks the server in front of them.
const origin = (process.argv[2] ?? "").replace(/\/$/, "");
if (!/^https:\/\/[^/]+$/.test(origin)) {
  console.error("usage: node scripts/check-live.mjs https://<host>");
  process.exit(2);
}
const host = new URL(origin).host;
const isRealSite = host === "ocrecipes.com";

const failures = [];
let checks = 0;
function expect(ok, what) {
  checks += 1;
  if (!ok) failures.push(what);
}

async function get(path) {
  const response = await fetch(`${origin}${path}`, { redirect: "manual" });
  const body = await response.text();
  return { status: response.status, headers: response.headers, body };
}

const PAGES = [
  "/",
  "/cookbooks/",
  "/sign-in/",
  "/forgot-password/",
  "/account/",
  "/meal-plan/",
  "/privacy/",
  "/health-privacy/",
  "/terms/",
  "/delete-account/",
];

for (const path of PAGES) {
  const page = await get(path);
  expect(page.status === 200, `${path}: status ${page.status}, wanted 200`);
  expect(
    (page.headers.get("content-type") ?? "").startsWith("text/html"),
    `${path}: not served as HTML`,
  );
  expect(
    page.headers.get("cache-control") === "no-cache",
    `${path}: Cache-Control is ${page.headers.get("cache-control")}, wanted no-cache`,
  );
}

// An address without its closing slash goes to the one with it, on this site.
const bare = await get("/sign-in");
expect(
  [301, 302, 307, 308].includes(bare.status) &&
    new URL(bare.headers.get("location") ?? "", origin).href ===
      `${origin}/sign-in/`,
  `/sign-in: wanted a redirect to /sign-in/, got ${bare.status} ${bare.headers.get("location")}`,
);

const missing = await get("/no-such-page-check-live");
expect(missing.status === 404, `missing page: status ${missing.status}`);
expect(
  missing.body.includes("<html"),
  "missing page: the 404 page was not served",
);

// Every reply, the 404 included, carries the security headers.
const home = await get("/");
const csp = home.headers.get("content-security-policy") ?? "";
for (const [name, reply] of [
  ["/", home],
  ["404", missing],
]) {
  const h = reply.headers;
  expect(
    h.get("x-content-type-options") === "nosniff",
    `${name}: X-Content-Type-Options missing`,
  );
  expect(h.get("x-frame-options") === "DENY", `${name}: X-Frame-Options`);
  expect(
    h.get("referrer-policy") === "strict-origin-when-cross-origin",
    `${name}: Referrer-Policy`,
  );
  expect(
    (h.get("strict-transport-security") ?? "").startsWith("max-age="),
    `${name}: Strict-Transport-Security missing`,
  );
  expect(
    (h.get("content-security-policy") ?? "") !== "",
    `${name}: Content-Security-Policy missing`,
  );
}
for (const part of [
  "default-src 'self'",
  // Recipe photos in the meal plan come from our own image host.
  "img-src 'self' data: https://img.ocrecipes.com;",
  "connect-src 'self' https://api.ocrecipes.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
]) {
  expect(csp.includes(part), `Content-Security-Policy lacks: ${part}`);
}
// Scripts come from this site only. Each rule is read as an allow-list: any
// word outside it (a host, `data:`, 'strict-dynamic') fails.
function extraWords(policy, allowed) {
  const words = /script-src ([^;]*)/.exec(policy)?.[1];
  if (words === undefined) return ["(no script-src)"];
  return words.split(/\s+/).filter((w) => w !== "" && !allowed.test(w));
}
const headerExtra = extraWords(csp, /^(?:'self'|'unsafe-inline')$/);
expect(
  headerExtra.length === 0,
  `the header's script-src allows more than this site: ${headerExtra.join(" ")}`,
);

// The sign-in page carries its own, stricter script rule (built by Astro).
const signInPolicy =
  /<meta http-equiv="content-security-policy" content="([^"]*)"/.exec(
    (await get("/sign-in/")).body,
  )?.[1] ?? "";
const pageExtra = extraWords(
  signInPolicy,
  /^(?:'self'|'sha256-[A-Za-z0-9+/]+=*')$/,
);
expect(
  /script-src [^;]*'sha256-/.test(signInPolicy) && pageExtra.length === 0,
  `/sign-in/: the page's script-src should hold only fingerprints: ${pageExtra.join(" ")}`,
);

// Hashed files never change, so they are cached for good.
const asset = /\/_astro\/[^"' )]+\.(?:js|css)/.exec(
  (await get("/sign-in/")).body,
)?.[0];
expect(asset !== undefined, "/sign-in/: no /_astro/ file found in the page");
if (asset) {
  const file = await get(asset);
  expect(file.status === 200, `${asset}: status ${file.status}`);
  expect(
    (file.headers.get("cache-control") ?? "").includes("immutable"),
    `${asset}: not cached as immutable`,
  );
}

// Only the real address may be listed by search engines.
const robots = home.headers.get("x-robots-tag") ?? "";
expect(
  isRealSite ? robots === "" : robots.includes("noindex"),
  isRealSite
    ? `X-Robots-Tag is "${robots}" on the real site`
    : "X-Robots-Tag: noindex missing on a non-production address",
);

if (failures.length > 0) {
  console.error(`check-live: ${failures.length} of ${checks} checks failed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`check-live: ${checks} checks passed on ${origin}`);
