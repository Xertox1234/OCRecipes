/**
 * Guard: every response schema the client parses with
 * (`<name>Schema.safeParse(` / `.parse(` under client/, including a parse
 * through a sub-schema such as `<name>Schema.shape.days.safeParse(`) has a
 * provider-side assertion — a server test whose code (not its comments)
 * references the same schema name (see
 * test/utils/expect-response-schema.ts).
 *
 * Two halves. (1) A synthetic positive control proving the pure function
 * fails on an uncovered name — a guard never seen red is not evidence.
 * (2) The repo walk. CONTRACT_ALLOWLIST is a RATCHET: it ships with the
 * names that were uncovered when the guard landed and must reach empty; an
 * entry that has since become covered fails the guard so it gets removed.
 *
 * Within each walked root (client/, server/, test/) exclusions are a denylist
 * (like fast-check-property-seed-guard), so a client file dropped in a new
 * subdirectory is still scanned. The three roots themselves are a deliberate
 * scope choice: a parse site outside client/, or a provider assertion outside
 * server/ + test/ (e.g. shared/schemas/__tests__), is not seen.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  computeCoverage,
  extractParsedSchemaNames,
} from "../lib/contract-coverage";

/** Ratchet — remove an entry as soon as its provider-side assertion lands. */
const CONTRACT_ALLOWLIST: ReadonlySet<string> = new Set<string>([]);

/**
 * Permanent: schemas the client parses that are NOT server responses (form
 * or local-state validation). Add with a one-line reason; never add a
 * response schema here to silence the guard.
 */
const NON_RESPONSE_SCHEMAS: ReadonlySet<string> = new Set<string>([
  // The last chat searches, kept in the phone's own storage; never sent.
  "chatSearchesOnPhoneSchema",
  // Client reads .shape.mealType to validate a local UI value; not a response.
  "createListingBodySchema",
  // Request-body rule: the import browser checks its page URL against
  // .shape.url before sending it to parse-page; not a response.
  "importUrlSchema",
  // Request-body rule: the family profile form checks its draft against the
  // same schema the server parses the request with, before sending; not a
  // response.
  "familyProfileInputSchema",
  // What the phone saved about the recipe being cooked in the Coach chat, read
  // back from its own storage; no server is involved.
  "chatCookSavedSchema",
]);

const EXCLUDED_DIRS = new Set([
  "node_modules",
  ".git",
  ".claude",
  ".worktrees",
  ".expo",
  ".husky",
  ".eas",
  ".github",
  "ios",
  "android",
  "dist",
  "build",
  "coverage",
  ".stryker-tmp",
  "server_dist",
  "uploads",
  "assets",
]);

function walk(dir: string, keep: (path: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (EXCLUDED_DIRS.has(name)) return [];
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p, keep);
    return keep(p) ? [p] : [];
  });
}

const isClientSource = (p: string) =>
  /\.(ts|tsx)$/.test(p) &&
  !/\.test\.(ts|tsx)$/.test(p) &&
  !p.includes("__tests__");
const isServerTest = (p: string) =>
  (p.includes("__tests__") && /\.test\.ts$/.test(p)) || /\.itest\.ts$/.test(p);

