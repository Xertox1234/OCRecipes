# AI Workflow

This document is written for AI coding agents (Claude Code and similar tools) working in this repository. It explains the quality-gate infrastructure, delegation tooling, and conventions that reduce token overhead without sacrificing correctness.

For human contributor setup, see [DEV_SETUP.md](DEV_SETUP.md).

---

## Quality Gates

## Review Policy

Code review is **orchestrator-dispatched, domain-selected, and scoped to the code in the current context** — the session's changed / working-tree files, never a repo-wide re-review. This section is the single source of truth; `/todo` (Step 6), `/audit` (Phases 3 + 6), `/codify` (Step 3), on-demand reviews, and any subagent-dispatched **review** step inside a generic (non-OCRecipes-aware) skill — e.g. superpowers's `subagent-driven-development` task-reviewer and `requesting-code-review` — all follow it: dispatch the roster below instead of the skill's default bare `general-purpose` reviewer.

This does **not** extend to **implementation** steps in generic skills (e.g. `subagent-driven-development`'s implementer, `dispatching-parallel-agents`'s fix-the-failing-tests dispatch): every roster agent below is **read-only** (no Edit/Write), so code-writing subagents keep `general-purpose` — this project's roster has no domain-specialized editor agent.

At review time the orchestrator (the `todo-executor` for `/todo`, the `/audit` skill for its review phases, or the main session for an on-demand review):

1. **Inspects the in-context diff** — both file **paths** and **content**.
2. **Always dispatches `code-reviewer`** as the cross-cutting baseline (it carries the broad OCRecipes pattern + correctness checklist — TypeScript strict-mode, code quality, testing — that catches stray issues outside any single domain, e.g. a rogue `as` cast or a missing error boundary), **plus selects the relevant domain reviewers** for depth — typically **1–2 more**. Path is a starting hint (the `docs/rules/<domain>` mapping); **content overrides it** — a JWT call → add `security-auditor`, an N+1 query or route change → add `server-reviewer`, a screen or camera change → add `mobile-reviewer`, even when the path looks generic. For a docs/config-only or trivial diff, `code-reviewer` alone is enough.
3. **Dispatches them in parallel**, each scoped to the in-context diff and reviewing through its own lens. The dispatch prompt below has each reviewer load the binding `docs/rules/<domain>.md` files for the changed paths first (`scripts/lib/path-domains.ts`): the pre-edit hook that injects those rules fires only on Edit/Write, and reviewers never edit.
4. **Merges** findings (dedupe overlaps) and applies the tier rule.

**One review pass plus at most one confirmation pass per PR (user rulings 2026-09-22 and
2026-10-30 — do not re-ask).** Review is not review-until-clean. Every other statement of this
rule (the tier list below, `todo-executor.md` Step 7, the audit skill, CLAUDE.md) points here.

- **CRITICAL** → fix it on the branch.
- **Small, in-scope WARNING** → fix it on the branch too. _Small_ means a few lines, in files
  the diff already touches, with no new architectural decision.
- **Any other WARNING** → do not fix it on the branch. File it as a todo per the tier
  rule in `todos/README.md` → Deferred findings (for `.claude/hooks/**`, add it to `docs/harness-residuals.md`), or fix it in a
  **follow-up PR**. A `todo-executor` never files: it reports the finding under
  `DEFERRED_WARNINGS` and the orchestrator/user decides (`todo-executor.md` Step 7).
- **SUGGESTION** → apply only if trivial and in scope; otherwise ignore.
- **If anything was fixed** → **one** `code-reviewer` confirmation pass at the new head. A
  record binds to one head sha, so the fix commit needs it. That is the maximum: two review
  dispatches per PR.
- The **confirmation pass never reopens review.** Its WARNINGs and SUGGESTIONs are deferred as
  above (filed, or reported under `DEFERRED_WARNINGS`), never fixed on the branch. A CRITICAL it
  finds goes to the user. Do not run a third dispatch.
- A review whose only findings are WARNINGs or SUGGESTIONs ends with `No blocking findings.`, which records
  `verdict: advisory`. The merge gate accepts it, so a review whose WARNINGs were all deferred
  still lands without a second pass.
- **Real-platform check (harness N6, owner ruling 2026-11-01).** A PR that changes the native
  build, an SDK or native dependency, or how a file is uploaded (`scripts/harness/platform-scope.sh`
  decides) cannot merge until the E2E suite has run on its final head, on both platforms, and the
  PR body has a `## Platform check` section naming that run and the real simulator upload done.
  `merge-review-guard.sh` enforces it, and `todo-automerge-guard.sh` HOLDs such PRs. Order:
  review → fix → push the final head → start E2E (`ALLOW_OUTWARD_CLI=1 gh workflow run
e2e-regression.yml --ref <branch>`) and the confirmation pass on that head together. Any later
  push needs a new run. A red run may merge only with a line `Already failing on main: <flows>
(nightly <run id>)`.

