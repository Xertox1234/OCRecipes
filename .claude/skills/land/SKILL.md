---
name: land
description: Use when merging a pull request, deciding whether a PR is ready to merge, or cleaning up local/remote branches after merges — especially when told to "just merge it" under time pressure, when a diff seems too small to review, when CI status looks empty or stuck, or when `git branch -d` refuses to delete a branch.
---

# Land — merging PRs and cleaning up after them

## Overview

Merging is the irreversible step: squash-merge to protected `main` auto-deploys to Railway, and un-merging after a deploy is never one line. The ritual below is cheap; skipping a step is how parallel edits get swept into squashes, unreviewed bugs ship, and unmerged work gets deleted.

**Violating the letter of this ritual is violating its spirit.**

## The Ritual (in order)

1. **Review gate** — see below. No merge without a review verdict on the PR's final commits. A PR that changes the native build, an SDK or native dependency, or upload code also needs a completed E2E run on its final head and a `## Platform check` body section (`docs/AI_WORKFLOW.md` → Review Policy → Real-platform check); the merge guard says when.
2. **Clean tree** — `git status --porcelain`. Anything dirty that isn't this PR's work: `git stash push -m "..." -- <paths>` before the merge, `git stash pop` after. A dirty tree at `gh pr merge --squash` sweeps the user's parallel IDE edits into the squash commit (PR #320 incident).
3. **CI truth** — read the checks **of the head SHA**, so the answer cannot be about a superseded commit:

   ```bash
   SHA=$(gh pr view <n> --json headRefOid --jq .headRefOid)   # step 4 REUSES this — never re-derive
   gh api "repos/{owner}/{repo}/commits/$SHA/check-runs?per_page=100" \
     --jq '[.check_runs[]] | length>0 and all(.[]; .conclusion=="success")'
   ```

   - `gh pr checks <n>` is keyed to the PR, not a commit — right after a push it reports the PREVIOUS head's result as if current.
   - Gate on `conclusion`, never `status`: `completed` also covers `failure` and `cancelled`, and a push cancels the prior head's in-flight runs.
   - `length>0` is mandatory — `jq all()` is vacuously TRUE on an empty array, and a squash-merge commit has **zero** check-runs, so a post-merge SHA would otherwise read as green.
   - `per_page=100` because this endpoint paginates and `gh api` does not auto-paginate. Do NOT reach for `--paginate`: it emits one boolean **per page**, silently breaking the conjunction.
   - **Residual — this cannot see a check that has not been created yet.** An unregistered check is absent from `check_runs` entirely (not `conclusion: null`), so 8-of-10-registered-and-all-green reads as `true`. Branch protection still refuses the merge when a _required_ check is missing, but do not **report** "CI green" off this read alone in the minute after a push — re-read once the expected number of checks is present.
   - Full derivation: `docs/solutions/conventions/ci-status-poll-must-pin-to-the-sha-it-claims-2026-08-13.md`.
   - Separately: the legacy commit-status API returns `total_count: 0` on this repo even when CI is fully green — an empty status response there is a measurement artifact, never evidence of anything.

