// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const eslintPluginPrettierRecommended = require("eslint-plugin-prettier/recommended");
const ocrecipesPlugin = require("./eslint-plugin-ocrecipes");
const tanstackQueryPlugin = require("@tanstack/eslint-plugin-query");
const tseslint = require("typescript-eslint");
const path = require("path");

// typescript-eslint 8.72.1+ builds one Program per tsconfig in single-run mode
// (upstream PR 12988). With projectService on, that runs a full type-aware
// lint out of heap (about 4 GB) in CI and on a laptop. Single-run is inferred
// from CI=true or an `eslint` binary run, so turn it off here, where every run
// reads it, unless the caller set it. Upstream report:
// https://github.com/typescript-eslint/typescript-eslint/issues/13109 (open on
// 2026-12-03). Remove this line once a release that fixes it is installed.
process.env.TSESTREE_SINGLE_RUN ??= "false";

// eslint-plugin-react-hooks 7 (from eslint-config-expo 56) puts the React
// Compiler rules in its recommended set, which expoConfig spreads in. They
// flagged ~100 existing call sites at the SDK 56 upgrade; the ones adopted
// since, one by one, with their sites fixed, are globals, immutability,
// preserve-manual-memoization, refs and set-state-in-effect. Those plus the two
// pre-compiler hooks rules are on. Every other rule in that set
// (static-components, use-memo, purity, set-state-in-render, error-boundaries,
// incompatible-library, unsupported-syntax, config, gating, and any a plugin
// upgrade adds) is turned off below until it is adopted here.
// The plugin is read from expoConfig, which owns that dependency.
const KEPT_REACT_HOOKS_RULES = new Set([
  "react-hooks/rules-of-hooks",
  "react-hooks/exhaustive-deps",
  "react-hooks/globals",
  "react-hooks/immutability",
  "react-hooks/preserve-manual-memoization",
  "react-hooks/refs",
  "react-hooks/set-state-in-effect",
]);
const reactHooksPlugin = expoConfig.find((c) => c.plugins?.["react-hooks"])
  .plugins["react-hooks"];
const reactCompilerRulesOff = Object.fromEntries(
  Object.keys(reactHooksPlugin.configs.recommended.rules)
    .filter((name) => !KEPT_REACT_HOOKS_RULES.has(name))
    .map((name) => [name, "off"]),
);

