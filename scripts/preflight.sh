#!/usr/bin/env bash
# Local pre-push / pre-PR gate. Two modes, plus a scope modifier:
#   scripts/preflight.sh --fast   → fast subset (WIP pushes): tsc + changed-file
#                                   type-aware lint + CI's cheap pattern checks (each gated
#                                   on the paths it covers) + related tests + repo-walk
#                                   guard tests; whole-repo lint/format when their config
#                                   or dependencies change.
#   scripts/preflight.sh          → full CI parity (PR-branch pushes + before gh pr create);
#                                   writes a HEAD-keyed pass-stamp on success.
#   --fast --uncommitted         → scope --fast's changed-file set off the working tree
#                                   vs HEAD instead of committed BASE..HEAD — for
#                                   mid-pipeline verification BEFORE a commit exists yet
#                                   (see .claude/agents/todo-executor.md Step 5a). Writes
#                                   no pass-stamp in this mode: HEAD hasn't received the
#                                   implementation yet, so stamping it would certify the
#                                   wrong commit.
# Thin wrapper over the SAME npm scripts CI runs (no drift). Exit non-zero on any failure.
set -uo pipefail

# Pass-stamp writer — single source of truth shared with the PR-create guard
# (.claude/hooks/pr-preflight-guard.sh) so the writer and reader never drift.
# shellcheck source=scripts/lib/preflight-stamp-path.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/preflight-stamp-path.sh"
MODE="full"
UNCOMMITTED=0
for arg in "$@"; do
  case "$arg" in
    --fast) MODE="fast" ;;
    --uncommitted) UNCOMMITTED=1 ;;
  esac
done

# Run one step. Default: buffer output, print a ▶ breadcrumb then a one-line ✔ on success,
# or ✗ + the full captured output on failure. This keeps the happy path quiet — the script's
# output is read into an agent's context on every push. Escapes:
#   PREFLIGHT_DRY_RUN=1 → echo the command, do not execute (self-tests rely on this exact echo).
#   PREFLIGHT_VERBOSE=1 → stream output live, like the pre-2026-07 behavior.
run() {
  if [ -n "${PREFLIGHT_DRY_RUN:-}" ]; then echo "▶ $*"; return 0; fi
  if [ -n "${PREFLIGHT_VERBOSE:-}" ]; then echo "▶ $*"; "$@"; return $?; fi
  printf '▶ %s…\n' "$*"
  local out rc
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" -eq 0 ]; then
    printf '✔ %s\n' "$*"
  else
    printf '✗ %s\n' "$*"
    printf '%s\n' "$out"
  fi
  return "$rc"
}

