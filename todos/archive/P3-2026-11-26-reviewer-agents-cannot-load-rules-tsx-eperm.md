---
title: "Review subagents cannot load the binding rules: tsx fails with EPERM in their sandbox"
status: done
priority: low
created: 2026-11-26
updated: 2026-11-29
assignee:
labels: [deferred, harness]
github_issue:
---

# Review subagents cannot load the binding rules: tsx fails with EPERM in their sandbox

## Summary

The review dispatch prompt tells each reviewer to run
`npx tsx scripts/lib/path-domains.ts --typescript-crosscut <files>` to learn which
`docs/rules/*.md` files bind the diff. Inside the reviewer's sandbox `tsx` cannot create its
IPC pipe (`listen EPERM ... /tmp/claude-501/tsx-501/<pid>.pipe`), so the command fails. Most
reviewers then skip the rules files entirely and judge from the code alone.

## Background

Seen on every review of the coach chat audit bundle H PRs on 2026-11-26 (#2069, #2070, #2072,
#2073, #2075, #2076): code-reviewer, server-reviewer, ai-reviewer and mobile-reviewer each
reported the EPERM and said the rules were not loaded. One security-auditor run did read them.
The main session hits the same error running `npx tsx` sandboxed; it works with the sandbox off.

## Acceptance criteria

- [x] A reviewer dispatched with the standard prompt gets the rules domain list for its files
      without a sandbox failure (for example: precomputed by the dispatcher and passed in the
      prompt, a plain-node entry point that needs no tsx IPC, or the pipe directory allowed).
- [x] A reviewer that still cannot get the list says so and reads the rules for the obvious
      domains of its paths instead of skipping them.

## Notes

Medium/Low per CLAUDE.md, so filed as a todo. Not a `.claude/hooks/**` finding: the prompt
text comes from the review-dispatch mod, the failure is the subagent sandbox.

## Resolution (2026-11-29)

Reproduced with the sandbox on: `npx tsx scripts/lib/path-domains.ts --typescript-crosscut
server/lib/ai-safety.ts` fails with `Error: listen EPERM: operation not permitted
/tmp/claude-501/tsx-501/54847.pipe` (tsx's CLI IPC server). Plain `node` runs the file with
Node 24's built-in type stripping (the file has no imports; CI and `engines` are Node 24) and
needs no pipe: in the same sandbox it printed `api, architecture, security, typescript`.

- `docs/AI_WORKFLOW.md` dispatch template (the text the review-dispatch mod expands): the rules
  step now runs `node --no-warnings "<WORKTREE>/scripts/lib/path-domains.ts" --typescript-crosscut
<those files>`, and a reviewer whose command fails says so and reads the rules for the paths'
  obvious domains (listed) instead of skipping them.
- `scripts/__tests__/review-dispatch-template.test.ts` pins the plain-node command, the absence of
  `npx tsx`, and the fallback sentence; the filled-in command still runs and prints the domains.
  Red: 3 failed / 1 passed; green: 4 passed.
- `code-reviewer`, `server-reviewer`, `ai-reviewer`, `mobile-reviewer` and `security-auditor`
  agent files carry the same command and fallback in two sentences, for dispatches that do not use
  the template; `todo-executor.md` Step 3b uses the plain-node command.
- `.claude/skills/codify/SKILL.md` Step 1 still uses `npx tsx` and is write-protected: recorded in
  `docs/harness-residuals.md` with the replacement command.

Agent-file edits take effect on session reload; a live sandboxed reviewer dispatch was not run here.
