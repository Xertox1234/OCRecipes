#!/usr/bin/env tsx
// Single source of truth for the file-path -> domain mapping.
//
// Six artifacts derive from this module so they can never drift apart:
//   1. scripts/build-copilot-instructions.ts  -> .github/copilot-instructions.md
//   2. scripts/build-domain-map.ts            -> .claude/hooks/lib/domain-map.sh
//   3. .claude/skills/codify/SKILL.md  Step 1 (via the CLI below, --routing --typescript-crosscut)
//   4. .claude/skills/spec-review/SKILL.md Step 3 (via the CLI below)
//   5. .claude/agents/todo-executor.md Step 3b (via the CLI below, --typescript-crosscut)
//   6. docs/AI_WORKFLOW.md dispatch prompt: each reviewer loads its docs/rules (CLI, --typescript-crosscut)
//
// Each rule's matcher is a structured descriptor that compiles three ways:
// an anchored RegExp (for TS matching), a bash [[ glob ]] condition pair (for
// the generated shell), and a human description (for the Copilot doc table).

/** A rules-domain has a docs/rules/<domain>.md file and is binding for matching files. */
export type RulesDomain =
  | "accessibility"
  | "ai-prompting"
  | "api"
  | "architecture"
  | "client-state"
  | "database"
  | "design-system"
  | "harness"
  | "hooks"
  | "performance"
  | "react-native"
  | "security"
  | "testing"
  | "typescript";

/** Routing-only labels have NO rules file; they only steer codify agent selection. */
export type RoutingOnlyLabel = "camera";

/** Anything codify Step 1 can emit. */
export type RoutingLabel = RulesDomain | RoutingOnlyLabel;

/**
 * Matcher descriptor vocabulary. Each variant compiles to a RegExp
 * (compileToRegExp), a bash [[ glob ]] condition list (compileToBashConditions),
 * and is described by the rule's `description` field.
 */
export type Matcher =
  // Any descendant of a directory: matches `dir/a.ts` and `dir/sub/b.ts`.
  | { readonly kind: "recursive-dir"; readonly dir: string }
  // A specific file at a specific repo-relative path.
  | { readonly kind: "exact-file"; readonly path: string }
  // A basename-prefix within a single directory (e.g. client/screens/Scan*).
  | {
      readonly kind: "file-prefix";
      readonly dir: string;
      readonly prefix: string;
    }
  // Test files anywhere: __tests__/ dir OR *.test.ts(x) OR *.spec.ts(x).
  | { readonly kind: "test-file" }
  // Config files by basename glob at repo root (vitest.config.*, eslint.config.*).
  | { readonly kind: "config-file"; readonly basenames: readonly string[] };

export interface PathDomainRule {
  readonly match: Matcher;
  readonly domains: readonly RulesDomain[];
  /** routing-only labels added on top of `domains` for codify Step 1. */
  readonly routingLabels?: readonly RoutingOnlyLabel[];
  /** Human-readable description rendered into the Copilot doc table. */
  readonly description: string;
}

/** The 14 rules-domains, each with a docs/rules/<domain>.md file. */
export const RULES_DOMAINS = [
  "accessibility",
  "ai-prompting",
  "api",
  "architecture",
  "client-state",
  "database",
  "design-system",
  "harness",
  "hooks",
  "performance",
  "react-native",
  "security",
  "testing",
  "typescript",
] as const satisfies readonly RulesDomain[];

