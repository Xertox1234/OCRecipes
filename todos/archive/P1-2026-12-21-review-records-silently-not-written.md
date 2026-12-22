---
title: "Review records silently stop being written, so the merge guard blocks reviewed PRs"
status: done
priority: high
created: 2026-12-21
updated: 2026-12-22
assignee:
labels: [harness, merge-gate]
github_issue:
human_led: true
blocked_reason: "Owner asked to address this themselves (2026-12-21); the fix touches .claude/hooks, which agents cannot edit"
---

# Review records silently stop being written, so the merge guard blocks reviewed PRs

## Summary

`code-reviewer` runs finish normally and hand back a correct report, but
`.claude/hooks/review-stamp-writer.sh` writes no record. `merge-review-guard.sh` then refuses
the merge as "no review record", and the agent has no way forward but to hand the merge to the
owner. This has to stop happening: it turns every merge into a manual step and wastes review runs.

## Background — what happened on 2026-12-21 (PR #2431)

- PR #2431 (meal baseline, one JSON file) had CI fully green: 17/17 on head
  `a8410cd6062a18c5f8abe6558fc105d9c8762c0f`.
- `ALLOW_OUTWARD_CLI=1 gh pr merge 2431 --squash --delete-branch --match-head-commit a8410cd…`
  was denied: "no review record exists for head a8410cd".
- Three `code-reviewer` runs reviewed that head in this session: one before a compaction and
  two after. All three used the exact REVIEW-DISPATCH prompt, and all three were background
  (async) dispatches. Each of the two later ones:
  - returned exactly one SubagentHandback, with no wrapper text after it;
  - started with `REVIEWED-SHA: a8410cd6062a18c5f8abe6558fc105d9c8762c0f` and a
    `REVIEWED-FILES:` block holding the single changed path;
  - had one finding line starting with the warning tag, and ended with the line
    `No blocking findings.`. Under the contract that should record `advisory`, which the gate accepts.
- No directory exists for that head under `/tmp/ocrecipes-review-stamps-07d4e12e42b1/`
  (checked with `review_stamp_dir` from `.claude/hooks/lib/review-stamp-path.sh`).
- The newest record in that folder is dated 2026-12-21 14:51 CST (head `3696173`, PR #2430).
  Nothing has been written since, although at least three reviewer runs finished after that time.
- The `SubagentStop` matcher in `.claude/settings.json` still lists `code-reviewer` and runs
  `review-stamp-writer.sh` with a 10 s timeout.
- Shortly before, the same flow worked: #2429 (evening of 12-20) and #2430 (12-21) merged
  after a review.
- The empty head directories with a 00:00 mtime in the stamp folder are unrelated: they are
  older directories whose records the nightly `/tmp` cleaner (`/usr/libexec/tmp_cleaner`,
  3-day age) removed.

The cause is unknown. This symptom has happened before: see `docs/harness-residuals.md`, the
entry headed `(#1541)` and the two after it. The cause found then was the hook running before
the hand-back reached the transcript. #1618 fixed that with a 5 s poll, and the entry was
reopened on 2026-11-30. Start there. Candidates to check first:

1. Does the hook fire at all for async (background) dispatches in the current Claude Code
   build? Add a one-line append-only trace (time, agent_type, whether
   `last_assistant_message` and `agent_transcript_path` are set) and dispatch one throwaway review.
2. If it fires: which `exit 0` path does it take? The handback-substitution block
   (guards a/b/c, residual 6) is the prime suspect. With an empty `last_assistant_message`
   and an empty final text, check whether the transcript fallback and the handback extraction
   still find the `SubagentHandback` tool_use under the current transcript schema. The field
   names or nesting may have changed.
3. The 10 s timeout: does the writer exceed it on a large transcript (jq `-s` over the whole
   file)? The #1618 poll uses up to 5 s of that budget, and a timeout fails silently.

## Acceptance Criteria

- [x] Root cause identified and written down here (which path drops the record, with the
      measured evidence). See "Root cause" below.
- [x] A background `code-reviewer` dispatch that hands back a clean or advisory report for a
      PR head writes `<stamp dir>/<head sha>/code-reviewer.json`. Prove it on a real dispatch,
      not only on a constructed payload.
      Done: #2434's advisory review on the live fixed hook wrote
      `f359b5d…/code-reviewer.json`, `verdict: advisory` (2026-12-22T03:10:16Z, CC 2.1.354).
- [x] When the writer decides NOT to write a record, it says why somewhere an agent can see
      (for example a one-line reason in a log file next to the stamp dir). Then a silent "no
      record" can be diagnosed in seconds instead of by re-running reviews.
      Done: every no-record exit except the two that cannot resolve the stamp root appends one
      line to `<stamp root>/skipped.log`
      (time, agent, sha, reason code, transcript name); cases 86-91.
- [x] A regression test in the hook's self-test covers the transcript shape seen on 2026-12-21
      (cases 81-85 in `test-review-stamp-writer.sh`).

## Root cause (2026-12-21)

Claude Code 2.1.354 fills `last_assistant_message` with the hand-back body itself. The writer's
guard (c) then read every hand-back body as a possible PRIOR objection, the delivered one
included, so an advisory report's own `[WARNING]`/`[SUGGESTION]` lines vetoed its own record.
Clean reports carry no severity word, so they still stamped (14:51); all 9 earlier code-reviewer advisory
records were written under versions before 2.1.354. Evidence: a watcher outside the sandbox saw the writer run
for under 0.2 s with the hand-back already in the transcript; replaying the failing transcript
stamps `advisory` with the field null and writes nothing with the field set to the hand-back
body. Fixed by excluding the delivered body from `HB_BODIES` by value, as `PRIOR_REPORTS`
already did. Full entry: `docs/harness-residuals.md`, "HIT IN REAL USE 2026-12-21".

Still open: the real-dispatch proof for an ADVISORY review. #2431's re-review on the fixed hook
(2026-12-22) came back clean, which stamped under the old hook too, so it proves nothing about
this fix. The next advisory `code-reviewer` run settles it: a `code-reviewer.json` with
`verdict: advisory`, or a `skipped.log` line naming the exit taken.

## Implementation Notes

- Agents cannot edit `.claude/hooks/**` in the MAIN checkout (sandbox deny-write); a worktree
  copy is editable, which is how #2433 and #2434 were done once the owner asked the agent to fix it.
- CLAUDE.md routes hook findings to `docs/harness-residuals.md`. The owner asked for a todo
  explicitly, so this lives here. Add a residuals pointer too if that helps.
- PR #2431 itself was reviewed twice with nothing blocking. Merge it by hand or after this fix.

## Scope Contract

- **Mechanisms to use:** the existing review-stamp writer and guard; a log line, no new gate.
- **Files in scope:** `.claude/hooks/review-stamp-writer.sh`, its tests, `.claude/settings.json`
  (only if the hook registration is the cause), `docs/harness-residuals.md`.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Risks

- The writer is fail-closed by design. Any fix must not let a review that withheld consent
  (objection in the delivered text, two handbacks) write a clean record. Keep guards (a)–(c).

## Updates

- 2026-12-22: Fixed in #2433 (cause: Claude Code 2.1.354 puts the hand-back body in
  `last_assistant_message`, and guard (c) read the review's own WARNING lines as a prior
  objection) and #2434 (skip-reason log). Proven on a real advisory dispatch (criterion 2).

### 2026-12-21

- Initial creation, after PR #2431 was blocked despite two non-blocking post-compaction reviews.