4. **Merge** — once the review gate passes (a verdict on the PR's FINAL head), the tree is clean, and CI is green: run `gh pr merge <n> --squash --delete-branch --match-head-commit "$SHA"` yourself, reusing **step 3's `$SHA`** — do NOT re-derive it here, since a fresh fetch after a later push would simply match itself and defeat the flag. The merge is then _refused_ rather than silently landing a commit that arrived after your green. (A `--auto` merge needs no such flag: GitHub re-evaluates it server-side against the current head. `--match-head-commit` checks head identity only — it is not a CI-state check.) Do NOT stop and hand the merge to the user (user decision 2026-07-16, reaffirmed 2026-07-17: "Claude should be able to merge"). Three carve-outs: **security-labelled PRs** always go to the human for individual review and merge; a guard-eligible `/todo` PR with auto-merge already armed via `gh pr merge --auto` (see `scripts/todo-automerge-guard.sh`) lands itself once CI passes — don't double-merge it; and a **`/todo`-pipeline PR surfaced as guard-`held` / `review-required` / `unknown`** was parked for the human by design (that's why the pipeline routed it here instead of arming auto-merge) — present the readiness assessment and stop, merging only on the user's explicit instruction for that PR. Two standing user instructions count as that instruction: PRs from a `/todo` sweep (2026-09-25) and from `/todo-fast` (2026-10-04) are merged by the agent once this skill's gates pass — security-labelled PRs still excepted, and so is a PR the executor reported `MERGE_ELIGIBLE: held (verifier: …)` (an acceptance criterion not met, owner ruling 2026-11-17): meet the criterion on the branch and re-run the `todo-verifier`, or ask the user. History: PR #626 (2026-07-14) was merged autonomously AND unreviewed — the defect was the missing review verdict, not who typed the merge command; the review gate above is the fix. A PreToolUse hook now backs step 1 on both merge routes: `.claude/hooks/merge-review-guard.sh` DENIES a risk-classified PR (classified by `scripts/todo-automerge-guard.sh --paths-only`) unless a review record exists for the PR's **final head sha** whose file-scope digest matches that PR's changed files and whose findings list is empty and that comes from `code-reviewer` — so dispatch the roster (`docs/AI_WORKFLOW.md` → Review Policy) against final HEAD, handing each reviewer the PR's exact `gh pr diff <n> --name-only` list, or the merge is refused before it runs. (The unrelated `.claude/hooks/merge-approval-guard.sh` was removed 2026-07-15 by explicit user request; this is a different mechanism, not its restoration.) Never run a merge in the same step as `gh pr create`, regardless.
   **Claude Code cloud session:** `gh pr view` and `gh pr merge` are GraphQL and are refused there. Read step 3's `$SHA` with `gh api repos/{owner}/{repo}/pulls/<n> --jq .head.sha`, and merge with `ALLOW_OUTWARD_CLI=1 bash scripts/gh-pr-merge-rest.sh <n> --sha "$SHA"`: it runs `merge-review-guard.sh` on the PR, then squash-merges over REST pinned to that sha. It does not delete the branch. A raw `gh api -X PUT …/pulls/<n>/merge` is denied by the guard — use the script.
5. **Sync** — `git pull --ff-only` on main. A burst of "new" commits arriving is normal fast-forward catch-up, not squash pollution.
6. **Branch sweep** — decision table below, then `git fetch --prune`.
7. **Reconcile** — verify the PR contained only the expected commits (`gh pr view <n> --json commits`); copy any todos archived inside worktrees into the main checkout's `todos/archive/`.
8. **Ledger note** — record what landed, so it survives a compaction:

   ```bash
   bash .claude/hooks/ledger-note.sh VERIFIED "#<n> MERGED <short sha>; main=<short sha>; <open follow-ups>" "gh pr view <n> --json mergeCommit + git log --oneline -1 origin/main"
   ```

   Run it as its own command from the repo or worktree root; a `cd … &&` prefix misses the allow rule. Each field is single-line and at most 500 bytes, so use 7-character SHAs, and when several PRs land together write one row with a range (`#1073–#1106 merged; main=<short sha>`) rather than listing each. Skip it only when nothing merged.

## The Review Gate

"Just merge it" means _land it without me_ — it is permission to execute the merge (step 4), never permission to skip review. The user's deadline binds the user, not the work: they can leave; you review, fix, push, and merge. Only an explicit "skip the review" waives the review gate itself; if review is explicitly skipped, state plainly in your reply that it merged unreviewed. Security-labelled PRs are the exception on both counts: never auto- or agent-merged, always individual human review.