// 18 LLM-touching service basenames (under server/services/) that import an LLM
// client. Empirically derived via:
//   grep -l "openai\|OpenAI\|gpt-\|completions\|anthropic" server/services/*.ts | grep -v __tests__
// A drift-detection test (scripts/lib/__tests__/path-domains.test.ts) re-runs
// the grep and fails if a new LLM-touching service is added without being listed.
export const LLM_TOUCHING_SERVICES: ReadonlySet<string> = new Set([
  "canonical-enrichment.ts",
  "coach-pro-chat.ts",
  "coach-prompt.ts",
  "coach-tools.ts",
  "cookbook-cover.ts",
  "cooking-session.ts",
  "food-nlp.ts",
  "front-label-analysis.ts",
  "image-art-direction.ts",
  "ingredient-substitution.ts",
  "meal-suggestions.ts",
  "menu-analysis.ts",
  "notebook-extraction.ts",
  "nutrition-coach.ts",
  "pantry-meal-plan.ts",
  "photo-analysis.ts",
  "realtime-voice-test.ts",
  "receipt-analysis.ts",
  "recipe-chat.ts",
  "recipe-generation.ts",
  "suggestion-generation.ts",
  "voice-transcription.ts",
]);

// The reconciled superset rule table. Order is preserved for deterministic doc
// rendering. `domains` are rules-domains (rendered into the doc + shell);
// `routingLabels` (e.g. camera) surface only via routingLabelsForPath.
export const PATH_TO_DOMAINS: readonly PathDomainRule[] = [
  {
    match: { kind: "recursive-dir", dir: "server/routes" },
    domains: ["api", "security", "architecture"],
    description: "`server/routes/**` (non-auth blocked separately)",
  },
  {
    match: { kind: "recursive-dir", dir: "server/storage" },
    domains: ["database", "security", "architecture"],
    description: "`server/storage/**` (non-auth blocked separately)",
  },
  {
    match: { kind: "exact-file", path: "shared/schema.ts" },
    domains: ["database", "security", "architecture"],
    description: "`shared/schema.ts`",
  },
  // --- shared/** non-schema subsurfaces (human decision — see
  // todos/archive/P3-2026-08-11-unrouted-surfaces-domain-map-decision.md). Two-segment dir is
  // REQUIRED, not stylistic: a bare `shared` rule would also swallow shared/schema.ts (already
  // routed above) and shared/schemas/** (deliberately out of scope). typescript is included
  // alongside architecture because these rules are non-empty/non-harness, which suppresses the
  // hook's .ts fallback (inject-patterns.sh) — dropping typescript would silently orphan docs
  // whose only routable tag is typescript, e.g. type-only-import-breaks-schema-cycle-2026-05-17.md
  // and jwt-types-shared-pulls-jsonwebtoken-bundle-2026-05-13.md — same rationale as client/lib/**.
  {
    match: { kind: "recursive-dir", dir: "shared/constants" },
    domains: ["architecture", "typescript"],
    description: "`shared/constants/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "shared/types" },
    domains: ["architecture", "typescript"],
    description: "`shared/types/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "shared/lib" },
    domains: ["architecture", "typescript"],
    description: "`shared/lib/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "migrations" },
    domains: ["database", "security", "architecture"],
    description: "`migrations/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "server/middleware" },
    domains: ["security", "api"],
    description: "`server/middleware/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "server/services" },
    domains: ["architecture"],
    description: "`server/services/**` (base — architecture only)",
  },
  // server/lib/** (human decision — mirrors server/routes/**'s domain set above: security is
  // the single most-repeated tag across the corpus anchored here — CORS, upload MIME
  // validation, PII redaction, prompt-injection sanitization). typescript is appended for the
  // same fallback-suppression reason as the shared/** rules above — without it,
  // jwt-types-shared-pulls-jsonwebtoken-bundle-2026-05-13.md (tags: typescript only; both its
  // anchors, shared/types/** and server/lib/**, are routed in this same change) would be
  // reachable from NO path at all.
  {
    match: { kind: "recursive-dir", dir: "server/lib" },
    domains: ["api", "security", "architecture", "typescript"],
    description: "`server/lib/**`",
  },
  // server/index.ts + server/utils/** (2026-10-24): the Express entry and its utils matched no
  // rule, so the docs anchored there (5xx messages, process handlers, graceful shutdown, log
  // exclusions, profile hash) could not be delivered for any edit. Same set as server/lib/**.
  {
    match: { kind: "exact-file", path: "server/index.ts" },
    domains: ["api", "security", "architecture", "typescript"],
    description: "`server/index.ts`",
  },
  {
    match: { kind: "recursive-dir", dir: "server/utils" },
    domains: ["api", "security", "architecture", "typescript"],
    description: "`server/utils/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/screens" },
    domains: ["react-native", "design-system", "accessibility"],
    description: "`client/screens/**`",
  },
  {
    match: { kind: "file-prefix", dir: "client/screens", prefix: "Scan" },
    // Routing-only: the parent `client/screens/**` rule already supplies the
    // rules-domains. Empty domains keeps this row out of the generated doc/shell;
    // it contributes only the `camera` routing label (via routingLabelsForPath).
    domains: [],
    routingLabels: ["camera"],
    description: "`client/screens/Scan*`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/components" },
    domains: ["react-native", "design-system", "accessibility", "performance"],
    description: "`client/components/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/camera" },
    // Baseline: root files, types/, utils/ — no parent rule to borrow
    // rules-domains from, so this carries its own domains alongside the label.
    domains: ["react-native"],
    routingLabels: ["camera"],
    description: "`client/camera/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/camera/components" },
    domains: ["react-native", "design-system", "accessibility", "performance"], // mirrors client/components/**
    description: "`client/camera/components/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/camera/hooks" },
    domains: ["hooks", "client-state", "react-native", "accessibility"], // mirrors client/hooks/**
    description: "`client/camera/hooks/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/camera/reducers" },
    domains: ["client-state"], // mirrors client/context/**
    description: "`client/camera/reducers/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/navigation" },
    domains: ["react-native", "accessibility"],
    description: "`client/navigation/**`",
  },
  {
    // D6: union of all sources — keeps the shell's react-native + accessibility.
    match: { kind: "recursive-dir", dir: "client/hooks" },
    domains: ["hooks", "client-state", "react-native", "accessibility"],
    description: "`client/hooks/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/context" },
    domains: ["client-state"],
    description: "`client/context/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "client/lib" },
    domains: ["typescript", "client-state"],
    description: "`client/lib/**`",
  },
  {
    match: { kind: "exact-file", path: "client/constants/theme.ts" },
    domains: ["design-system"],
    description: "`client/constants/theme.ts`",
  },
  {
    match: { kind: "exact-file", path: "design_guidelines.md" },
    domains: ["design-system"],
    description: "`design_guidelines.md`",
  },
  {
    match: { kind: "recursive-dir", dir: "evals" },
    domains: ["ai-prompting", "testing"],
    description: "`evals/**`",
  },
  {
    // Maestro E2E flows/helpers. Without this route, e2e/** matched NO domain,
    // so solutions with `applies_to: ["e2e/**"]` (the 2026-08-30 Maestro set)
    // were unreachable exactly where they apply.
    match: { kind: "recursive-dir", dir: "e2e" },
    domains: ["testing"],
    description: "`e2e/**`",
  },
  {
    match: { kind: "test-file" },
    domains: ["testing"],
    description: "`__tests__/**`, `*.test.ts(x)`, `*.spec.ts(x)`",
  },
  {
    match: { kind: "recursive-dir", dir: ".github/workflows" },
    domains: ["architecture", "testing"],
    description: "`.github/workflows/**`",
  },
  {
    match: {
      kind: "config-file",
      basenames: [
        "vitest.config",
        "vitest.mutation.config",
        "vitest.integration.config",
        "eslint.config",
      ],
    },
    domains: ["testing", "typescript"],
    description:
      "`vitest.config.*`, `vitest.mutation.config.*`, `vitest.integration.config.*`, `eslint.config.*`",
  },
  {
    // Package manifests (human decision — matches PR #801's existing "architecture for
    // dependency/deployment docs" tag choice). config-file is root-anchored (`^...$`) —
    // deliberately chosen over exact-file, whose `(^|/)` form would also match every nested
    // package.json under node_modules/**. Like every config-file rule, this matches ANY
    // extension on the basename (e.g. a hypothetical root `package.lock` or `app.config.js`
    // would also match). Accepted asymmetry, permanently decided: config-file's generated bash
    // form is NOT root-anchored the same way (its `*/${b}.*` variant matches at any depth), so a
    // nested `some/dir/package.json` routes via the shell/hook path but not via
    // rulesDomainsForPath — benign over-match noise in the shell direction only, not a
    // missed-injection bug. Root-anchoring the bash form and relaxing the TS regex were both
    // considered and declined in favor of documenting the divergence (see
    // docs/solutions/code-quality/parity-test-comment-only-exclusion-is-unenforced-2026-08-28.md).
    match: {
      kind: "config-file",
      basenames: ["package", "package-lock", "app"],
    },
    domains: ["architecture"],
    description:
      "`package.*`, `package-lock.*`, `app.*` at repo root (any extension)",
  },
  // --- harness: the repo's own tooling ---------------------------------------
  // NEVER collapse these into one `{ kind: "recursive-dir", dir: ".claude" }` rule. Worktrees
  // live at .claude/worktrees/<name>/, and routing matches FILE PATHS, not tracked files — so a
  // bare `.claude` rule would tag every file in every worktree with `harness` on top of its real
  // domains, pushing those past DOMAIN_BUDGET into deferral. The regression is silent: nothing
  // errors, a concurrent agent's context just quietly degrades. Guarded by the
  // "a worktree app file ... never gets harness" case in path-domains.test.ts.
  {
    match: { kind: "recursive-dir", dir: ".claude/hooks" },
    domains: ["harness"],
    description: "`.claude/hooks/**`",
  },
  {
    match: { kind: "recursive-dir", dir: ".claude/skills" },
    domains: ["harness"],
    description: "`.claude/skills/**`",
  },
  {
    match: { kind: "recursive-dir", dir: ".claude/agents" },
    domains: ["harness"],
    description: "`.claude/agents/**`",
  },
  {
    match: { kind: "exact-file", path: ".claude/settings.json" },
    domains: ["harness"],
    description: "`.claude/settings.json`",
  },
  {
    // `recursive-dir` cannot be root-anchored (FILE_PATH may be absolute), so this necessarily
    // matches ANY directory named `scripts` — including server/scripts/** and, harmlessly,
    // node_modules/**/scripts/**. Accepted and stated in the description, which renders into
    // the generated Copilot table.
    match: { kind: "recursive-dir", dir: "scripts" },
    domains: ["harness"],
    description:
      "`scripts/**` (any directory named `scripts`, incl. `server/scripts/**`)",
  },
  {
    // Repo's own ESLint tooling — same reasoning as the scripts/** rule above (folded in from
    // the todo's 2026-08-15 addendum; a default carried forward, not separately re-confirmed).
    match: { kind: "recursive-dir", dir: "eslint-plugin-ocrecipes" },
    domains: ["harness"],
    description: "`eslint-plugin-ocrecipes/**`",
  },
  {
    // .husky/** holds the real commit/push gate (pre-commit, pre-push, post-checkout — ~100
    // lines of bash). Five solutions in the corpus already declare `.husky/**` in their
    // applies_to, so the corpus expects this routing to exist; without the rule those globs are
    // inert and editing a git hook injects nothing at all.
    match: { kind: "recursive-dir", dir: ".husky" },
    domains: ["harness"],
    description: "`.husky/**`",
  },
  {
    // The knowledge base itself. Several corpus solutions declare docs/solutions/** or
    // docs/rules/** in applies_to (frontmatter format, tag routing, merge-metadata rules),
    // but with no routing rule those globs were structurally inert — editing a corpus doc
    // injected nothing at all, including the very lessons about maintaining the corpus
    // (PR #798 review finding). Deliberately NOT covering todos/**, docs/research/**, or
    // docs/superpowers/specs/** — todo edits are constant enough that harness injection
    // there is noise, and the latter two are gitignored planning scratch. Like the
    // `scripts` rule above, these also match node_modules/**/docs/rules/** etc. —
    // harmless, the same accepted over-match class.
    match: { kind: "recursive-dir", dir: "docs/solutions" },
    domains: ["harness"],
    description: "`docs/solutions/**`",
  },
  {
    match: { kind: "recursive-dir", dir: "docs/rules" },
    domains: ["harness"],
    description: "`docs/rules/**`",
  },
  // --- ios native build ---
  // Decision recorded 2026-08-13 (human call, in-session): ios/** routes to the existing
  // react-native domain rather than a new domain label — see
  // todos/archive/P3-2026-07-26-ios-path-domain-mapping-gap-and-doc-nits.md. `recursive-dir`
  // is the only Matcher kind that can express this (no kind can target `*.podspec` /
  // `**/*.pbxproj` specifically), so `(^|/)ios/` is the compiled form: it matches ANY
  // directory literally named `ios`, including `node_modules/**/ios/**` — the same accepted
  // over-match class already documented on the `scripts`/`docs/solutions` rules above. That
  // also means unrelated native edits (asset catalogs, Info.plist) inject the iOS corpus as
  // noise; weighed and ACCEPTED in favour of one simple rule rather than scoping to a
  // narrower matcher this vocabulary can't express.
  {
    match: { kind: "recursive-dir", dir: "ios" },
    domains: ["react-native"],
    description:
      "`ios/**` (any directory named `ios`, incl. `node_modules/**/ios/**`)",
  },
  // --- android native build ---
  // Decision recorded (human call): android/** routes to react-native, same pattern/tradeoff as
  // the ios/** rule above — recursive-dir is the only Matcher kind available, so `(^|/)android/`
  // matches ANY directory literally named `android`, including `node_modules/**/android/**`.
  // Unlike ios/**, no .ts/.tsx file is realistically anchored here (android-anchored docs'
  // applies_to are gradle/xml/glob), so there is no typescript-fallback-suppression risk to
  // offset — domains stay react-native only, mirroring ios/**.
  {
    match: { kind: "recursive-dir", dir: "android" },
    domains: ["react-native"],
    description:
      "`android/**` (any directory named `android`, incl. `node_modules/**/android/**`)",
  },
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// recursive-dir rules whose historical TS form was an anchored direct-child
// pattern (`^server/routes/[^/]+\.ts$`). They must keep EXCLUDING __tests__
// subdirectory files in TS so a test file under them maps to ["testing"] only.
// The generated shell does NOT exclude (it already matched descendants) — this
// asymmetry is intentional and pinned by the parity test.
const TS_TEST_EXCLUDING_DIRS: ReadonlySet<string> = new Set([
  "server/routes",
  "server/storage",
]);

