# Code-review eval harness: design

Date: 2026-12-20 · Status: draft, awaiting owner approval

## Why

Bugs keep escaping review. Each one already gets fed back: `/codify` writes a
lesson into a reviewer prompt (`.claude/agents/*.md`) or a rule
(`docs/rules/*.md`, `docs/solutions/*.md`). Two of the bugs in the first eval
set are already checklist items (`server-reviewer.md:310`, Undo restores
original ids; `mobile-reviewer.md:102`, `while (inFlight) await`, not `if`).

What nothing does is check that a new item **works**: that the reviewer now
catches that class of bug, without raising more noise. The checklists hold about
350 items (code-reviewer 145, mobile-reviewer 148, server-reviewer 55), and
server-reviewer.md alone changed 20 times since late September. They only grow.

The owner wants the information used **proactively**, through a loop:

> escaped bug → eval case → candidate rule in the right place → the eval checks
> it on cases it was not written from → keep, reword or drop. Periodically, the
> same harness finds checklist items that earn nothing, for pruning.

Every change to a prompt, rule, skill or hook stays approved by the owner. The
loop proposes; it never edits on its own.

The built-in `claude code-review eval run` (beta) is not enabled on this account,
and it scores `/code-review` with `REVIEW.md`, not the roster's prompts. So we
build our own runner. `claude code-review eval find` and `init` do work without
the beta, and the case format stays the beta's, so the set can score
`/code-review` too if the beta is enabled later.

## Goals

1. Score the **reviewer roster as `/todo` dispatches it** (`code-reviewer` plus
   the domain reviewers for the changed paths) on saved PRs: findings caught,
   noise on healthy PRs.
2. Compare two runs (before/after a prompt or rule change) and say whether a
   difference is more than chance.
3. Keep a held-out test split so a rule cannot be judged only on the case it
   was written from.
4. List new escaped bugs (fix PRs that name an earlier PR) since the last
   intake, as candidates for the owner to approve into the set.

## Non-goals (v1)

- Pruning checklist items. It needs per-item attribution (reviewers don't cite
  which item they used) or ablation runs (one rerun per removed item). Deferred
  to v2, once v1 has run a few times and we know what a run costs.
- Editing prompts, rules, skills or hooks. The harness reports; changes go
  through `/codify` and the owner, as today.
- Running in CI. Runs are on demand, on the owner's machine.
- Scoring `/code-review` (the built-in command). The beta does that if enabled.

## Anti-goals

- **Automatic prompt edits.** A rule nobody approved is a failure even if the
  score rises.
- **A score that flatters.** Judging a rule only on the bug it was written
  from, dropping hard cases, or comparing a partial run counts as failure.
- **Unannounced spend of plan usage.** Every run prints its size first and
  needs a yes (see Cost).

## Constraints

- **Billing: subscription, not API credits** (owner, 2026-12-20). Reviews and
  the judge run through headless `claude -p` on the owner's Ultra plan. No
  `ANTHROPIC_API_KEY` in the child environment, so nothing bills the credits.
- **Same reviewers, same tools.** Reviewers read the repo at the PR's head with
  Read, Grep, Glob and LSP, as they do in `/todo`. A diff-only reviewer would be
  a weaker one than in real use.