if [ "$MODE" = "fast" ]; then
  # Files this branch changed. Two scopes:
  #   default:       vs main (committed range — push gate semantics).
  #   --uncommitted: working tree vs HEAD (mid-pipeline verification BEFORE a commit
  #                  exists — e.g. todo-executor.md Step 5a, which runs before Step 8
  #                  commits the implementation). Comparing against origin/main here
  #                  would see zero changes and silently no-op instead of checking
  #                  anything.
  # NOTE: no `mapfile` — macOS default bash is 3.2, which lacks it. Use a read loop.
  if [ "$UNCOMMITTED" -eq 1 ]; then
    DIFF_BASE_ARGS=(HEAD)
  else
    BASE=$(git merge-base HEAD origin/main 2>/dev/null || git rev-parse HEAD~1 2>/dev/null || git rev-parse HEAD)
    DIFF_BASE_ARGS=("$BASE" HEAD)
  fi
  CHANGED=()
  while IFS= read -r f; do [ -n "$f" ] && CHANGED+=("$f"); done \
    < <(git diff --name-only --diff-filter=ACMR "${DIFF_BASE_ARGS[@]}" -- '*.ts' '*.tsx' '*.mts' 2>/dev/null)
  # --uncommitted also needs wholly untracked files: `git diff HEAD` never reports them
  # (staged or not, they're absent until tracked), so a brand-new file created by a
  # todo-executor implementation step (new test/impl files — this is a TDD-heavy repo)
  # would otherwise be silently invisible to lint/tsc/related-tests scoping. `git diff`
  # and `git ls-files --others` are disjoint by construction (diff never reports
  # untracked, ls-files --others never reports tracked), so no dedup is needed.
  if [ "$UNCOMMITTED" -eq 1 ]; then
    while IFS= read -r f; do [ -n "$f" ] && CHANGED+=("$f"); done \
      < <(git ls-files --others --exclude-standard -- '*.ts' '*.tsx' '*.mts' 2>/dev/null)
  fi

  # Separate probe: hook/husky/scripts shell changes. The CHANGED array above only globs
  # *.ts/*.tsx/*.mts, so an all-.sh push (hooks, husky, or a scripts/*.sh helper like
  # run-hook-tests.sh or lib/preflight-stamp-path.sh — this very gate's own machinery) would
  # otherwise stamp without ever exercising the changed shell logic. Same BASE..HEAD committed
  # range as CHANGED — push-gate semantics, not the staged/working set. Filter is ACDMRT
  # (includes D and T), not CHANGED's ACMR: this array is only ever used as a boolean gate
  # (never passed to eslint/vitest, which can't take a deleted path), so a hook-file DELETION
  # or TYPECHANGE (e.g. swapped for a symlink) must still trip the gate — each is exactly the
  # kind of shell-logic change run-hook-tests.sh should verify. 'scripts/*.sh' is a git
  # pathspec, not a shell glob — git's wildcard matching crosses '/' by default, so it also
  # reaches scripts/lib/*.sh and scripts/pg-lab/**/*.sh, not just scripts/'s top level
  # (verified against commit 1c6c86e4, which only touched scripts/lib/preflight-stamp-path.sh).
  HOOK_CHANGED=()
  while IFS= read -r f; do [ -n "$f" ] && HOOK_CHANGED+=("$f"); done \
    < <(git diff --name-only --diff-filter=ACDMRT "${DIFF_BASE_ARGS[@]}" -- '.claude/hooks/' '.husky/' 'scripts/*.sh' 2>/dev/null)
  # Same untracked-file gap as CHANGED above — disjoint from the git diff results by
  # construction, no dedup needed.
  if [ "$UNCOMMITTED" -eq 1 ]; then
    while IFS= read -r f; do [ -n "$f" ] && HOOK_CHANGED+=("$f"); done \
      < <(git ls-files --others --exclude-standard -- '.claude/hooks/' '.husky/' 'scripts/*.sh' 2>/dev/null)
  fi

  # Every changed path, any type — gates the CI pattern-check twins below. ACMR like CHANGED:
  # each consumer is either a whole-tree check (only needs "did anything here change") or
  # prettier, which can't take a deleted path.
  ALL_CHANGED=()
  while IFS= read -r f; do [ -n "$f" ] && ALL_CHANGED+=("$f"); done \
    < <(git diff --name-only --diff-filter=ACMR "${DIFF_BASE_ARGS[@]}" 2>/dev/null)
  if [ "$UNCOMMITTED" -eq 1 ]; then
    while IFS= read -r f; do [ -n "$f" ] && ALL_CHANGED+=("$f"); done \
      < <(git ls-files --others --exclude-standard 2>/dev/null)
  fi
  # changed_match <case-pattern> [<exclude-pattern>] → 0 if any changed path matches.
  # case's `*` crosses `/`, so client/*.tsx means client/**/*.tsx.
  changed_match() {
    local f
    for f in ${ALL_CHANGED[@]+"${ALL_CHANGED[@]}"}; do
      # shellcheck disable=SC2254 # unquoted on purpose: the argument IS the pattern
      case "$f" in
        $1)
          if [ -n "${2:-}" ]; then case "$f" in $2) continue ;; esac; fi
          return 0 ;;
      esac
    done
    return 1
  }
  # Lines a branch changed in the dependency manifests (diff headers excluded).
  DEP_DIFF=$(git diff "${DIFF_BASE_ARGS[@]}" -- package.json package-lock.json 2>/dev/null | grep -E '^[+-][^+-]' || true)
  # Whole-repo lint when the lint rules themselves may have changed: an eslint dependency
  # bump turns rules on in files nobody touched (#1546: react-hooks 5.2→7.1, 65 files).
  # Limit: this lints with the LOCAL node_modules — a bump not yet installed is not seen.
  LINT_ALL=0
  if changed_match 'eslint.config.*' || changed_match 'eslint-plugin-ocrecipes/*' \
    || grep -qE 'eslint|react-hooks|react-compiler' <<<"$DEP_DIFF"; then
    LINT_ALL=1
  fi
  FORMAT_ALL=0
  if changed_match '.prettierignore' || changed_match '.prettierrc*' || changed_match 'prettier.config.*' \
    || grep -qE 'prettier' <<<"$DEP_DIFF"; then
    FORMAT_ALL=1
  fi

  # Cheap, deterministic, no-DB pattern checks first (fail fast).
  run npm run build:copilot-instructions:check || exit 1

  # Type-aware lint (ESLINT_NO_TYPE_AWARE= enables type-aware, matching CI): changed files
  # only, or CI's whole-repo `npm run lint` (which includes the bailout ratchet) on a trigger.
  if [ "$LINT_ALL" -eq 1 ]; then
    run npm run lint || exit 1
  elif [ "${#CHANGED[@]}" -gt 0 ]; then
    run env ESLINT_NO_TYPE_AWARE= npx eslint "${CHANGED[@]}" || exit 1
  fi

  # CI's pattern checks, each gated on the paths it covers (the lint-staged globs) and run
  # whole-tree exactly as CI invokes them. lint-staged already runs them per commit, but not
  # when husky didn't fire (#1357, #1370: worktree hooksPath) or under --no-verify — this is
  # the last local stop before CI. Each is ~0.1s; the bailout ratchet is ~7s (whole client
  # tree through babel), so it only runs when client source changed.
  if changed_match 'client/*.tsx'; then
    run node scripts/check-accessibility.js || exit 1
    run node scripts/check-hardcoded-colors.js || exit 1
    run node scripts/check-bottomsheet-backhandler.js || exit 1
  fi
  if [ "$LINT_ALL" -eq 0 ] && changed_match 'client/*.ts*' '*__tests__/*'; then
    run node scripts/check-react-compiler-bailouts.js || exit 1
  fi
  if changed_match 'client/components/*__tests__/*.test.tsx'; then
    run node scripts/check-jsdom-pragma.js || exit 1
  fi
  if changed_match 'server/storage/*.ts'; then
    run node scripts/check-idor-storage.js || exit 1
  fi
  if changed_match 'docs/solutions/*.md'; then
    run node scripts/check-solution-frontmatter.js || exit 1
  fi

  # Formatting. Changed TS is already gated by eslint's prettier/prettier rule (error), so
  # only the other check:format types need prettier here; whole-repo when prettier changed.
  if [ "$FORMAT_ALL" -eq 1 ]; then
    run npm run check:format || exit 1
  else
    FORMAT_FILES=()
    for f in ${ALL_CHANGED[@]+"${ALL_CHANGED[@]}"}; do
      case "$f" in *.js|*.css|*.json) FORMAT_FILES+=("$f") ;; esac
    done
    if [ "${#FORMAT_FILES[@]}" -gt 0 ]; then
      run npx prettier --check "${FORMAT_FILES[@]}" || exit 1
    fi
  fi

  # Rules-file size guard on changed rules files. Run STREAMED (not via run(), which is quiet
  # on success) because its sub-cap advisory is the whole point and only matters if a human
  # reads it. The other two venues both swallow it: lint-staged forwards a task's output only
  # when the task FAILS or with verbose:true (neither applies at .husky/pre-commit), and a
  # green CI job is post-push and unopened. This is the last moment the author still has the
  # context to trim. Over-cap is still fatal here — the advisory is the only non-fatal part.
  RULES_CHANGED=()
  while IFS= read -r f; do [ -n "$f" ] && RULES_CHANGED+=("$f"); done \
    < <(git diff --name-only --diff-filter=ACMRT "${DIFF_BASE_ARGS[@]}" -- 'docs/rules/*.md' 2>/dev/null)
  if [ "${#RULES_CHANGED[@]}" -gt 0 ]; then
    node scripts/check-rules-file-size.js "${RULES_CHANGED[@]}" || exit 1
  fi

  # Whole-program type check (cannot be scoped).
  run npm run check:types || exit 1

  # Hook/husky self-tests — the SAME script full-mode preflight and CI call (no drift risk),
  # gated on the probe above so the common TS-only fast path never pays for it. A failure here
  # exits non-zero before the stamp write below, so (unlike the DB-gated related-tests case)
  # no extra tests_skipped-style tracking is needed: there is no "skip for external reason"
  # case for hook tests, only pass or fail.
  # Fast mode only: known laptop-slow timing rows do not block (owner ruling 2026-12-12; see
  # scripts/lib/hook-timing-tolerance.sh). Full mode and CI stay strict.
  if [ "${#HOOK_CHANGED[@]}" -gt 0 ]; then
    run env HOOK_TESTS_TOLERATE_TIMING=1 bash scripts/run-hook-tests.sh || exit 1
  fi

  # Tests that import the changed files. A pass-stamp must certify EXECUTED verification,
  # so we track whether the related-tests step actually ran and refuse to stamp if it was
  # skipped for an unreachable DB (else the PR-guard would trust a stamp over zero tests).
  tests_skipped=0
  if [ "${#CHANGED[@]}" -gt 0 ]; then
    if pg_isready -q 2>/dev/null; then
      run npx vitest related --run "${CHANGED[@]}" || exit 1
      # Repo-walk guard tests read the tree instead of importing a changed file, so
      # `vitest related` never selects them (#1429: contract-coverage guard, CI-only).
      # ~1s. Keep this list in step with any new tree-walking guard test.
      run npx vitest run \
        scripts/__tests__/contract-coverage-guard.test.ts \
        scripts/__tests__/fast-check-property-seed-guard.test.ts \
        scripts/__tests__/worklet-directive-guard.test.ts \
        server/lib/__tests__/bcrypt-hash-facade.test.ts \
        server/routes/__tests__/auth-route-wiring.test.ts \
        server/services/notifications/__tests__/facade-only.test.ts || exit 1
    else
      echo "⚠ Postgres not reachable — related tests SKIPPED; NOT writing a pass-stamp."
      echo "  (lint + tsc passed; PR creation stays blocked until a run that executes tests — or SKIP_PR_PREFLIGHT=1.)"
      tests_skipped=1
    fi
  fi

  echo "✅ preflight:fast passed"

  # Stamp only when verification was complete: tests ran, or none were needed (no changed TS),
  # AND hook tests ran if hook/husky files changed (or none were needed — the guard above
  # already exits before reaching here on a hook-test failure). A push with neither changed TS
  # nor changed hooks (e.g. all-docs) has nothing left for this gate to verify beyond the two
  # DB-free steps above — it still stamps. That's a conscious choice (nothing to verify →
  # nothing withheld), not an oversight; see .claude/hooks/test-preflight-fast-stamp.sh's
  # "docs-only → stamp" case.
  if [ "$tests_skipped" -eq 0 ] && [ "$UNCOMMITTED" -eq 0 ]; then
    preflight_stamp_write "$(git rev-parse HEAD 2>/dev/null)" || true
    echo "✔ pass-stamp written for $(git rev-parse --short HEAD 2>/dev/null)"
  elif [ "$tests_skipped" -eq 0 ]; then
    echo "✔ scoped check passed (--uncommitted mode — no pass-stamp; HEAD hasn't received these changes yet)"
  fi
  exit 0