/** Compile a matcher to the RegExp used for TS path matching. */
export function compileToRegExp(m: Matcher): RegExp {
  switch (m.kind) {
    case "recursive-dir": {
      const dir = escapeRe(m.dir);
      if (TS_TEST_EXCLUDING_DIRS.has(m.dir)) {
        // Match the dir prefix, but not when a __tests__/ segment follows.
        return new RegExp(`(^|/)${dir}/(?!.*__tests__/)`);
      }
      return new RegExp(`(^|/)${dir}/`);
    }
    case "exact-file":
      return new RegExp(`(^|/)${escapeRe(m.path)}$`);
    case "file-prefix":
      return new RegExp(`(^|/)${escapeRe(m.dir)}/${escapeRe(m.prefix)}[^/]*$`);
    case "test-file":
      return /\/__tests__\/|\.test\.tsx?$|\.spec\.tsx?$/;
    case "config-file":
      return new RegExp(
        `^(${m.basenames.map((b) => `${escapeRe(b)}\\.[^/]+`).join("|")})$`,
      );
  }
}

// Compile a matcher to the bash `[[ "$f" == GLOB ]]` condition strings used by
// the generated domain-map.sh. Two forms per matcher — an absolute glob (leading
// wildcard + slash) and a relative glob — so callers with either path form match
// without normalising first. (Line comments here on purpose: a literal `*` `/`
// pair inside a block comment would close it prematurely.)
export function compileToBashConditions(m: Matcher): string[] {
  switch (m.kind) {
    case "recursive-dir":
      return [`*/${m.dir}/*`, `${m.dir}/*`];
    case "exact-file":
      return [`*/${m.path}`, m.path];
    case "file-prefix":
      return [`*/${m.dir}/${m.prefix}*`, `${m.dir}/${m.prefix}*`];
    case "test-file":
      return [
        "*/__tests__/*",
        "__tests__/*",
        "*.test.ts",
        "*.test.tsx",
        "*.spec.ts",
        "*.spec.tsx",
      ];
    case "config-file":
      return m.basenames.flatMap((b) => [`*/${b}.*`, `${b}.*`]);
  }
}

