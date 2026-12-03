#!/usr/bin/env bash
# Squash-merge a PR over REST — the merge route for a Claude Code cloud session.
#
#   ALLOW_OUTWARD_CLI=1 bash scripts/gh-pr-merge-rest.sh <pr-number> --sha <40-hex head sha>
#
# Why this exists. `gh pr merge` goes through GraphQL, which a cloud session is refused
# (HTTP 403). The REST route (`gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge`) works, but
# .claude/hooks/merge-review-guard.sh denies it: that guard deliberately resolves a PR number
# only from `gh pr merge`'s own argument shape, never out of a URL path. So an approved,
# reviewed, green PR could not be merged from a cloud session at all (#2211, 2026-12-03).
#
# What it does, in order — each step ends the script on failure, before any merge:
#   1. Takes the PR number as a plain all-digits argument, so nothing is parsed out of a path.
#   2. Requires ALLOW_OUTWARD_CLI=1, the same acknowledgement guard-outward-cli.sh demands for
#      an immediate (non---auto) `gh pr merge`.
#   3. Requires the PR to be open, not a draft, with GitHub's own mergeable_state "clean"
#      (no conflict, required checks green), and its current head to BE the given sha (the
#      sha CI was read against). `gh pr merge` refuses a blocked PR client-side; the REST
#      route has no such check, and this token is a repository admin, so without this only
#      branch protection's enforce_admins setting would stand between a red PR and main.
#   4. Runs merge-review-guard.sh on the canonical `gh pr merge <n> --squash …` payload — the
#      shape it is built to read — and continues only on a clean allow: rc 0 and either no
#      output or one JSON object carrying no decision other than "allow". Anything else
#      (a deny, an "ask", unreadable output, a non-zero exit, a missing guard) refuses.
#   5. Merges with `sha=<sha>`, so GitHub itself refuses if the head moved after step 3.
#
# SKIP_MERGE_REVIEW and REVIEW_STAMP_ROOT are removed from the guard's environment: a hook
# run takes them only from the shell that launched Claude Code, and passing them through here
# would let the caller self-authorize by prefixing an assignment (skip the gate, or point it
# at another directory of review records). An emergency skip therefore does not apply to this
# route; merge from the GitHub page instead.
#
# The repository is this checkout's (`{owner}/{repo}` resolved by gh from the script's own
# root, which is also where the guard classifies from) — there is no --repo, and a GH_REPO
# in the environment is refused, because gh would fill the placeholders from it.
#
# Limit: the guard that runs is the copy in the script's own checkout. In a local linked
# worktree that is the worktree's copy, not the project directory's copy a hook run uses, so
# a branch that edits the guard is judged by its own edit. In a cloud session there is one
# checkout and the two are the same file.
set -uo pipefail

die() { printf 'gh-pr-merge-rest: %s\n' "$*" >&2; exit 1; }
USAGE='usage: ALLOW_OUTWARD_CLI=1 bash scripts/gh-pr-merge-rest.sh <pr-number> --sha <40-hex head sha>'

[ "$#" -eq 3 ] || die "$USAGE"
PR="$1"
[ "$2" = "--sha" ] || die "$USAGE"
SHA="$3"
case "$PR" in ''|0*|*[!0-9]*) die "the PR number must be all digits with no leading zero. $USAGE" ;; esac
case "$SHA" in *[!0-9a-f]*) die "the sha must be 40 lowercase hex characters. $USAGE" ;; esac
[ "${#SHA}" -eq 40 ] || die "the sha must be 40 lowercase hex characters. $USAGE"

[ "${ALLOW_OUTWARD_CLI:-}" = "1" ] \
  || die "this merges PR #$PR immediately. Re-run with ALLOW_OUTWARD_CLI=1 in front once the review gate, a clean tree and green CI on $SHA are confirmed (.claude/skills/land)."

[ -z "${GH_REPO:-}" ] \
  || die "GH_REPO is set ($GH_REPO), which would retarget every gh call here to that repository. Unset it; this script merges in its own checkout's repository only."

command -v gh >/dev/null 2>&1 || die "gh is not on PATH."
command -v jq >/dev/null 2>&1 || die "jq is not on PATH."