| Rationalization                                                   | Reality                                                                                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| "The user explicitly said merge; reviewing first would defy them" | They asked for the outcome (landed PR), not the shortcut. Review-then-merge delivers the outcome without them present. |
| "It's tiny / not auth / not IAP / not health data"                | Reviews here catch real bugs CI missed (PR #14: 4 findings incl. a race condition; PR #15: 2). Size doesn't exempt.    |
| "A revert is a one-liner if anything surfaces"                    | Merge auto-deploys to production. A bad merge is an incident, not a git command.                                       |
| "CI is green, so review is redundant"                             | CI runs the tests that exist. Review catches the bug no test covers.                                                   |

**Red flags — STOP:** you're about to type `gh pr merge` and no review verdict exists for the PR's CURRENT head (a verdict on an earlier commit does not cover pushes made since) — **this red flag is machine-enforced**, so it arrives as a DENY rather than as a bad merge: the artifact that satisfies it is a review record at `<review-stamp dir>/<final head sha>/<reviewer>.json` (directory from `.claude/hooks/lib/review-stamp-path.sh`), written by the `SubagentStop` hook `.claude/hooks/review-stamp-writer.sh` when a roster reviewer's reply carries the `REVIEWED-SHA:` / `REVIEWED-FILES:` blocks, and it must be **`code-reviewer`'s** record (`agent_type: code-reviewer` — a clean domain-reviewer record alone is denied) reading `verdict: clean` with an empty `unresolved` and a `reviewed_files_digest` equal to the digest of `gh pr diff <n> --name-only`. **Recovery on that DENY:** re-dispatch the roster against the current head, giving each reviewer that exact changed-file list — the reviewers' own replies write the record; a review reporting only WARNINGs writes an `advisory` record (which the gate accepts) only when its last line is exactly `No blocking findings.` — without that line it writes none at all, which denies as "no record". Fixing findings and pushing invalidates the record (it binds one commit), so review LAST. `SKIP_MERGE_REVIEW=1` in the launching shell is the emergency escape, never a step in this ritual. Also: you're citing diff size, CI greenness, or the user's departure as justification for skipping review; the PR carries a `security` label, or reached you as a guard-`held`/`review-required`/`unknown` `/todo` PR without the user's explicit merge instruction, and you're about to merge it yourself — those are the human's.

## Branch sweep

| Signal                                       | Meaning                                               | Action                                                                                                            |
| -------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| upstream `[gone]` in `git branch -vv`        | merged; origin auto-deleted the branch                | verify, then `git branch -D`. NEVER push/resurrect it — it's behind main and a PR from it diffs as a mass revert. |
| PR CLOSED without merge                      | rejection signal                                      | keep local AND remote; surface to the user, never sweep.                                                          |
| `git branch -d` refuses after a squash-merge | SHA-ancestry false alarm (squash rewrote the commits) | `git cherry main <branch>` — all `-` means the content landed → `-D` is safe.                                     |
| never pushed, unmerged                       | the only copy in existence                            | keep unless `git cherry` proves it landed.                                                                        |

Verification ladder, weakest → strongest: (1) `git cherry main <branch>` all `-` → (2) named squash commit on main (`git log --oneline main | grep '(#<pr>)'`) → (3) `git grep` shows the change live on main. Climb at least rung 1 before any `-D`; for safety-relevant code, climb all three.

**Rung 1 doesn't apply to a branch with multiple commits squashed together.** `git cherry` compares per-commit patch-ids; a squash that combines N pre-existing commits (e.g. a `-B <local>` branch created from a remote PR head, then one more commit added on top) into ONE commit on `main` gives every individual commit a patch-id that matches nothing — `git cherry` reports all of them `+` (not found), never `-`, even though the content fully landed. This isn't the "false alarm" `-`-when-you-expected-`+` case the ladder above describes — it's the opposite surface (all `+`) on a genuinely-landed branch, and it's easy to misread as "nothing landed, don't delete." When a branch has more than one commit relative to its point of divergence from `main`, skip straight to rung 2 or 3.

## Common mistakes

- Concluding "no CI" or "CI stuck" from an empty commit-status response.
- Reporting CI from a poll that was armed _before_ your last push. It describes the superseded head, and the push cancels that head's in-flight runs — so "everything finished" is satisfied by cancelled work. Stop and re-read against the current SHA after every push, and cite the SHA when you report ("green on `abc1234`", not "green") so a stale claim is falsifiable.
- Merging over a dirty tree, or blanket `git add -A` while the user works in parallel.
- Bulk-deleting branches without per-branch PR-state verification (`gh pr list --state all --json headRefName,state`).
- Treating post-merge fast-forward catch-up commits as evidence the squash swept extra content.
- Merging without a review verdict on the PR's final head (PR #626 incident, 2026-07-14 — merged autonomously and UNREVIEWED; the review gate, not human-executed merges, is the fix).
- Forgetting a draft PR must be promoted (`gh pr ready <n>`) before `gh pr merge` will go through — the GraphQL "still a draft" error is this, not a permissions problem.