/**
 * Rules-domains for a path: the union of `rule.domains` across matching rules,
 * plus the ai-prompting special case for LLM-touching services. NEVER includes
 * routing-only labels (camera). Consumed by the Copilot doc, the generated
 * shell, and spec-review.
 */
export function rulesDomainsForPath(filePath: string): RulesDomain[] {
  const matched = new Set<RulesDomain>();
  for (const rule of PATH_TO_DOMAINS) {
    if (compileToRegExp(rule.match).test(filePath)) {
      for (const d of rule.domains) matched.add(d);
    }
  }
  if (filePath.startsWith("server/services/")) {
    const basename = filePath.slice("server/services/".length);
    if (!basename.includes("/") && LLM_TOUCHING_SERVICES.has(basename)) {
      matched.add("ai-prompting");
    }
  }
  return [...matched];
}

/**
 * Routing labels for a path: rules-domains PLUS any routing-only labels (camera)
 * from matching rules. Consumed by codify Step 1 for specialist-agent routing.
 */
export function routingLabelsForPath(filePath: string): RoutingLabel[] {
  const matched = new Set<RoutingLabel>(rulesDomainsForPath(filePath));
  for (const rule of PATH_TO_DOMAINS) {
    if (!rule.routingLabels) continue;
    if (compileToRegExp(rule.match).test(filePath)) {
      for (const r of rule.routingLabels) matched.add(r);
    }
  }
  return [...matched];
}

