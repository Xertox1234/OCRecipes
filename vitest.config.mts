import { defineConfig } from "vitest/config";
import path from "path";
import os from "node:os";
import { FlakeLedgerReporter } from "./scripts/pg-lab/vitest-flake-reporter.mts";

// Tests must never transform under production conditions. A shell-exported
// NODE_ENV=production flips vite's resolve conditions for the jsdom module
// graph: node builtins get externalized "for browser compatibility" (collection
// crashes with `No such built-in module: node:`) and react resolves to its
// production build (`React.act is not a function`). CI never sets NODE_ENV, so
// this only defends local shells; normalize to vitest's own default. See
// docs/solutions/runtime-errors/shell-node-env-production-breaks-vitest-jsdom-2026-07-17.md
if (process.env.NODE_ENV === "production") {
  process.env.NODE_ENV = "test";
}

export default defineConfig({
  // Vite 8 transforms with oxc; an `esbuild` block here is ignored (Vitest 5
  // warns about it on every run).
  oxc: {
    jsx: { runtime: "automatic", importSource: "react" },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: [
      "node_modules",
      "server_dist",
      ".expo",
      ".claude/worktrees",
      // Mod tests run under `claude plugin test`, not Vitest.
      ".claude/mods",
      ".worktrees",
      // Stryker copies the project into .stryker-tmp/sandbox-*; without this, a
      // local `test:run` after `test:mutation` discovers the copied *.test.ts and
      // spuriously fails. Gitignored, so CI is unaffected.
      ".stryker-tmp",
      // Gitignored, local-only scratch dirs (never on CI): a stray *.test.ts
      // left in one must not run locally.
      "docs/audits",
      "docs/superpowers",
      "docs/research",
      ".superpowers",
      // The web app is its own project; its build check runs in the Web job.
      "web",
    ],
    coverage: {
      provider: "v8",
      // `include` makes coverage count source files no test imports as 0% so the
      // headline is honest (without it, untested files vanish from the
      // denominator and inflate the number). In Vitest 4 `coverage.all` was
      // removed — defining `include` is now the supported way to pull in
      // uncovered files. The glob keeps instrumentation scoped to app source;
      // configs, mocks, and type-only files stay out.
      include: ["client/**/*.{ts,tsx}", "server/**/*.ts", "shared/**/*.ts"],
      reporter: ["text", "text-summary", "json", "html"],
      exclude: [
        "node_modules",
        "server_dist",
        "**/*.test.ts",
        "**/*.test.tsx",
        "test/mocks/**",
        "test/setup.ts",
        "test/global-teardown.ts",
        // Operational CLI scripts (backfills, seeds, migrations) — run by hand,
        // not part of app runtime; excluded so they don't skew the floor.
        "server/scripts/**",
      ],
      // Hard floor — set below current measured baseline (as of 2026-05-23,
      // with the `include` glob above so untested files count as 0%:
      // lines 53.05%, statements 52.66%, functions 46.66%, branches 44.24%)
      // to leave room for normal variance. Ratchet up over time;
      // see docs/legacy-patterns/testing.md → "Coverage Threshold Ratcheting".
      thresholds: {
        // autoUpdate must stay false — never let CI rewrite this config.
        // Set in config (not CLI) so it cannot be parsed as the truthy string "false".
        autoUpdate: false,
        lines: 49,
        functions: 42,
        statements: 48,
        branches: 40,
      },
    },
    pool: "forks",
    // Locally, cap workers below the core count so they keep CPU headroom
    // under machine load — without it, worker starvation makes timing-sensitive
    // DB tests trip testTimeout nondeterministically. CI runs unconstrained:
    // isolated runners don't hit the contention, and a static cap would
    // oversubscribe smaller runners. See docs/legacy-patterns/testing.md.
    maxWorkers: process.env.CI ? undefined : Math.max(1, os.cpus().length - 3),
    testTimeout: 10000,
    // Retry failed tests up to 2x (3 attempts total). The route-test suite has a
    // probabilistic flake under full-suite parallel CPU contention: a rotating ~1
    // test per ~2 runs intermittently times out or returns a wrong status, yet
    // passes on re-run and in isolation (investigation:
    // todos/archive/2026-05-23-test-isolation-401-vs-403-flakiness.md). There is
    // no deterministic root cause to fix. A genuine failure fails all 3 attempts
    // and is still reported; only contention flakes are absorbed.
    retry: 2,
    // Local-only PG Lab flake ledger (todos/archive/P3-2026-07-05-pg-flake-ledger.md) —
    // appends per-test retry/duration data to dev.test_runs in ocrecipes_lab so retry
    // consumption and timing drift become queryable trends (scripts/pg-lab/flake-report.sh).
    // Omitted entirely in CI: CI runners don't run ocrecipes_lab and the ledger is a
    // local-dev signal, not a CI artifact — excluding it here (rather than relying solely
    // on the reporter's own internal CI check) also avoids ever *constructing* (and thus
    // connecting) the reporter in an environment that will never use it. (The static
    // `import` of vitest-flake-reporter.mts above — and its own `import pg from "pg"` — is
    // still evaluated in CI regardless, since ES module imports aren't conditional; only
    // the `new FlakeLedgerReporter()` call is skipped. That's harmless here: `pg` is
    // already a server runtime dependency, and importing it has no side effects.)
    // `"default"` is kept so console output is unchanged from Vitest's built-in reporter.
    reporters: process.env.CI
      ? ["default"]
      : ["default", new FlakeLedgerReporter()],
    // Vitest externalizes node_modules packages and loads them with Node's
    // native loader, so a package's own `import "react-native"` bypasses the
    // `react-native` alias below and lands on the REAL entry, whose Flow
    // `import typeof` syntax throws `SyntaxError: Unexpected token 'typeof'`
    // before any test runs. Inlining makes Vite process the package, so the
    // alias applies — that is what makes the real @react-navigation/native
    // importable here.
    // (bottom-tabs and elements also import react-native but are aliased to
    // stubs below.)
    server: { deps: { inline: [/node_modules\/@react-navigation\//] } },
    setupFiles: ["./test/setup.ts"],
    globalSetup: ["./test/global-teardown.ts"],
  },
  resolve: {
    alias: {
      "@shared": path.resolve(import.meta.dirname, "./shared"),
      "@": path.resolve(import.meta.dirname, "./client"),
      "react-native": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native.ts",
      ),
      "react-native-svg": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-svg.ts",
      ),
      "react-native-reanimated": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-reanimated.ts",
      ),
      // react-native-worklets carries the (still-current) scheduleOnUI/scheduleOnRN
      // APIs that replace reanimated's deprecated runOnUI/runOnJS — same mock file,
      // since it already exports both the old and new names.
      "react-native-worklets": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-reanimated.ts",
      ),
      "react-native-safe-area-context": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-safe-area-context.ts",
      ),
      "react-native-keyboard-controller": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-keyboard-controller.ts",
      ),
      "react-native-screens": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-screens.ts",
      ),
      "react-native-gesture-handler/ReanimatedSwipeable": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-gesture-handler-reanimated-swipeable.ts",
      ),
      "react-native-gesture-handler": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-gesture-handler.ts",
      ),
      "@expo/vector-icons": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-vector-icons.ts",
      ),
      "@react-navigation/elements": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-navigation-elements.ts",
      ),
      // Inlining the real bottom-tabs gets past the react-native bypass above but
      // then fails at import: it dereferences RN's `Easing`, which the
      // DOM-rendering react-native mock doesn't export. HistoryScreen reads its
      // BottomTabBarHeightContext outside any navigator.
      "@react-navigation/bottom-tabs": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-navigation-bottom-tabs.ts",
      ),
      "@gorhom/bottom-sheet": path.resolve(
        import.meta.dirname,
        "./test/mocks/gorhom-bottom-sheet.ts",
      ),
      "expo-haptics": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-haptics.ts",
      ),
      // Native module at import (throws under Node). Reached via
      // @/lib/social-sign-in <- useAuth <- AuthContext.
      "expo-apple-authentication": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-apple-authentication.ts",
      ),
      // Importing the real package loads expo's dev-only async-require setup,
      // whose native `require("./setupFastRefresh")` can't resolve a `.ts`
      // sibling (`Cannot find module './setupFastRefresh'`). Reached via
      // @/lib/push-token-registration <- useAuth <- AuthContext <- PremiumContext.
      "expo-notifications": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-notifications.ts",
      ),
      // The real package loads a native module at import, which throws under
      // Node. Reached via @/lib/token-storage <- useAuth / query-client.
      "expo-secure-store": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-secure-store.ts",
      ),
      "@sentry/react-native": path.resolve(
        import.meta.dirname,
        "./test/mocks/sentry-react-native.ts",
      ),
      // Pure JS but ~500ms to import (OTel tree); _helpers.ts → error-reporter
      // would make every route test pay it. See test/mocks/sentry-node.ts.
      "@sentry/node": path.resolve(
        import.meta.dirname,
        "./test/mocks/sentry-node.ts",
      ),
      "expo-speech-recognition": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-speech-recognition.ts",
      ),
      "expo-blur": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-blur.ts",
      ),
      "expo-linear-gradient": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-linear-gradient.ts",
      ),
      "expo-image": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-image.ts",
      ),
      // Only the /legacy entry: the bare package keeps its per-test mock
      // (test/mocks/expo-file-system.ts). See the mock's header.
      "expo-file-system/legacy": path.resolve(
        import.meta.dirname,
        "./test/mocks/expo-file-system-legacy.ts",
      ),
      "react-native-webview": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-webview.ts",
      ),
      "@react-native-community/netinfo": path.resolve(
        import.meta.dirname,
        "./test/mocks/react-native-community-netinfo.ts",
      ),
      // Expo Modules API package: importing it pulls in expo-modules-core and
      // then raw TypeScript under node_modules (expo/src/Expo.ts), which Vitest
      // cannot type-strip — collection fails before any test runs. Reached
      // transitively via the @/camera barrel. See test/mocks/ header.
      "@infinitered/react-native-mlkit-text-recognition": path.resolve(
        import.meta.dirname,
        "./test/mocks/infinitered-react-native-mlkit-text-recognition.ts",
      ),
    },
  },
});