case "${BASH_SOURCE[0]}" in */*) HERE="${BASH_SOURCE[0]%/*}" ;; *) HERE=. ;; esac
ROOT="$(cd "$HERE/.." && pwd)" || die "could not resolve the repository root."
GUARD="$ROOT/.claude/hooks/merge-review-guard.sh"
[ -f "$GUARD" ] || die "merge-review-guard.sh is missing at $GUARD, so PR #$PR cannot be classified. Refusing."
cd "$ROOT" || die "could not enter $ROOT."

PR_JSON=$(gh api "repos/{owner}/{repo}/pulls/$PR") || die "could not read PR #$PR over REST."
HEAD=$(jq -r '.head.sha // empty' <<< "$PR_JSON" 2>/dev/null) || HEAD=""
[ -n "$HEAD" ] || die "PR #$PR has no readable head sha."
[ "$HEAD" = "$SHA" ] \
  || die "PR #$PR's head is $HEAD, not $SHA. Re-read CI and the review against the current head, then pass that sha."
PR_STATE=$(jq -r '.state // empty' <<< "$PR_JSON" 2>/dev/null) || PR_STATE=""
PR_DRAFT=$(jq -r 'if .draft == false then "false" else "true" end' <<< "$PR_JSON" 2>/dev/null) || PR_DRAFT="true"
PR_MERGEABLE=$(jq -r '.mergeable_state // empty' <<< "$PR_JSON" 2>/dev/null) || PR_MERGEABLE=""
[ "$PR_STATE" = "open" ] || die "PR #$PR is not open (state: ${PR_STATE:-unreadable})."
[ "$PR_DRAFT" = "false" ] || die "PR #$PR is a draft (or its draft flag is unreadable). Mark it ready for review first."
case "$PR_MERGEABLE" in
  clean) ;;
  unknown) die "GitHub has not computed PR #$PR's mergeable state yet (unknown). Wait a few seconds and re-run." ;;
  *) die "PR #$PR is not mergeable as it stands (mergeable_state: ${PR_MERGEABLE:-unreadable}) — a conflict, a failing or pending required check, or a missing review. This script never merges past that." ;;
esac

PAYLOAD=$(jq -n --arg c "gh pr merge $PR --squash --match-head-commit $SHA" \
  '{hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: {command: $c}}') \
  || die "could not build the guard payload."
GUARD_OUT=$(env -u SKIP_MERGE_REVIEW -u REVIEW_STAMP_ROOT bash "$GUARD" <<< "$PAYLOAD")
GUARD_RC=$?
[ "$GUARD_RC" -eq 0 ] || die "merge-review-guard ended with rc $GUARD_RC and no decision. Refusing."
if [ -n "$GUARD_OUT" ]; then
  # One JSON OBJECT, and not the legacy top-level {"decision": ...} shape: anything else
  # (null, a string, an array, several documents) is not an answer this script can read.
  DECISION=$(jq -er 'if type == "object" and (has("decision") | not)
      then (.hookSpecificOutput.permissionDecision // "none") | tostring
      else error("shape") end' <<< "$GUARD_OUT" 2>/dev/null) \
    || die "merge-review-guard's answer is not a JSON object this script can read. Refusing."
  case "$DECISION" in
    none|allow) ;;
    *)
      REASON=$(jq -r '.hookSpecificOutput.permissionDecisionReason // empty' <<< "$GUARD_OUT" 2>/dev/null) || REASON=""
      die "merge-review-guard did not allow this merge (decision: $(printf '%s' "$DECISION" | tr '\n' ' ')). ${REASON}"
      ;;
  esac
  NOTE=$(jq -r '.hookSpecificOutput.additionalContext // empty' <<< "$GUARD_OUT" 2>/dev/null) || NOTE=""
  if [ -n "$NOTE" ]; then printf '%s\n' "$NOTE"; fi
fi

RESULT=$(gh api -X PUT "repos/{owner}/{repo}/pulls/$PR/merge" -f merge_method=squash -f "sha=$SHA")
MERGE_RC=$?
if [ "$MERGE_RC" -ne 0 ]; then
  die "GitHub refused the merge of PR #$PR (gh rc $MERGE_RC): $RESULT"
fi
MERGED=$(jq -r '.merged // false' <<< "$RESULT" 2>/dev/null) || MERGED=""
MERGE_SHA=$(jq -r '.sha // empty' <<< "$RESULT" 2>/dev/null) || MERGE_SHA=""
[ "$MERGED" = "true" ] || die "GitHub did not report PR #$PR as merged: $RESULT"
printf 'merged PR #%s at %s -> %s\n' "$PR" "$SHA" "$MERGE_SHA"