/**
 * CLI: print the sorted, comma-joined union of domains across the given file
 * paths. `--routing` switches from rules-domains to routing labels (adds camera).
 * `--typescript-crosscut` additionally adds `typescript` for any `.ts`/`.tsx`
 * input file, on top of whatever `--routing` (or its absence) already produces —
 * this is the cross-cutting "any TS file touches the typescript domain" policy,
 * opt-in so the two generated artifacts (which import `PATH_TO_DOMAINS` directly,
 * never through this CLI) and spec-review (which never passes the flag) are
 * unaffected. Consumed by .claude/skills/codify (--routing --typescript-crosscut),
 * .claude/agents/todo-executor.md Step 3b (--typescript-crosscut), and spec-review
 * (no flags). `write` is injectable for testing; defaults to stdout.
 */
export function runCli(
  argv: readonly string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
): number {
  const routing = argv.includes("--routing");
  const typescriptCrosscut = argv.includes("--typescript-crosscut");
  const files = argv.filter((a) => !a.startsWith("--"));
  const union = new Set<string>();
  for (const f of files) {
    const labels = routing ? routingLabelsForPath(f) : rulesDomainsForPath(f);
    for (const l of labels) union.add(l);
    if (typescriptCrosscut && /\.tsx?$/.test(f)) union.add("typescript");
  }
  const sorted = [...union].sort();
  if (sorted.length > 0) write(sorted.join(", "));
  return 0;
}

// Direct-invocation guard (matches the repo idiom in build-copilot-instructions.ts).
if (process.argv[1]?.endsWith("path-domains.ts")) {
  process.exitCode = runCli(process.argv.slice(2));
}