**Concurrency:** keep per-review fan-out small. In `/todo`, review runs _inside_ an already-parallel batch (up to 4 executors), so cap each todo at **`code-reviewer` + 1–2 domain reviewers (≤3 reviewers)** plus the `todo-verifier`, which checks acceptance criteria rather than code (≤4 agents per todo; owner raised the cap for it on 2026-11-17). The verifier is not a review pass and writes no review record. A branch-wide review (`/codify`) or an audit may use more (`code-reviewer` + 2–3 domain reviewers) because it is not itself nested in a parallel batch.

#### Reviewer roster

| Pick when the in-context code touches…                                                | Agent                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------------ |
| HTTP routes / Express / architecture & layering / SSE / Drizzle / schema / migrations | `server-reviewer`                          |
| RN UI / theming / accessibility / camera & OCR / barcode / client performance         | `mobile-reviewer`                          |
| AI/LLM / OpenAI / prompts / AI caching & cost / nutrition science / food NLP          | `ai-reviewer`                              |
| Security (IDOR, JWT, SSRF, prompt injection, rate limiting)                           | `security-auditor`                         |
| Cross-cutting baseline (strict TS / Zod / tests / quality) — **always dispatched**    | `code-reviewer` (+ domain reviewers above) |

`code-reviewer` **always** runs as the cross-cutting baseline; the domain reviewers are selected on top of it for depth (and `code-reviewer` is the _sole_ reviewer only for a docs/config-only or trivial diff). `todo-executor` and `todo-researcher` are workflow drivers, **not** reviewers.

#### Bundled `/code-review` beside the roster on large PRs (owner, 2026-12-04)

A standing rule since the trial of 2026-11-17 to 2026-12-04. Over five PRs `/code-review` alone
found 26 real problems and the roster alone found 7; neither side ever found the same one, and
there was 1 false positive in all (`docs/code-review-trial.md`). They catch different things, so
both run and the roster is not cut down.

- **Scope:** main-session PRs only, where the code diff is at least 300 changed lines
  (`git diff --shortstat <base>...HEAD -- . ':!docs' ':!todos'`). Never inside a `/todo`
  executor or an `/audit` run, because of the fan-out cap above.
- **How:** in the same review pass, alongside the roster dispatch, run `/code-review medium <PR#>`.
  Don't use `--fix` or `--comment`, and never the max or ultra level. This adds a reviewer to
  the one pass. It is not a second pass, and nothing it reports is a reason for another
  dispatch. It writes no review record (the stamp writer reads only the five roster agents), so
  the roster record still decides the merge.
- **Tier rule:** its findings go through the same CRITICAL/WARNING/SUGGESTION handling as the
  roster's.

#### Working-tree safety (critical — do not skip)

A dispatched reviewer subagent **does not inherit the orchestrator's worktree cwd**. Its `git` / file commands run against the **main checkout** unless told otherwise — so a reviewer told "run `git diff HEAD`" from a `/todo` or `/audit` worktree would see an _empty_ diff in the main checkout, return "No findings", and the review gate would silently pass unreviewed code. To prevent this, the orchestrator MUST:

1. Capture the working tree's absolute path **in its own (correct) cwd**: run `git rev-parse --show-toplevel` and keep its output as `WORKTREE`, typed literally from here on, plus the changed-file list (`git diff <base>...HEAD --name-only` for branch review — the normal case, since committed work shows nothing to `git diff HEAD`; `<base>` is `origin/<the PR's base branch>`, which is not always `main` on a stacked PR — or `git diff HEAD --name-only` only for review of deliberately uncommitted fixes, e.g. `/audit` Phase 3) and the expected branch/HEAD.
2. Pass all of that into each reviewer, and require the reviewer to address `$WORKTREE` explicitly: use **`git -C "$WORKTREE" …`** for every git command and **read files at `$WORKTREE/<path>`** — do **not** `cd`. Both sides type the path literally, never as a shell variable (`W=…; git -C $W`): a reviewer dispatched from an isolated `/todo` executor inherits its worktree isolation, which refuses any `$` value in a command that names git (`.claude/agents/todo-executor.md` → Step 0, "Command forms that worktree isolation accepts"). (A leading `cd` in a compound command can trigger a permission prompt, which stalls an autonomous `/todo` run; `git -C` is dependency-free.) The reviewer prompt must **begin** with a tree check — `git -C "$WORKTREE" rev-parse --abbrev-ref HEAD` + `--short HEAD` must match the expected branch/HEAD, else STOP and report "wrong working tree".

#### Short form — the `review-dispatch` mod fills the prompt in

Send each reviewer this as its whole prompt instead of copying the template below by hand:

```
REVIEW-DISPATCH worktree=<WORKTREE> base=<base> [pr=<N>] [mode=uncommitted] [files=<a,b>]
If you can read this line, the review-dispatch mod is not loaded: reply only "review-dispatch mod not loaded".
<optional context lines — fix descriptions, a Scope Contract — passed on under the prompt>
```

The mod (`.claude/mods/review-dispatch/`, loaded through `CLAUDE_CODE_PLUGIN_DIRS` in the owner's
`~/.claude/settings.json`) reads the branch and short HEAD with `git -C`, takes the file list from
`gh pr diff <N> --name-only` when given `pr=` (a confirmation pass — see below) or else from
`git diff <base>...HEAD` (`git diff HEAD` with `mode=uncommitted`, where `base=` may be left out),
narrowed by `files=` to part of that change (audit Phase 3: one fix's files), and fills in every
placeholder of the template below that it can know. It hands that back as a refusal, between
`----- BEGIN PROMPT -----` and `----- END PROMPT -----` lines: reissue the Agent call with that
text as the whole prompt, copied exactly, sending every reviewer's reissue in one message with
`code-reviewer` first. It refuses rather than rewriting the call because auto mode gives no verdict
on an input a hook changed, and refuses the call (`docs/harness-residuals.md`, 2026-11-04); the
reissue reaches the reviewer unchanged. It also refuses a hand-written review
prompt that lacks any fixed piece of the template, and refuses a domain reviewer until
`code-reviewer` was dispatched for the same HEAD (list it first in the same message) — except for
`mode=uncommitted` audit reviews, where Phase 6 carries `code-reviewer` over the whole diff. A reviewer agent used for
something other than a review verdict — audit discovery, a question — gets a prompt starting
`NOT-A-REVIEW:` and passes untouched. If the reviewer replies "review-dispatch mod not loaded",
send the full template by hand.

#### Dispatch prompt (per selected reviewer)

```
Agent({
  description: "Review (<domain>): <context label>",
  subagent_type: "<selected agent>",
  prompt: "Your ambient cwd is the main checkout, NOT the tree under review. Use `git -C \"<WORKTREE>\"` for every git command and read files at <WORKTREE>/<path>; do not cd. Type the path literally in each command, never as a shell variable (W=...; $W): worktree isolation refuses any $ value in a command that names git.\n\nFirst confirm the tree: `git -C \"<WORKTREE>\" rev-parse --abbrev-ref HEAD` and `git -C \"<WORKTREE>\" rev-parse --short HEAD` must be <expected branch>/<short HEAD> — if not, STOP and report 'wrong working tree'.\n\nThen review ONLY these changed files through your <domain> lens — correctness, security, and OCRecipes pattern compliance:\n<changed-file list>\n\nRun `git -C \"<WORKTREE>\" diff <base>...HEAD -- <those files>` (or `git -C \"<WORKTREE>\" diff HEAD -- <those files>` when told the changes are uncommitted) to see the changes. If that diff is empty, STOP and report 'empty diff — wrong diff mode or wrong tree'; never give a verdict on changes you did not see. Then read surrounding code at <WORKTREE>/<path> and use LSP for context. Do NOT review unchanged code.\n\nLoad the binding rules before judging the diff: run `node --no-warnings \"<WORKTREE>/scripts/lib/path-domains.ts\" --typescript-crosscut <those files>` (plain node with its built-in type stripping, never the tsx CLI, which opens an IPC pipe that a reviewer sandbox refuses with listen EPERM), which prints a comma-separated list of rules domains, and read <WORKTREE>/docs/rules/NAME.md for each NAME it prints (it prints nothing for docs-only paths; then skip this step). If that command fails, say so in your reply and read <WORKTREE>/docs/rules/NAME.md for the obvious domains of the paths instead — server/routes: api, architecture, security; server/storage and shared/schema: architecture, database, security; client screens and components: accessibility, design-system, react-native; scripts and .claude: harness; any .ts or .tsx file: typescript — never skip the rules. They are binding for these files and are not injected into a read-only agent. A diff line that breaks one is a finding: cite the rule rather than restating it.\n\nFor a BEHAVIOURAL claim — that an input is rejected, mis-parsed, or slips through a guard, parser, or predicate — construct that input and RUN it, then quote the command and its output in the finding rather than a conclusion. NEVER execute a fragment whose target is an outward-facing CLI (eas, railway, npm publish, mutating gh, remote psql) — reason from its text instead. If you build a probe, control it: one input that MUST produce the bad verdict and one that MUST NOT. An uncontrolled probe's negative is not evidence. Build any probe or file copy in a directory of your own — `mktemp -d \"<your scratchpad directory>/probe-XXXXXX\"` (a bare `mktemp -d` lands in $TMPDIR, outside the scratchpad, and a hand-named `probe-<reviewer>-<HEAD>/` is not unique either: two reviewers of one tree share both) — never a fixed name such as `<scratchpad>/probe/`: the session scratchpad is shared by every parallel executor and reviewer, so a same-named copy silently replaces theirs mid-probe (and theirs yours) and the probe then measures the wrong tree. Leave it in place when done: the scratchpad is temporary, and `rm -rf` is denied — the whole command fails, including any probe output before it. When a claim depends on a THRESHOLD -- a buffer size, a truncation cap, a retry count -- print which SIDE of it each row is on (`over64k=YES/no`, never a bare `bytes=48039`) and assert that side: a row below the regime is a FAILURE of the probe, not a data point. This is a different defect from the uncontrolled probe above -- a harness that never ran prints a suspicious zero, but one that ran below the threshold prints a plausible TABLE, with rows and counts and a control behaving, and reads as measured because it is measured; it measured the wrong regime. Measure the value that actually crosses the boundary (the rendered, truncated string the mechanism sees), not the input you constructed. And vary the DIMENSION the mechanism keys on rather than its magnitude: when line structure is the variable, a larger single-line input tests nothing, and a `same size` control that was never byte-matched excludes nothing. Name the interpreter the probe actually ran under and assert it in the probe's own output — these hooks run under bash while an interactive shell here may be zsh, which does not word-split unquoted parameter expansion and will silently invert a result. When you test a corpus, GENERATE it combinatorially from its dimensions rather than listing the cases you already suspect (a hand-listed corpus reproduces your own blind spot and returns a reassuring answer), and quote any count together with the corpus that produced it — a bare number reads as a property of the change when it is a property of the inputs.\n\nWEIGHT EVERY FINDING BY WHETHER THE STATEMENT IS FALSE OR MERELY LESS PRECISE THAN IT COULD BE, and report only the first kind. A comment that is accurate but could cite more, a name that could be clearer, a structure you would have chosen differently — these are not findings, and filing them is not diligence. On a pinned or corpus-backed file each one costs a fix, a full CI cycle and another review round; PR #980 spent two of its twelve rounds on exactly that, with no broken code involved. What IS worth reporting, at whatever severity fits: a statement the tree contradicts, a count that does not match what the file actually produces, a claim of closure wider than the code implements, a behavioural gap you constructed and measured, and anything that regressed against the base branch. This is a bar on PRECISION-vs-TRUTH, not on severity — a false sentence in a comment is still worth a finding, and a real bypass is worth one however small it looks. If the diff is sound, `No findings.` is the correct and expected result, not a failure of diligence: say it plainly rather than manufacturing an observation to demonstrate effort.\n\nBegin your reply with exactly these two blocks, before any findings:\n\nREVIEWED-SHA: <the full sha from `git -C \"<WORKTREE>\" rev-parse HEAD`>\nREVIEWED-FILES:\n<one changed-file path per line, exactly as given to you above>\n\nThe REVIEWED-SHA line must contain nothing besides the REVIEWED-SHA: label and the sha itself — no backticks, no code span, no other markup. Write each REVIEWED-FILES line as a bare path: no leading whitespace, no bullet markers, no numbering, no backticks, no trailing commentary. The gate reads the REVIEWED-FILES block as running from the label to the FIRST LINE OF CONTENT THAT CONTAINS A SPACE — a blank or whitespace-only line inside the block is SKIPPED, not a terminator, so a stray space or tab on an otherwise-empty separator line does NOT end it — so put nothing but bare paths between them — a prose line written among the paths is digested as if it were a changed file, and the gate then denies the merge for mis-scoped review. The first line of CONTENT you write BELOW the file list must therefore CONTAIN A SPACE (blank separator lines above it change nothing) — end the list with a normal sentence, not with a bare token like `Patterns:`, `Findings:`, `Summary` or `---`, which the gate cannot tell from a path and will digest as one.\n\nThen return findings using exactly this format:\n[CRITICAL] file:line — description\n[WARNING] file:line — description\n[SUGGESTION] file:line — description\nIf there are no issues, write exactly: No findings.\nIf every finding is WARNING or SUGGESTION (nothing blocking), end your reply with exactly: No blocking findings.\n\n\"No findings.\" (or \"No blocking findings.\") must be the LAST line of your reply — if you also report a short list of correctly-implemented patterns or context-specific notes, write that list AFTER your file list (i.e. below the REVIEWED-FILES block, never among the paths) and ABOVE \"No findings.\" — never after \"No findings.\". The merge review gate reads the reply's last non-empty line as the deciding clean signal.\n\nIn that patterns/notes prose — and anywhere else in your reply — do NOT use any of the three bracketed severity words shown in the findings format above — not even to say there were none. The verdict counts the highest of the three only on a line that STARTS with the tag or with a file:line citation, so prose is safe for the verdict itself; but the hand-back objection check (next paragraph) still reads any of the three words anywhere, so keeping them out of prose costs nothing and avoids that trap. Say `no blocking issues` or `nothing to fix` instead, and reserve those three words for actual finding lines. This paragraph deliberately does not spell them, so that quoting it back cannot trip the gate.\n\nThat rule covers your ENTIRE reply, and the place it is most often broken is the one place the contract used to say nothing about: the short WRAPPER LINE you write after handing a report back. When a report is delivered through a hand-back, the gate reads that wrapper rather than the report, so a wrapper naming any of those three words — even to say the findings it names are now resolved — writes NO record at all, and a clean review is then denied at the merge as though it never ran. Measured 2026-09-20: across 36 hand-backs in one session, 16 carried a clean verdict and the single one that wrote no record was a confirmation round whose wrapper listed the two findings it had just verified as fixed. Keep the wrapper plain — `Review complete and handed back; no blocking issues.` — and put every detail in the report itself, where it belongs. Deliver your report ONCE, in a single hand-back: the record writer requires exactly one hand-back per agent transcript and refuses to choose between two, so a second delivery — a partial report followed by a final one, or a re-issued report after being resumed — voids the record entirely.\n\nThe two blocks are machine-parsed by the merge review gate. Report the sha you actually observed — never one you were told; if the tree check failed, STOP and report 'wrong working tree' instead."
})
```

#### Confirmation pass — binding a review record to a PR head

`merge-review-guard.sh` is fail-closed and keys a review record to a PR's **exact head SHA and a
digest over its whole changed-file list**. Any pipeline that commits after its review — `/todo`
codifies at Step 9 — therefore arrives at the merge with a head no record covers, and is denied on
a flawless run. Such a pipeline dispatches **one** `code-reviewer` at the final head as a
confirmation pass (`todo-executor.md` Step 10 step 7), and then _measures_ that the record landed
rather than assuming it.

**Move the head before review, not after (harness diagnosis N3).** Commits that do not depend on
the review's outcome belong before it: `/todo` archives the todo and merges the base branch in its
commit gate, so a run with nothing to fix or codify needs no confirmation pass. Step 10 step 7
checks for a binding record first and dispatches only when none exists. Every review on a branch
merges `origin/main` first when main has changed a file the branch also changes — otherwise
`pr-preflight-guard.sh` refuses the PR until it does, and that merge needs a second review. The
`review-dispatch` mod refuses such a `code-reviewer` dispatch with the merge command.

Three mechanics make this cheap and correct, all read out of the hook rather than inferred:

- **One reviewer is enough — and it must be `code-reviewer`.** The gate's record loop reads every
  record's verdict first (a `findings` record from ANY reviewer denies), then sets its match only on
  a record with `agent_type: code-reviewer` whose verdict is clean (or advisory) and whose digest
  matches. A clean domain-reviewer record alone is denied, with the recovery step: dispatch
  `code-reviewer` at the final head with `pr=<N>`. The confirmation pass is not a second roster
  dispatch.
- **The file list must come from the gate's own command** — `gh pr diff <N> --name-only` — and
  be **re-derived after every push, before every dispatch**. An archive move whose body was
  rewritten is a delete **plus** an add, so a hand-assembled list is one path short and the
  record fails on scope while passing on verdict; and a todo archived at the first head can
  cross that threshold on a LATER push once its Updates entries grow, so the set changes with no
  file added
  ([solution](solutions/code-quality/an-archive-move-git-reads-as-delete-plus-add-mis-scopes-the-review-stamp-2026-09-17.md)).
- **The record comes from a fresh dispatch only.** Never re-adjudicate a finding by resuming the
  reviewer (`SendMessage`). A resumed reviewer that hands back a second time never stamps — the
  writer requires exactly one hand-back per transcript and refuses to choose between an objection
  and a withdrawal — and one that re-issues the contract as plain text is refused too whenever
  any hand-back or prior contract-bearing text in its transcript carried an objection (closed
  2026-09-22; before that it stamped whatever the text said over its own objection record).
  Neither route yields a record. Dispatch
  a **new** reviewer that carries the evidence and may still disagree
  ([solution](solutions/conventions/resumed-reviewer-never-stamps-re-adjudicate-by-fresh-dispatch-2026-09-22.md)).

Skip it whenever the pipeline's eligibility check returns `yes` — both the auto-merge-enabled and the auto-merge-enable-FAILED variants. The reason is not that auto-merge bypasses the local gate (true, but too narrow: the FAILED variant is merged by hand and the gate does run). It is that `merge-review-guard.sh` never asks those PRs for a record at all — `todo-automerge-guard.sh` gates its TODO GATE behind `--paths-only` while its PATH GATE runs unconditionally, so a full-mode rc 0 implies a `--paths-only` rc 0 and the gate exits 0 before the record lookup.

#### Tier handling (project convention)

- **CRITICAL** blocks — must be fixed before the work proceeds.
- **Scope-contract violation = CRITICAL, with one disclosed exception.** When the task under review carries a stated Scope Contract (`todos/TEMPLATE.md` section), any added mechanism, file, or abstraction the contract excludes is a correctness failure, not a style nit — it blocks like any other CRITICAL. The one exception: a file was genuinely necessary to satisfy an acceptance criterion AND it is disclosed under an "Out of contract" heading in the PR body with a one-line reason tied to that criterion. Verify the reason actually holds — a disclosed-but-unnecessary file is still CRITICAL — and an undisclosed out-of-contract file is always CRITICAL regardless of whether it was needed.
- **WARNING** — fix it on the branch if it is small and in scope (a few lines, in files the diff already touches, with no new architectural decision), then run the one confirmation pass; otherwise surface it (e.g. `DEFERRED_WARNINGS`) for the user to triage. Never auto-file a follow-up todo. Full rule: **One review pass plus at most one confirmation pass per PR**, above.
- **SUGGESTION** — informational; apply only if trivial and in-scope.

#### Selection examples

Every review includes `code-reviewer` (baseline); the domain reviewers below are added on top.

- `client/screens/ScanScreen.tsx` → `code-reviewer` + `mobile-reviewer`
- `server/routes/recipes.ts` with a new auth check → `code-reviewer` + `server-reviewer` + `security-auditor`
- `server/storage/cookbooks.ts` ownership-filter change → `code-reviewer` + `server-reviewer` + `security-auditor`
- a new Zod schema in `shared/` → `code-reviewer` alone (Zod/type-guard rigor is its baseline lens)
- bumping a library / new third-party API usage → the reviewer verifies against current docs via the Context7 MCP tools (`mcp__claude_ai_Context7__resolve-library-id` / `query-docs`) or WebSearch
- a docs-only / config-only or tiny cross-cutting diff → `code-reviewer` alone

#### Self-improving

Any review finding that reveals a reusable rule feeds back — via `/codify` (`.claude/skills/codify/SKILL.md`) — into exactly **one** owning reviewer file (single-write; the routing table lives in codify Step 5), so the roster sharpens over time without dual-write drift. For a quick, generic, non-pattern-aware diff pass, the built-in `/code-review` skill is also available.

#### Code-review eval

`npm run eval:code-review` checks whether a codified rule helps: it runs this roster, with the dispatch template above, on saved PRs at their merge head (bug PRs from `.claude/code-review/eval/cases.yaml` plus healthy ones), and a judge scores the expected findings caught and the noise. Design: `docs/superpowers/specs/2026-12-20-code-review-eval-harness-design.md`.

- `assign [--yes] [--trained-on <case>=<rule file>]` freezes each case's reviewers in `harness.yaml`. Mark the case a rule was written from, so it is never held out.
- `run [--sample N] [--reps N]` prints its size and waits for `--yes`. **Runs bill the Max subscription (API keys are stripped) and need the owner's yes first.** Worktrees go on U34Bolt, and it refuses to run if the drive is unmounted.
- `run --continue <run id>` reruns only that run's errored or never-run reps into the same run, so one failed rep doesn't leave it partial. It refuses if a reviewer file changed since the run; it also needs the owner's yes.
- `report`, `compare <a> <b>`, `label <real|not_worth_raising> <id>`, `intake`, `cleanup`.
- Below 20 bug cases, `compare` can only say **drop** (a loss beyond chance) or **not proven yet**, never keep. From 20 on, a third of new cases are held out as a test set, and they are reported only as totals.

### CI (GitHub Actions)

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests. It also cancels superseded in-progress runs for the same ref, which avoids burning Actions minutes on stale commits.

Documentation-only pushes to `main` (`*.md`, `docs/**`, `todos/**`) are ignored so they do not spend full lint/type/test minutes. Pull requests still run CI so required status checks are always reported.

- ESLint (including accessibility, hardcoded-color, and IDOR custom rules)
- `tsc --noEmit` type check
- Full Vitest suite (`npm run test:run`)

**Why tests don't need to run locally before commits:** CI is the authoritative quality gate. The pre-commit hook runs `lint-staged` on staged files. It does not run `tsc` or `npm test`. Running the full test suite in the hook added ~20s to every commit and produced no signal that CI didn't already catch. If CI fails, the PR is blocked.

When CI fails, inspect only failed step logs:

```bash
npm run ci:failed-logs
# or for a specific run:
npm run ci:failed-logs -- <run-id>
```

Do not paste full workflow logs into Claude. Failed-step logs are the useful signal.

### Pre-commit Hook (Husky / lint-staged)

`.husky/pre-commit` runs `lint-staged`. Staged `.ts`/`.tsx` files get ESLint auto-fix + Prettier.

The hook does **not** run `tsc` or `npm test` — CI owns those.

### Local gates (pre-push, PR guard)

Moved from CLAUDE.md (harness item 7, 2026-11-02); CLAUDE.md keeps only the commands.

- **Commits** run lint-staged only: fix/format plus cheap pattern checks, no semantic gate.
- **Every push** runs `preflight:fast`: type-aware lint on changed files, whole-program `tsc`, related tests, and CI's cheap pattern checks gated on the paths they cover (whole-repo lint when the ESLint config or its deps change). When the gate completes it writes a pass-stamp for HEAD (`scripts/lib/preflight-stamp-path.sh`, one file per passed commit). A docs-only push with no changed TS/hook files stamps having run no tests, by design. No stamp is written when related tests were skipped for an unreachable Postgres, or in `--uncommitted` mode.
- A push is **skipped when HEAD is already stamped**, so the same commit is never verified twice.
- `npm run preflight` (full CI parity, including coverage) is on demand only.
- **PR creation** (`gh pr create` or `mcp__github__create_pull_request`) is gated by `.claude/hooks/pr-preflight-guard.sh`. It accepts any stamp matching the PR's head commit (the fast gate's stamp is enough; coverage is CI's job). When the PR changes a guard or keyword file listed in `scripts/harness/verdict-diff/targets.tsv`, it also requires a verdict-diff stamp for that commit: run `bash scripts/harness/verdict-diff.sh`, which lists every verdict that changed between base and head over a generated set, and paste the lists into the PR body under `## Verdict changes` (bypass `SKIP_VERDICT_DIFF=1`).
- Bypasses: `git commit/push --no-verify`, `SKIP_PR_PREFLIGHT=1`.
- Output is quiet on success: one `▶`/`✔` line per step, full output only on failure. `PREFLIGHT_VERBOSE=1` streams it live.

### CLAUDE.md

`CLAUDE.md` is tracked (since #1427; the repo is public, so it holds no secrets). It loads in full into every session, so it keeps only what Claude can't read from the repo. The admission test is an HTML comment at the top of the file (comments are stripped before Claude sees it); evidence is in `docs/harness/2026-11-01-claude-md-research.md`. `server/CLAUDE.md` holds the environment variables and loads when Claude works in `server/`. `scripts/check-claude-md-budget.js` (lint-staged) warns when a CLAUDE.md passes 10 KB, comments excluded.

---

## Cheap-Worker Delegation (kimi-\* Tools)

The following CLI scripts are available globally. Their use has two tiers:

**Sanctioned skill-embedded invocations** — the ONLY places a kimi tool runs without an explicit user request. Five of the six live in an owning skill/agent file with their own skip conditions and fallback (that file is authoritative for the mechanics); the planning pre-read digest has no dedicated skill — its mechanics are the subsection below:

| Where                                                           | Tool         | Purpose                                       |
| --------------------------------------------------------------- | ------------ | --------------------------------------------- |
| `.claude/skills/spec-review/SKILL.md` (Step 1)                  | `ask-kimi`   | prior-spec calibration brief                  |
| `.claude/agents/todo-executor.md` (Step 3a, item 2b)            | `ask-kimi`   | solutions/LEARNINGS/archive knowledge digest  |
| `.claude/agents/todo-executor.md` (Step 9)                      | `kimi-write` | codification file authoring                   |
| `.claude/skills/audit/SKILL.md` (Phase 1, dedup digest)         | `ask-kimi`   | prior-findings dedup digest                   |
| `.claude/skills/audit/SKILL.md` (Phase 4, deferred boilerplate) | `kimi-write` | deferred-todo boilerplate first pass          |
| Planning pre-read digest (subsection below)                     | `ask-kimi`   | research-pile digest before selective reading |

**Ad-hoc use** — anything not in the table runs **on explicit user request only** — never invoke automatically. `kimi-challenge` is always ad-hoc.

**Hard exclusions (absolute, both tiers):** Never point them at JWT auth, IAP receipt validation, or user health data.

**Universal rules for every sanctioned embed:** output is advisory — cite-and-verify, never final; `--paths` never includes binding files (`docs/rules/*`, `.github/copilot-instructions.md`, `CLAUDE.md`); on non-zero exit (`[ERROR …]` on stderr) fall back to a read-only Explore subagent with the same paths and brief.

Every kimi call appends token counts to `~/.local/share/claude-coworker/usage.jsonl`; run `kimi-gain` for the cumulative savings report.

(The Copilot Issue-delegation pipeline was deleted 2026-07; routine todos go through the `/todo` skill.)

### `ask-kimi`

**What:** Bulk file Q&A — pattern lookups, summarization, cross-file questions.

```bash
ask-kimi --paths docs/legacy-patterns/api.md server/routes/carousel.ts --question "Does this route follow the error-response pattern?"
```

### `kimi-write`

**What:** Boilerplate generation closely matching an existing reference file (new route, new storage module, new hook).

```bash
kimi-write --reference server/routes/nutrition.ts --target server/routes/carousel.ts --description "GET /api/carousel"
```

### `kimi-challenge`

**What:** Adversarial pressure-test of a stated decision (navigation patterns, camera flows, state management).

```bash
kimi-challenge --decision "use X-User-Hour header (integer) vs X-User-Timezone (IANA string) for carousel time-of-day"
```

Returns a structured for/against analysis. Claude makes the final call; kimi-challenge stress-tests the reasoning.

### `extract-chat`

**What:** Strips a previous Claude Code session transcript before it re-enters context. Reads Claude Code JSONL logs and drops tool calls, thinking blocks, signatures, binary data, and framework-injected messages, leaving only conversation text.

```bash
extract-chat "$VSCODE_TARGET_SESSION_LOG" -o /tmp/session-chat.txt
```

This keeps historical session context lean before it re-enters Claude's context window. It does not process arbitrary `kimi-*` stdout.

### Sanctioned pattern: planning pre-read digest

During planning/brainstorming sessions the main session MAY digest research piles before reading selectively. Scope: `docs/research/`, `docs/cowork/**`, `docs/brainstorms/`, and prior specs/plans in `docs/superpowers/`. Select the file list inline (judgment stays with Claude), then **mechanically drop sensitive candidates** — judgment alone is not the gate; the hard exclusions apply to research docs too (e.g. the IAP-adjacent subscription-gating brainstorm):

```bash
printf '%s\n' <candidate paths> | grep -viE 'auth|jwt|iap|receipt|subscription|health'
```

Delegate only the bulk read of the survivors:

```bash
ask-kimi --paths <selected research docs> \
  --question "Map this research pile for planning <topic>: per file, 2-4 bullets — key findings, decisions already made, open questions, anything constraining <topic>. Cite file and line for every claim."
```

The brief is advisory — read the cited lines before relying on any claim. The universal rules and hard exclusions above apply.

---

## Token-Saving Conventions

| Convention                                           | Reason                                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| code-reviewer + domain-reviewer subagents for audits | Higher token cost, but better for deep cross-file reasoning and audit-style reviews |
| iOS/device setup in `docs/DEV_SETUP.md`              | Keeps CLAUDE.md short; agents reference the doc, not inline instructions            |

## Drift Checklist

The canonical recurring drift list lives in `docs/AI_DRIFT_CHECKLIST.md`. Keep IDs stable, update the status fields instead of renaming rows, and add new drift-prone items there rather than duplicating checklist logic in multiple docs. It is reviewed manually — no scheduled checker exists.