fi

# Full CI parity — mirrors .github/workflows/ci.yml.
run npm run lint || exit 1
run npm run check:format || exit 1
run npm run lint:suppress:check || exit 1
run npm run check:types || exit 1
run npm run build:copilot-instructions:check || exit 1
run node scripts/check-accessibility.js || exit 1
run node scripts/check-hardcoded-colors.js || exit 1
run node scripts/check-bottomsheet-backhandler.js || exit 1
run node scripts/check-idor-storage.js || exit 1
run node scripts/check-jsdom-pragma.js || exit 1
run node scripts/check-rules-file-size.js || exit 1
run node scripts/check-solution-frontmatter.js || exit 1

# Hook unit tests. The full mechanism — the `.claude/hooks/test-*.sh` glob loop, the inherited
# git-env strip (so a test's `git -C <tmp>` can't be hijacked onto the real repo), per-test
# fail-fast, and the zero-count guard — lives in scripts/run-hook-tests.sh, the SAME script
# CI's "Lint · Types · Patterns" job runs, so the two runners can't drift. Add hooks there.
run bash scripts/run-hook-tests.sh || exit 1

# Tests + coverage need the dev DB. CI runs db:push first; mirror it unless opted out.
# NOTE: db:push mutates the local dev DB schema (stateless Drizzle push — idempotent).
if [ -z "${PREFLIGHT_SKIP_DB_PUSH:-}" ]; then
  # Streamed, NOT via run(): `drizzle-kit push` can prompt on a destructive diff; buffering
  # its output would hide the prompt and hang. Only reached in on-demand full mode.
  echo "▶ npm run db:push (streamed — may prompt on a destructive diff)…"
  npm run db:push || exit 1
fi
run npm run test:coverage:ci || exit 1

# Record a fresh pass for THIS commit so the PR-creation guard (Task 3) can verify it.
preflight_stamp_write "$(git rev-parse HEAD 2>/dev/null)" || true
echo "✅ preflight passed — stamp written for $(git rev-parse --short HEAD 2>/dev/null)"
exit 0