module.exports = defineConfig([
  expoConfig,
  { rules: reactCompilerRulesOff },
  eslintPluginPrettierRecommended,
  {
    // Global ignores (this object has no other key). ESLint never reads .gitignore, so the
    // gitignored, local-only AI-workflow scratch dirs under docs/ must be listed here, or a
    // stray .ts/.tsx/.cjs left in one fails `npm run lint`. Keep in sync with the `exclude`
    // lists in tsconfig.json / tsconfig.check.json: a .ts file that tsconfig excludes but
    // ESLint still reaches fails the type-aware block with a "not found by the project
    // service" parse error rather than being skipped.
    ignores: [
      "dist/*",
      "server_dist/*",
      ".claude/worktrees/**",
      ".worktrees/**",
      ".superpowers/**",
      ".stryker-tmp/**",
      "docs/audits/**",
      "docs/superpowers/**",
      "docs/research/**",
      // Railway IaC, evaluated by the Railway CLI. tsc's `**` glob skips dot-dirs, so
      // the type-aware block would hit the same "not found by the project service" error.
      ".railway/**",
      // Claude Code mods: TypeScript the Claude Code engine loads, typed by its own
      // "claude-code" module (no npm package). Checked by `claude plugin validate`/`test`.
      ".claude/mods/**",
      // The web app (Astro) is its own project with its own tsconfig; `astro check`
      // covers it. Linting it here would hit the "not found by the project service" error.
      "web/**",
    ],
  },
  {
    // Native RN packages resolved at link time (not by Node) produce false-positive
    // import/no-unresolved errors even when TypeScript resolves them correctly.
    // Add packages here only when they have valid TS types but non-standard entry points.
    rules: {
      "import/no-unresolved": [
        "error",
        {
          ignore: [
            "react-native-vision-camera-ocr-plus",
            "@sentry/react-native",
            "@modelcontextprotocol/sdk",
          ],
        },
      ],
    },
  },
  {
    // eslint-config-expo's TS block (node_modules/eslint-config-expo/flat/utils/typescript.js)
    // only assigns the TS parser to **/*.ts, **/*.tsx, **/*.d.ts — a bare ".mts" file (the
    // native-ESM vitest config files) gets no parser at all and is silently skipped ("File
    // ignored because no matching configuration was supplied"). This block mirrors just the
    // parser/plugin assignment (not the full expo TS ruleset) so .mts files parse and get
    // basic unused-vars coverage; the type-aware async rules below add real @typescript-eslint
    // coverage for it. See docs/solutions — Vite 8.3 native-config-loader migration.
    files: ["**/*.mts"],
    languageOptions: {
      parser: tseslint.parser,
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "no-undef": "off",
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          vars: "all",
          args: "none",
          ignoreRestSiblings: true,
          caughtErrors: "all",
        },
      ],
    },
  },
  {
    files: ["server/**/*.ts"],
    rules: {
      "no-console": "error",
      // `toLocalDateString` reads the HOST's timezone. On Railway that is UTC,
      // never the requesting user's — so on the server it silently answers a
      // different question than it does on a device. Its doc comment says so,
      // but the bug class it was introduced to fix (2026-08-31) is precisely a
      // date helper whose basis is invisible at the call site, so the
      // constraint is enforced here rather than merely stated.
      //
      // The glob assumes server code imports via the `@shared/` alias in `.ts`
      // files. Verified as of 2026-08-31 that nothing evades it: `server/` has
      // no `.tsx` files, no relative `../shared/` imports, and nothing in
      // `shared/` re-exports `toLocalDateString`. Widen this if any of those
      // three stop being true.
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@shared/lib/date",
              importNames: ["toLocalDateString"],
              message:
                "toLocalDateString is device-local; on the server that is the host's zone, not the user's. Derive the user's civil date from parseTimezone(req.headers['x-timezone']) with the helpers in server/storage/helpers.ts.",
            },
          ],
        },
      ],
    },
  },
  {
    // Hermes (the app's JS engine) has no global `crypto`. A bare
    // `crypto.randomUUID()` in client code passes every Vitest test (Node has
    // it) and throws on device: it broke every coach stream from 2026-05-04 and
    // every offline-queue enqueue from 2026-06-12, until 2026-09-25. Tests are
    // excluded because they stub the global on purpose to model Hermes.
    files: ["client/**/*.{ts,tsx}"],
    ignores: ["**/__tests__/**", "**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "crypto",
          message:
            "Hermes has no global `crypto` — this throws on device while passing in Vitest. Use randomUuidV4() from @/lib/uuid.",
        },
      ],
      // Same shape of trap: removed from React Native 0.85, still present in
      // the RN the tests run against.
      "no-restricted-properties": [
        "error",
        {
          object: "StyleSheet",
          property: "absoluteFillObject",
          message:
            "Removed in React Native 0.85. Use AbsoluteFill from @/constants/theme.",
        },
      ],
    },
  },
  {
    // Every text-entry surface renders through a shared primitive that carries
    // the focus feedback (TextInput, FocusTextInput, FocusBottomSheetTextInput).
    // A bare react-native / gorhom / gesture-handler input shows only a cursor
    // on tap. `import type` / inline `type` specifiers stay legal (refs).
    // The same block also bans InteractionManager (removed in React Native
    // 0.87): one rule per file set, because a second block would replace it.
    files: ["client/**/*.{ts,tsx}"],
    ignores: [
      "**/__tests__/**",
      "**/*.test.{ts,tsx}",
      "client/components/TextInput.tsx",
      "client/components/FocusTextInput.tsx",
      "client/components/FocusBottomSheetTextInput.tsx",
    ],
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "react-native",
              importNames: ["TextInput"],
              allowTypeImports: true,
              message:
                "Use FocusTextInput (drop-in) or TextInput (boxed) from @/components — a bare react-native TextInput gives no focus feedback.",
            },
            {
              name: "@gorhom/bottom-sheet",
              importNames: ["BottomSheetTextInput"],
              allowTypeImports: true,
              message:
                "Use FocusBottomSheetTextInput from @/components/FocusBottomSheetTextInput — it wraps BottomSheetTextInput with the shared focus feedback.",
            },
            {
              name: "react-native-gesture-handler",
              importNames: ["TextInput"],
              allowTypeImports: true,
              message:
                "Use FocusTextInput or FocusBottomSheetTextInput from @/components.",
            },
            {
              name: "react-native",
              importNames: ["InteractionManager"],
              message:
                "InteractionManager is removed in React Native 0.87. Use runAfterTransition from @/lib/run-after-transition.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAsExpression > TSNeverKeyword",
          message:
            "Do not use 'as never' in tests. Use typed mock factories from server/__tests__/factories instead.",
        },
      ],
    },
  },
  {
    files: ["server/routes/**/*.ts"],
    plugins: {
      ocrecipes: ocrecipesPlugin,
    },
    rules: {
      "ocrecipes/no-bare-error-response": "error",
      "ocrecipes/no-parseint-req": "error",
      "ocrecipes/no-as-string-req": "error",
    },
  },
  {
    files: ["server/**/*.ts"],
    plugins: { ocrecipes: ocrecipesPlugin },
    rules: { "ocrecipes/no-direct-chat-completions": "error" },
  },
  // Type-aware async-safety rules. Omitted when ESLINT_NO_TYPE_AWARE is set
  // (pre-commit), so commits stay fast. CI runs npm run lint without the flag.
  ...(process.env.ESLINT_NO_TYPE_AWARE
    ? []
    : [
        {
          files: ["**/*.{ts,tsx,mts}"],
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
              projectService: true,
              tsconfigRootDir: path.resolve("."),
            },
          },
          plugins: { "@typescript-eslint": tseslint.plugin },
          rules: {
            "@typescript-eslint/no-floating-promises": "error",
            "@typescript-eslint/no-misused-promises": [
              "error",
              { checksVoidReturn: { attributes: false } },
            ],
            "@typescript-eslint/await-thenable": "error",
            "@typescript-eslint/require-await": "error",
            "@typescript-eslint/no-implied-eval": "error",
            "@typescript-eslint/prefer-promise-reject-errors": "error",
          },
        },
      ]),
  ...(process.env.ESLINT_NO_TYPE_AWARE
    ? []
    : [
        {
          files: ["**/*.test.{ts,tsx}"],
          rules: { "@typescript-eslint/require-await": "off" },
        },
      ]),
  {
    files: ["client/**/*.{ts,tsx}"],
    plugins: {
      ocrecipes: ocrecipesPlugin,
    },
    rules: {
      "ocrecipes/no-error-message-in-ui": "error",
      "ocrecipes/no-dead-apiRequest-guard": "error",
      "ocrecipes/no-shadowed-route-paramlist": "error",
      "ocrecipes/no-fontweight-without-fontfamily": "error",
    },
  },
  {
    // TanStack Query rules, adopted by name like the react-hooks set above, so
    // a plugin upgrade cannot switch a new rule on unreviewed. These are the
    // plugin's flat/recommended rules (no-rest-destructuring raised from warn
    // to error); every site they flagged was fixed when they were adopted
    // (2026-11-09). no-unstable-deps is the one docs/rules/hooks.md states:
    // a useQuery/useMutation result in a hook deps array is a new object every
    // render. prefer-query-options is not adopted: 136 hits in 49 files, a
    // style migration (queryOptions() factories), not a defect.
    files: ["client/**/*.{ts,tsx}"],
    plugins: { "@tanstack/query": tanstackQueryPlugin },
    rules: {
      "@tanstack/query/exhaustive-deps": "error",
      "@tanstack/query/no-rest-destructuring": "error",
      "@tanstack/query/stable-query-client": "error",
      "@tanstack/query/no-unstable-deps": "error",
      "@tanstack/query/infinite-query-property-order": "error",
      "@tanstack/query/no-void-query-fn": "error",
      "@tanstack/query/mutation-property-order": "error",
    },
  },
  {
    files: ["client/**/*.test.{ts,tsx}"],
    rules: {
      "ocrecipes/no-dead-apiRequest-guard": "off",
      "ocrecipes/no-error-message-in-ui": "off",
    },
  },
]);