- **Read-only reviewers.** Tools allowed: Read, Grep, Glob, LSP (and Bash only
  if a roster agent's frontmatter already grants it, read-only use). No writes.
- **Worktrees.** Each case needs the repo at its head. Ad-hoc worktrees must be
  declared with `scripts/declare-worktree.sh` and released after.
  Worktree output is bulky over many cases: put worktrees under
  `/Volumes/U34Bolt/OCRecipes/tmp/` when the drive is mounted (CLAUDE.md global
  rule), else ask.
- **Sandbox.** `claude -p` needs the network, so a run goes outside the Claude
  Code sandbox; each run start needs the owner's yes.
- **Reviewers stay as they are:** `model: sonnet`, `effort: medium` from each
  agent's frontmatter.

## Approaches considered

|     | Approach                                                                                                                 | Trade-off                                                                                                       | Verdict                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A   | Headless `claude -p` per case in a worktree at head, running the roster agents; a judge matches findings to `cases.yaml` | Real reviewers with real tools; slow (minutes per review) and uses plan usage                                   | **Picked**, billed to the subscription               |
| B   | Direct Messages API from `evals/`, agent `.md` as system prompt, diff as input                                           | Faster and repeatable, but no Read/Grep/LSP: can't follow callers, which is how 3 of the 5 saved bugs are found | Rejected: scores a weaker reviewer than the real one |
| C   | Build only the loop; measure with the beta later                                                                         | Least work; but the beta scores `/code-review` + REVIEW.md, not the roster's prompts, and is not enabled        | Rejected for now                                     |

The owner has $200 of API credits with the Ultra plan; that made B affordable,
but cost was never B's weakness. Owner chose A on subscription.

## Design

### Data

- **Cases:** `.claude/code-review/eval/cases.yaml`, beta format, unchanged.
  Bug PRs have `expected_findings` (file, line, severity, summary,
  failure_scenario); healthy PRs have `expected_findings: []`. New cases are
  added with `claude code-review eval init --add-cases` (works without the
  beta), never hand-edited.
- **Harness config:** a separate file, `.claude/code-review/eval/harness.yaml`,
  so `config.yaml` stays the beta's. Holds `reps` (default 3), the cost cap in
  reviews per run, the test split, and optional per-case reviewer overrides.
- **Test split:** from 20 bug PRs on, a third of the cases (bug and healthy,
  chosen once by a seeded hash of the case name, then frozen in
  `harness.yaml`) are **test** cases. Reports show test cases as totals only.
  A rule written from a case must be judged on the test totals.
- **Results:** one folder per run under `evals/results/code-review/<run-id>/`,
  through the existing `evals/lib/eval-results-store.ts` pattern: per-review
  raw output, judge verdicts, and a summary JSON. Each run records the git SHA
  of every `.claude/agents/*.md` and `docs/rules/*.md` it used, so a comparison
  can say what changed between two runs.

### Runner (`evals/runner-code-review.ts`, `npm run eval:code-review`)

**The candidate tree** (decided 2026-12-20, design call): the version under
test is the checkout the runner is started from: main for a baseline, the
`/codify` branch for a candidate. Its `.claude/agents/`, `docs/rules/`,
`docs/solutions/` and `CLAUDE.md` are copied over each PR-head worktree before
review, because reviewers read rules and solutions as files: without the
overlay a candidate rule in `docs/rules` would never reach them. The run
records the candidate tree's commit SHA plus a hash of each overlaid file.

For each case:

1. Make a detached worktree at `head` (on U34Bolt when mounted), declare it,
   apply the candidate overlay, and release and remove it when the case is
   done, even on failure.
2. Reviewers: **frozen per case** in `harness.yaml`, chosen when the case is
   saved and shown to the owner with it: `code-reviewer` always, plus domain
   reviewers picked the way AI_WORKFLOW.md → Review Policy picks them (the
   path → rules-domain map from `scripts/lib/path-domains.ts --routing`,
   translated to agents through that section's roster table, then content
   overrides such as a JWT change → `security-auditor`), capped at 3. Freezing
   keeps two runs comparable when the path map changes.
3. Review session (design call: mirror real use, minus memory): `claude -p` in
   the worktree, prompted with the same REVIEW-DISPATCH template real
   dispatches use, filled in for `base..head`, running the agent from the
   overlaid `.claude/agents/`. Project settings and hooks stay on, as in real
   use. **Auto-memory and user-level memory are off**: the owner's memory
   files describe these very bugs and would leak the answer. Reviewers answer
   in their native `file:line — issue — fix` form with CRITICAL / WARNING /
   SUGGESTION; no JSON is asked of them. Read-only tools. Up to 4 reviews at
   once (the project's parallel-agent cap).
4. **One rep = one full roster pass**: every reviewer of the case runs once
   and their findings are merged, deduplicated by place and meaning, as
   `/todo` merges them. `reps` (default 3) full passes per case.
5. Judge each rep: one `claude -p` call (Sonnet) that parses the merged
   findings and matches them to the case's expected findings, one to one, by
   meaning (same defect, same place within a few lines). Unmatched findings on
   a healthy PR are **extras** (noise until labelled), counted once per rep
   after the merge. Unmatched findings on a bug PR are reported separately.

**Severity** (design call, mirrors `/todo`, which ignores suggestions): a
match at CRITICAL or WARNING counts as **caught**; a match only at SUGGESTION
is reported as "raised only as a suggestion" and does not count as caught.
Extras are reported by severity; noise is CRITICAL + WARNING extras.

### Report and compare

- `npm run eval:code-review -- --report [run]`: findings caught (each expected
  finding counts as caught if matched in a majority of its reps), extras per
  healthy PR, errors, run size and wall time. Test cases as totals only.
- `--compare <runA> <runB>`: per-metric difference, plus a chance band from
  rep-to-rep spread (two unchanged runs establish it, as in the beta). Refuses
  to compare a partial run. Says which agent/rule files differ between the two
  runs.
- **Labels:** `--label <real|not_worth_raising> <extra-id>` stores the owner's
  verdict on an extra; later runs reuse it. A real one is offered as a new bug
  case.

### Intake (`--intake`)

Runs `claude code-review eval find` since the last intake date (stored in
`harness.yaml`) and prints the fix → suspect pairs not yet in the set, in app
code first (hook/harness fixes listed separately). The owner and the session
then prove each case and save it with `eval init --add-cases`, as done for the
first six. Nothing is saved automatically.

### The loop, end to end

1. Intake lists new escapes; proven ones are saved as cases.
2. `/codify` proposes where the lesson goes (reviewer prompt, `docs/rules`,
   skill, or a hook only when the pattern is mechanically detectable).
3. Owner approves the change; a run on the branch compares with the last run
   on main.
4. Keep (gain beyond chance, test totals not down), reword, or drop.

**Verdicts before 20 bug PRs** (owner, 2026-12-20): with no test split, the
harness may only say **drop** (the rule adds noise on healthy PRs, or loses a
catch, beyond chance) or **not proven yet**, never keep. A case that a rule
was written from is marked `trained_on: <rule file>` in `harness.yaml` and is
never put in the test split; pr-1895 (`server-reviewer.md:310`) and pr-1249's
race finding (`mobile-reviewer.md:102`) start that way.

### Cost

- One review is one headless session on Sonnet/medium. A run is
  cases × reps × reviewers (~2.3 per case): the first set of 6 cases is about
  40 reviews plus 40 judge calls.
- Before starting, the runner prints the review count and asks for
  confirmation; `--max-reviews N` aborts above N. Started by an agent
  session, it can't answer a prompt: `--yes` skips it, and the agent passes
  it only after the owner's OK in chat for that run (design call). Either way
  the run goes outside the sandbox, so each start needs the owner's yes. The first run doubles as the
  measurement of plan usage per review, which the report records.
- `--sample N` runs N cases (bug and healthy balanced) for a cheap check.

## Left to the builder

- Exact `claude -p` flags for agent selection, tool allow-list, JSON output and
  turn limits; check them with `claude --help` and the Claude Code docs, not
  memory.
- Whether LSP works in a worktree with no `node_modules` (symlink the main
  checkout's, or accept Grep-only and record it in the run).
- Judge prompt wording (the `prompt-engineer` agent reviews it).
- Where per-run raw output lives if large (U34Bolt rule applies over ~100 MB).
- Test layout: pure logic (reviewer choice, matching majority, chance band,
  split) in Vitest; the subprocess layer stays thin.