describe("contract-coverage: pure functions (positive control)", () => {
  it("extracts schema names from safeParse and parse call sites", () => {
    const src = `
      const a = fooResponseSchema.safeParse(json);
      const b = barSchema.parse(data);
      const c = notAValidator.safeParse(x); // no Schema suffix → ignored
      const d = fooResponseSchema.safeParse(other);
      const e = bazSchema.shape.days.safeParse(raw); // sub-schema → bazSchema
      const f = quxSchema.pick({ a: true }).safeParse(y); // method in the chain → ignored
    `;
    expect(extractParsedSchemaNames(src)).toEqual([
      "barSchema",
      "bazSchema",
      "fooResponseSchema",
    ]);
  });

  it("reports an uncovered client-parsed schema with its file", () => {
    const report = computeCoverage({
      clientSites: new Map([["fooResponseSchema", ["client/hooks/useFoo.ts"]]]),
      serverTestSources: ["expect(res.status).toBe(200);"],
      allowlist: new Set(),
      nonResponse: new Set(),
    });
    expect(report.uncovered).toEqual([
      { name: "fooResponseSchema", files: ["client/hooks/useFoo.ts"] },
    ]);
  });

  it("treats a whole-word reference in any server test as coverage", () => {
    const report = computeCoverage({
      clientSites: new Map([["fooResponseSchema", ["client/hooks/useFoo.ts"]]]),
      serverTestSources: [
        "expectResponseToMatch(res.body, fooResponseSchema);",
      ],
      allowlist: new Set(),
      nonResponse: new Set(),
    });
    expect(report.uncovered).toEqual([]);
  });

  it("does not let a longer identifier count as coverage", () => {
    const report = computeCoverage({
      clientSites: new Map([["fooSchema", ["client/x.ts"]]]),
      serverTestSources: ["expectResponseToMatch(res.body, fooSchemaV2);"],
      allowlist: new Set(),
      nonResponse: new Set(),
    });
    expect(report.uncovered.map((u) => u.name)).toEqual(["fooSchema"]);
  });

  it("exempts allowlisted names but flags them as stale once covered", () => {
    const report = computeCoverage({
      clientSites: new Map([
        ["fooResponseSchema", ["client/a.ts"]],
        ["barResponseSchema", ["client/b.ts"]],
      ]),
      serverTestSources: [
        "expectResponseToMatch(res.body, barResponseSchema);",
      ],
      allowlist: new Set(["fooResponseSchema", "barResponseSchema"]),
      nonResponse: new Set(),
    });
    expect(report.uncovered).toEqual([]);
    expect(report.staleAllowlist).toEqual(["barResponseSchema"]);
  });

  it("ignores non-response schemas entirely", () => {
    const report = computeCoverage({
      clientSites: new Map([["loginFormSchema", ["client/screens/Login.tsx"]]]),
      serverTestSources: [],
      allowlist: new Set(),
      nonResponse: new Set(["loginFormSchema"]),
    });
    expect(report.uncovered).toEqual([]);
  });

  it("does not count a schema name that appears only in a comment", () => {
    const report = computeCoverage({
      clientSites: new Map([["fooResponseSchema", ["client/hooks/useFoo.ts"]]]),
      serverTestSources: [
        "// this test pins the fixture to fooResponseSchema permanently\nexpect(res.status).toBe(200);",
        "/* fooResponseSchema is asserted elsewhere */\nexpect(res.status).toBe(200);",
      ],
      allowlist: new Set(),
      nonResponse: new Set(),
    });
    expect(report.uncovered.map((u) => u.name)).toEqual(["fooResponseSchema"]);
  });

  it("keeps a reference that follows a // inside a string literal on the same line", () => {
    const report = computeCoverage({
      clientSites: new Map([["fooResponseSchema", ["client/hooks/useFoo.ts"]]]),
      serverTestSources: [
        'const res = await get("https://api.example.test/foo"); expectResponseToMatch(res.body, fooResponseSchema);',
      ],
      allowlist: new Set(),
      nonResponse: new Set(),
    });
    expect(report.uncovered).toEqual([]);
  });

  it("keeps a reference after a regex literal with escaped slashes on the same line", () => {
    const report = computeCoverage({
      clientSites: new Map([["fooResponseSchema", ["client/hooks/useFoo.ts"]]]),
      serverTestSources: [
        "const re = /https?:\\/\\//; expectResponseToMatch(res.body, fooResponseSchema);",
      ],
      allowlist: new Set(),
      nonResponse: new Set(),
    });
    expect(report.uncovered).toEqual([]);
  });
});

// This file lives in scripts/, deliberately OUTSIDE every walked root: its
// positive-control fixtures contain literal `…Schema.safeParse(` sites and
// CONTRACT_ALLOWLIST spells every allowlisted name, so a walk that reached it
// would cover the guard with itself and mark the whole ratchet stale at once.
// Widening the roots must exclude this file.
describe("contract-coverage: repo walk", () => {
  const clientFiles = walk("client", isClientSource);
  const serverTestFiles = [
    ...walk("server", isServerTest),
    ...walk("test", isServerTest),
  ];
  const clientSites = new Map<string, string[]>();
  for (const f of clientFiles) {
    for (const name of extractParsedSchemaNames(readFileSync(f, "utf8"))) {
      clientSites.set(name, [...(clientSites.get(name) ?? []), f]);
    }
  }
  const report = computeCoverage({
    clientSites,
    serverTestSources: serverTestFiles.map((f) => readFileSync(f, "utf8")),
    allowlist: CONTRACT_ALLOWLIST,
    nonResponse: NON_RESPONSE_SCHEMAS,
  });

  it("scans a non-empty client tree (denominator)", () => {
    expect(clientFiles.length).toBeGreaterThan(50);
    // 9 client parse-site names measured 2026-09-15 (A0 final review, after the
    // extractor learned sub-schema parses). The allowlist does not affect this
    // count. If it drops, either the extractor/walk regressed or a client parse
    // site was legitimately removed — in the latter case lower the floor and
    // re-date this comment.
    expect(clientSites.size).toBeGreaterThanOrEqual(9);
  });

  it("every client-parsed response schema has a provider-side assertion", () => {
    const msg = report.uncovered
      .map(
        (u) =>
          `${u.name} is parsed in ${u.files.join(", ")} but no server test references it. ` +
          `Add expectResponseToMatch(res.body, ${u.name}) to the route test's success path ` +
          `(or add it to NON_RESPONSE_SCHEMAS with a reason if it is not a server response).`,
      )
      .join("\n");
    expect(report.uncovered, msg).toEqual([]);
  });

  it("the allowlist ratchet has no stale entries", () => {
    expect(
      report.staleAllowlist,
      `Remove from CONTRACT_ALLOWLIST (now covered): ${report.staleAllowlist.join(", ")}`,
    ).toEqual([]);
  });
});
