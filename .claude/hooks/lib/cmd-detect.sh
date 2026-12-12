#!/usr/bin/env bash
# Shared, quote-AWARE command detection for the PR/commit matcher hooks
# (pr-preflight-guard.sh, commit-verify.sh, pr-verify.sh) and the git-state hooks
# (core-bare-guard.sh, drift-detect.sh, drift-detect-update.sh, branch-preflight.sh).
# SOURCE this file; it defines functions, runs nothing on its own.
#
# WHY THIS EXISTS (2026-07-18 harness audit + /code-review of PR #662):
#   Shell quoting is CONTEXT-SENSITIVE — a `'` inside a "…" span is a literal, and a
#   `"` inside a '…' span is a literal. The previous per-hook fix stripped quoted spans
#   with three INDEPENDENT sed substitutions (s/\\["']//g; s/'…'//g; s/"…"//g). Three
#   context-free substitutions cannot express one context-sensitive grammar, so a lone
#   apostrophe inside a double-quoted word (e.g. `echo "don't" && gh pr create …`) was
#   mistaken for a single-quote delimiter and "glued" across the real command, deleting
#   it — a silent ALLOW on the deny gate. The only correct primitive is a SINGLE
#   left-to-right scan that tracks quote state. This file owns that scan ONCE, so the
#   three hooks stop re-deriving (and re-breaking) it. See
#   docs/solutions/logic-errors/quote-strip-escape-glue-hides-real-command-2026-07-18.md
#
# DOCUMENTED RESIDUALS (guardrail, not a sandbox — a determined bypass is always
# possible; that is what the SKIP_* env bypasses are for):
#   * Arg-taking command-position wrappers are NOT skipped: `timeout 30 gh pr create`,
#     `nice -n 10 …`, `sudo -u x …`. A regex `(word )*` prefix cannot parse each
#     wrapper's own argument grammar without matching the malformed `timeout gh pr
#     create` while the valid `timeout 30 …` still slips past — which would re-create
#     the exact false-coverage this refactor deletes. Only the zero-arg / assignment
#     forms (`env NAME=v`, `command`, `builtin`, `exec`, `nohup`, `setsid`) are skipped.
#   * $'…' ANSI-C quoting has its OWN scan state as of 2026-08-16. It previously
#     reused the plain single-quote state, and the note here claimed that "errs
#     toward OVER-blanking = the deny side". That claim was false in BOTH
#     directions and the construct was a total bypass, on main and every branch
#     commit before the fix — verified by running:
#       - the `$` sigil survived, so `$'eas' update` rendered as `$eas update`,
#         which no command-position anchor matches: silent ALLOW on every gate;
#       - `\'` inside the span was read as a CLOSER, but bash treats it as a
#         literal apostrophe. The span ended early and the trailing quote
#         re-opened one that swallowed the rest of the command, so the one-token
#         prefix `echo $'it\'s ok'; ` hid EVERY deny family — and in the other
#         direction forged a standalone `--auto` token that GRANTED
#         guard-outward-cli's immediate-merge carve-out.
#     Pinned in test-cmd-detect.sh and test-guard-outward-cli.sh. The lesson worth
#     keeping: "errs toward the deny side" is a claim about behaviour and needs a
#     test, not a comment.
#   * A keyword character split by a BACKSLASH — `g\h pr create`, and the leading
#     `\gh pr create` alias-bypass idiom — still defeats detection: neither
#     rendering UNESCAPES, they only hide. The mechanism differs between the two,
#     which matters when reasoning about a specific case: cmd_bare blanks to
#     SPACES (`e\as update` -> `e  s update`) while cmd_words substitutes the
#     placeholder (`exxs update`). Either way the keyword is broken, and it is out
#     of scope — that is the SKIP_* bypass's job. Note this also means a deny-only
#     flag scan can MISS a spelling (`--ad\min` is a real `--admin` to gh); such a
#     scan can only fail to ADD a deny, never grant one.
#   * A whitespace-bearing QUOTED FLAG VALUE is unmatchable, because the space
#     inside the span becomes the placeholder: `gh api -X" PUT"` renders as
#     `-XxPUT`. Not a working bypass (Go's HTTP client rejects a method token
#     containing a space, so the call fails rather than mutating), but it belongs
#     in this list beside the quoted flag forms that ARE covered.
#   * A keyword split by a QUOTE — `g"h" pr create`, `gh pr "create"` — USED to defeat
#     detection for the same reason, and no longer does: `cmd_words` below reproduces
#     the argv the shell actually builds, and every command-position-anchored matcher
#     reads it. The old note here claimed rejoining was impossible because it "would
#     re-introduce the `echo "gh pr create"` false match" — that turned out to be
#     wrong. The command-position ANCHOR is what suppresses that mention; blanking is
#     load-bearing only for SEPARATORS inside a span, which cmd_words preserves.
#     Verified by running, 2026-08-16: `bash scripts/run-hook-tests.sh` stayed green
#     across all 34 suites. See test-cmd-detect.sh for the per-rendering pins.

# Command-position building blocks, shared by the STRICT matchers (guard + commit).
# Separator class opens a command: start-of-line (grep's ^ is per-line, so newline-
# separated compounds are covered), or after ; & | ( ` { ! — a brace-group `{ ... }`
# executes its body in the CURRENT shell (no subshell), a backtick span runs its
# contents as a command substitution, and `!` negates a pipeline's exit status without
# preventing it from running: all three are real command positions, not just the four
# operators this class originally covered (found by /code-review of PR #850, 2026-08-17,
# and empirically reproduced — see
# docs/solutions/logic-errors/cmd-position-anchor-missed-brace-backtick-bang-boundaries-2026-08-28.md).
# The prefix then skips any run of env-assignments (NAME=value) and bare command-position
# runner words that take no intervening args. Assignment value class is `*` (not `+`): a
# quote-blanked value can leave `NAME= `. Trailing class closes the token: whitespace, a
# subshell `)`, one of the same ; & | ` operators (a verb with no trailing space before a
# separator, e.g. `git commit;date`, was previously invisible), `{`/`}` (AC-required
# defense-in-depth for this todo, wider than guard-outward-cli.sh's own `_OUT_POS_SUFFIX`,
# which omits them — `}` cannot follow a verb as a REAL brace-group close since bash
# requires a preceding `;`/newline there, so this is belt-and-suspenders, not a live gap),
# or EOL. Mirrors guard-outward-cli.sh's `_OUT_POS_PREFIX`/`_OUT_POS_SUFFIX` opener
# treatment (already correct) MINUS its shell-keyword absorber (then/do/else/elif/time) —
# out of scope for this todo's character-class-only fix.
#
# KNOWN RESIDUAL (harmless): widening `{`+`}` together also makes a bash parameter
# expansion whose variable name equals a matched verb, e.g. `${git}` or `${git commit}`,
# satisfy the anchor (`{` opens, `}` closes) even though the expansion merely reads a
# variable — it does not invoke anything by itself. This is NOT limited to `cmd_is_git`:
# every anchored matcher can fire this way (`cmd_is_git_commit`, `cmd_is_git_head_mover`,
# `cmd_is_gh_pr_create`, etc. all confirmed — the anchor matches rendered TEXT, not valid
# bash syntax, and `${verb subcommand}` is not valid parameter-expansion syntax to begin
# with, so this never corresponds to a real invocation). It stays harmless for every
# DENY-shaped consumer (pr-preflight-guard.sh, branch-preflight.sh check 1 —
# over-triggering on non-executing text is the safe direction for a deny gate) and every
# advisory-only consumer (core-bare-guard.sh's `cmd_is_git` — always exits 0, never
# denies, so a spurious match costs at most a redundant, idempotent
# `git config core.bare false`). One consumer is neither: `drift-detect-update.sh`'s
# `cmd_is_git_head_mover` call WRITES a HEAD baseline on a match rather than denying —
# a spurious `${git commit}`-shaped match there is SUPPRESSIVE, not safe-direction (it
# can refresh the baseline to the current SHA without a real HEAD-moving op, narrowing
# the window in which a genuinely external drift would be noticed). Exploiting it
# requires literal `${verb subcommand}`-shaped text with no real invocation, unlikely by
# accident — noted rather than treated as blocking.
#
# A REDIRECTION joined the prefix's absorber run on 2026-09-01. Bash permits a redirect
# ANYWHERE in a simple command, including BEFORE the command word — `2>/dev/null git
# commit -m x` really does run git (verified by execution: a function printing its argv,
# invoked with a leading redirect, still receives them). The prefix previously absorbed
# only env-assignments and zero-arg runner words, so every matcher in this file silently
# ALLOWED that shape. The operator pattern is `_CMD_REDIR` below — deliberately the SAME
# text cmd_git_branch_create_segment deletes with, because `&>` and `>|` were each a
# separate CRITICAL there and a second, subtly-different redirect pattern in this file is
# a fresh instance of the same bug surface.
_CMD_REDIR='([0-9]*|[{]([A-Za-z_][A-Za-z0-9_]*|[0-9]+)[}][[:space:]]*)?&?[<>]+&?[|!]?[[:space:]]*[^[:space:];&|)`]+'
# An assignment with a redirect GLUED to it (`a=> x tool`, `a=b>x tool`; rows GA2, security
# review of GA) is the assignment, then the redirect and its target: bash ends the word at the
# operator. The plain assignment alternative read `a=>` as one word, so the target `x` took the
# command position and the tool word went unseen. Added BESIDE that alternative, which still
# takes `a=>` alone, so it can only add matches.
_CMD_POS_PREFIX='(^|[;&|(`{!])[[:space:]]*(([A-Za-z_][A-Za-z0-9_]*=[^[:space:]<>]*'"$_CMD_REDIR"'|[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*|env|command|builtin|exec|nohup|setsid|'"$_CMD_REDIR"')[[:space:]]+)*'
# `<` and `>` joined the closer set on 2026-09-01: a verb GLUED to a redirect
# (`git checkout>&2 -b foo`, `git commit>log`) is a real invocation — bash always splits at
# the operator, no space required — but stage 1's anchor rejected it, so the command was
# invisible before the redirect-deleting sed downstream ever ran. `&>` slipped through only
# because `&` was already a closer, which is exactly why this gap survived the `&>` fix in
# the branch below this one. Neither character can be part of a real unquoted verb word, and
# cmd_words neutralises a QUOTED one to the placeholder, so this can only add REAL matches.
_CMD_POS_SUFFIX='([[:space:]]|[);&|`{}<>]|$)'

# _CMD_GIT_GLOBALS — the option run BETWEEN `git` and its subcommand. Every matcher below
# used to model exactly one global, `-c key=value`, so ALL of these reported "not a git
# commit" for a real one (measured 2026-09-01, all four cmd_is_git_* predicates):
#
#     git -C /path commit      git --no-pager commit      git --git-dir=/x commit
#     git --literal-pathspecs commit                      git 2>/dev/null checkout -b foo
#
# The blindness mattered most for `-C`, which is the spelling CLAUDE.md itself prescribes
# for worktree sessions, so the common form was the invisible one. Grammar deliberately
# mirrors git-safety.sh's MUTATING_GIT_SEG_RE: the arg-taking globals named explicitly,
# then a generic single-token `-…` catch-all, so an unmodeled no-arg global still reaches
# the verb. Widening a matcher can only ADD matches, which is the safe direction for every
# DENY consumer here; the one consumer where over-matching is suppressive rather than safe
# (drift-detect-update.sh's baseline write) is discussed in the residual note above.
#
# INHERITED RESIDUAL, same as git-safety.sh's: an unmodeled SEPARATE-arg global
# (`git --namespace foo commit`) has its argument mis-read as the verb, so the match is
# lost — a false NEGATIVE, never a false positive. The explicitly-named list is what keeps
# the two globals that actually appear in this repo (`-c`, `-C`) out of that residual.
#
# The redirect alternative takes `[[:space:]]*`, not `+`: `git>log commit` is a real
# invocation (bash splits at the operator with no space required), so requiring a space
# would leave a hole the `-`-flag alternatives do not have.
# _CMD_GIT_ARGVAL — the VALUE SLOT of a separate-arg global (`-C <path>`), spelled so a
# REDIRECT may sit between the flag and its value and so the value itself can never BE one.
# Both halves are load-bearing and neither closes the route alone:
#   * `([[:space:]]*<redirect>)*` admits the interposed operator. The shell removes a
#     redirect from the word list wherever it sits, so `git -C >out /MAIN commit -m x` really
#     runs with argv `[-C] [/MAIN] [commit] [-m] [x]` — a main mutation (argv measured with a
#     shim under bash 5.3.15 and zsh 5.9, not reasoned from the grammar).
#   * the value class is `[^[:space:]<>]+`, not `[^[:space:]]+`. The old class CONSUMED `>out`
#     as the value of `-C`, leaving a bare `/MAIN` token that no alternative absorbs, so the
#     whole segment failed to match and the worktree contract was never checked. An unquoted
#     token containing `<`/`>` cannot be a value in any real shell — the shell would have split
#     it there — so excluding those two characters removes no legitimate spelling. A value
#     GLUED to a redirect (`git -C /a>b commit`) still matches: `/a` is the value and `>b` is
#     absorbed by the redirect alternative of the enclosing group.
#     THE EXCEPTION, and the reason the class is not simply `[^[:space:]<>]+`: a BACKSLASH-
#     ESCAPED operator IS a legitimate unquoted value character. `git -c a.b=c\> -C <main>
#     commit` really does pass `a.b=c>` in argv (measured with a shim under bash 5.3.15 and
#     zsh 5.9, and real git accepts the value), so the sentence above -- that an unquoted token
#     containing `<`/`>` cannot be a value in any real shell -- is TRUE only of an UNESCAPED
#     one. A regex cannot see the escape unless it is spelled, so `\\[<>]` is spelled here.
#     Without it `git 2>/dev/null -c a.b=c\> -C <main> commit` stops matching: the hand-written
#     fallback cannot absorb the leading redirect, so the union does not rescue that row and
#     the miss is a DENY->ALLOW on its own, independent of the tokenizer.
# Tightening a value class is normally the SUBTRACTIVE direction on a deny gate; it is safe
# here only because the redirect alternative re-absorbs everything the class gives up, which
# was verified by differential rather than argued — see the PR body.
_CMD_GIT_ARGVAL='([[:space:]]*'"$_CMD_REDIR"')*[[:space:]]+([^[:space:]<>]|\\[<>])+'
_CMD_GIT_GLOBALS='(([[:space:]]+(-C'"$_CMD_GIT_ARGVAL"'|-c'"$_CMD_GIT_ARGVAL"'|--git-dir'"$_CMD_GIT_ARGVAL"'|--work-tree'"$_CMD_GIT_ARGVAL"'|-[^[:space:]]+))|([[:space:]]*'"$_CMD_REDIR"'))*'

# _CMD_GH_GLOBALS — the same slot for `gh`: the option run BETWEEN `gh` and its namespace.
# The `gh` needles below carried NONE of the treatment _CMD_GIT_GLOBALS gave the git ones in
# #898, so every one of them spelled the gap as a bare `[[:space:]]+` and went blind to:
#
#     gh -R owner/repo pr merge 42        gh --repo=owner/repo pr merge 42
#     gh -Rowner/repo pr merge 42         gh 2>/dev/null pr merge 42
#
# cobra strips flags while resolving the subcommand and the `pr` group registers
# `-R`/`--repo` via cmdutil.EnableRepoOverride, so the root-position spelling is a FUNCTIONAL
# invocation, not a parse error (measured against the real binary, 2026-09-13). It reached
# merge-review-guard.sh's `[ "$SUB" = "merge" ] || exit 0` check as "not a merge" — a silent allow of an unreviewed merge,
# including one retargeted at THIS repository, and it skipped pr-preflight-guard.sh's stamp
# gate as well. See todos/archive/P0-2026-09-13-repo-retarget-flag-in-root-position-defeats-
# both-merge-guards.md; the redirect arm additionally closes mechanism (b) of
# todos/archive/P1-2026-09-12-merge-review-guard-extractor-miss-is-a-silent-allow.md.
#
# Grammar follows _CMD_GIT_GLOBALS arm for arm, with ONE deliberate divergence: the
# arg-taking flags named explicitly (`-R`/`--repo`), then a generic `-…` arm that covers the
# glued and no-arg forms (`--repo=v`, `-Rv`, `--no-color`) AND OPTIONALLY CONSUMES A
# FOLLOWING NON-DASH TOKEN, then the redirect alternative at `[[:space:]]*`. Do NOT "tighten"
# the generic arm to exclude `;&|`: that is the PERMISSIVE direction — `gh -R=a;b pr merge 42`
# would stop matching and go back to a silent allow.
#
# THE OPTIONAL VALUE TOKEN IS WHY THIS IS NOT A COPY OF _CMD_GIT_GLOBALS (2026-09-13, the
# second half of the P0). It models the PROPERTY that makes a root flag dangerous — that it
# consumes the next token — instead of naming the flags that have it. Naming them cannot
# work here: cobra accepts any flag valid for the TARGET subcommand in root position, so the
# set is not a property of `gh` at all, it is whatever the following verb defines, and it
# changes when `gh` ships a new flag. The named `-R`/`--repo` arms are now SUBSUMED by the
# generic one and are kept only because guard-outward-cli.sh's fail-closed assertion greps
# the wide form for `--repo`; deleting them denies every command, including the shell needed
# to put them back.
#
# SCOPE OF THAT CLAIM, because "models the PROPERTY" reads wider than it is. The value token
# models consuming ONE WHITESPACE-FREE TOKEN. A value that is itself several words still
# leaves the namespace hidden, and that residual is PRE-EXISTING — this arm narrows the
# family rather than closing it. Measured 2026-09-14 against main's guard paired with main's
# own lib, written as outward-guard/merge-review PAIRS:
#
#   gh -t x pr merge 42               main ALLOW/ALLOW  ->  branch DENY/DENY
#   gh -t x >/dev/null pr merge 42    main ALLOW/ALLOW  ->  branch DENY/DENY
#   gh -t "a b" pr merge 42           main ALLOW/DENY   ->  branch DENY/DENY   (outward only)
#   gh -t 'a b' pr merge 42           main ALLOW/DENY   ->  branch DENY/DENY   (outward only)
#   gh -t <(echo x) pr merge 42       main ALLOW/ALLOW  ->  branch ALLOW/ALLOW (UNCHANGED)
#   gh -t $(echo x) pr merge 42       main DENY/ALLOW   ->  branch DENY/ALLOW  (UNCHANGED)
#
# NAMING THE LAYER IS THE POINT. The quoted rows move on the OUTWARD guard only — merge-review
# already denied them on main — and the substitution rows are denied by the outward guard on
# both revisions while merge-review allows them on both. An earlier draft of this paragraph
# said the quoted forms flipped "on both layers" and that the substitution forms "were already
# denied on both"; neither was true of the pair, and both were written before the pair was
# measured. Tracked with P1's binary-rendering families; do not read "property" as "closed".
#
# The value token is `[^-[:space:]][^[:space:]]*` — it must NOT begin with `-`, so a dash
# token always starts a fresh arm rather than being eaten as the previous flag's value.
#
# That is also what lets a NO-ARG flag sit immediately before the namespace: `gh --no-color pr
# merge 42` needs the engine to DECLINE the optional group, which POSIX requires it to do
# when a parse exists. Measured under BSD grep 2.6.0-FreeBSD and bash 5.3.15, together with
# `--repo=o/r`, `-Ro/r` and a run of three no-arg flags. Timing was measured against main on
# the same inputs at 5/20/40 flag-value pairs and at 10/16/20 dash tokens with no match
# (the worst case for a backtracking engine): within noise of main at every size, because
# the ~14 ms cost of this helper is three forked processes, not the regex.
#
# OPEN RESIDUAL, AND IT IS THE HEADLINE CLASS WEARING A DIFFERENT VALUE. That same refusal --
# the one that makes the no-arg spelling resolve, two paragraphs up -- has a cost: a value
# which IS a dash stops the run:
# a bare `-` matches neither the value arm (leading dash) nor a fresh flag arm (`-[^[:space:]]+`
# needs a character after the dash), so the globals end and the needle never reaches `pr`.
#
# That is not a hypothetical spelling. `man gh-pr-merge` documents `-F, --body-file <file>` as
# 'Read body text from file (use "-" to read from standard input)', so `-` is a gh-AUTHORED
# value that begins with a dash. Measured 2026-09-14 on both layers, with the ORDINARY value as
# the isolating control — same flag, same position, only the value differs:
#
#   gh -F notes.md pr merge 42          main ALLOW/ALLOW  ->  branch DENY/DENY
#   gh -F - pr merge 42                 main ALLOW/ALLOW  ->  branch ALLOW/ALLOW  (UNCHANGED)
#   gh -F - pr merge 42 -R other/org    main ALLOW/ALLOW  ->  branch ALLOW/ALLOW  (UNCHANGED)
#
# The third row is a cross-repository merge both guards allow. PRE-EXISTING — main behaves
# identically, so the value arm narrowed this family without opening this member — but it is
# disclosed here because every other residual in this file is, and an undisclosed one in the
# very class this grammar exists to close is the "residual list naming ONE residual reads as
# completeness" failure this repo already records.
#
# CLOSING IT IS A DESIGN CALL, NOT AN OVERSIGHT: distinguishing "no-arg flag followed by another
# flag" from "value-taking flag whose value starts with a dash" requires the tool's FLAG TABLE,
# which a regex does not have. Naming the separate-arg flags again would re-import the
# enumeration this arm exists to avoid. Surfaced to the user rather than filed, per the repo's
# never-auto-file bar for high-severity findings.
#
# WHY THIS ONE IS DISCLOSURE-ONLY WHILE ITS THREE SIBLINGS HAVE TODO FILES. The other residuals
# disclosed alongside it (P1's binary renderings, the post-verb enumeration P2, the two-token
# miscount P2) were each filed at MEDIUM or below, which this repo auto-files. This one is
# HIGH — a live cross-repository merge both layers allow — and the repo's bar is that high and
# critical findings are NEVER auto-filed: they are surfaced for a human to rule on. So the
# asymmetry is the rule working, not an omission. If the ruling is to track it, it becomes the
# fourth todo; until then the disclosure plus the tripwire rows in test-cmd-detect.sh are what
# keep it from being invisible.
#
# CLOSED 2026-09-13 (the value arm above), and the history is kept because the WAY it was
# missed is more reusable than the fix. This block previously read "an unmodeled SEPARATE-arg
# root flag has its VALUE mis-read as the namespace, so the needle never reaches `pr`" and
# classed that as "a false NEGATIVE, never a false positive". Both halves were wrong: on a
# DENY gate a false negative IS the bypass, and the flag set was never enumerable in the
# first place. `gh help pr merge` lists five separate-arg flags besides `-R`
# (`-A/--author-email`, `-b/--body`, `-F/--body-file`, `--match-head-commit`, `-t/--subject`)
# and cobra takes any flag of the TARGET subcommand, so the set is per-verb and open-ended.
#
# Measured 2026-09-13 on BOTH layers, controls in the same run (`echo hello` ALLOW/ALLOW,
# `gh pr merge 42` DENY/DENY): `gh -t x pr merge 42 -R other/org` — a cross-repository retarget,
# the P0's own headline shape — was ALLOW/ALLOW before the value arm and is DENY/DENY after,
# on the retarget reason specifically, not the generic one. So are `-b`, `-A`, `-F`,
# `--match-head-commit`, and `-Z` — a flag that does not exist, which is the row that proves
# this models the property rather than a longer list. Read-only root-position usage
# (`gh -R o/r pr list`, `gh -t x pr view 42`) stays ALLOWED.
#
# DO NOT "SIMPLIFY" THIS BY ENUMERATING THE FLAGS FROM `gh help`. A list is correct only
# against the gh version it was read from, and the whole defect was that a list LOOKS
# complete. The property does not go stale.
# docs/solutions/logic-errors/an-invented-enumeration-is-not-the-space-ask-the-tool-2026-09-13.md
#
# THE SAME CONSTRUCT IS STILL LIVE ONE SLOT OVER, and this pointer is here so the fixed slot
# is not read as "the file is done". cmd_gh_pr_ref's POST-verb walker (`local value_flags=`)
# is a named enumeration, duplicated in the `case "$prev" in` below it, and `--attach` is
# missing from both. The property trick above does NOT transfer there: making that walker's
# bare-dash arm consume a following token would swallow the REF, so `gh pr merge --squash 42`
# would refuse. The ambiguity is genuine and needs its own design.
# todos/archive/P2-2026-09-13-post-verb-flag-walker-still-enumerates-and-keeps-two-copies-of-the-list.md
#
# Naming `-R`/`--repo` explicitly is what keeps THOSE TWO retarget flags out of the residual —
# BUT ONLY IN THE UNQUOTED RENDERING, and the scope of that sentence is load-bearing.
# `cmd_bare` BLANKS a quoted span, so a QUOTED flag carrying a SEPARATE unquoted value
# loses the flag and leaves the value sitting where the namespace belongs:
#
#     gh "-R" o/r pr merge 42   ->  cmd_bare_deep  [gh      o/r pr merge 42]  ->  no match
#
# so this function returns "" and merge-review-guard.sh reads that as "not a merge".
# Measured 2026-09-13 with an isolating control: `gh "--no-color" pr merge 42` still
# resolves, so the cause is the SEPARATE VALUE being mis-read as the namespace, not quoting
# as such. NOT a regression — main's lib returns "" for these rows too — and
# guard-outward-cli.sh still denies them, because it reads `cmd_words` (which DELETES quote
# characters) rather than `cmd_bare` (which blanks the span). Tracked with P1's other
# binary-rendering families; do not read the list here or in merge-review-guard.sh as
# closed just because the unquoted slot is.
_CMD_GH_GLOBALS='(([[:space:]]+(-R[[:space:]]+[^[:space:]]+|--repo[[:space:]]+[^[:space:]]+|-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?))|([[:space:]]*'"$_CMD_REDIR"'))*'

# _CMD_GH_PR_SEP — the NAMESPACE->VERB slot, i.e. what may sit between `pr` and its verb.
# _CMD_GH_GLOBALS above models the BINARY->NAMESPACE slot and has carried a redirect arm since
# 2026-09-13; this slot was left spelled as a bare `[[:space:]]+` at every call site, so
# `gh pr 2>/dev/null merge 42` and `gh pr>log merge 42` resolved to NO subcommand and the merge
# review gate allowed them. Both are real merges (argv measured with a shim; nothing reached a
# real gh). Two of them were LIVE bypasses of both guards at once when the binary was also
# rendered through a substitution -- `$(which gh) pr>log merge 42` -- because guard-outward-cli.sh
# missed the same slot. Modelled as ONE constant used at every site rather than widened per call,
# because the per-call spelling is exactly how the two slots drifted apart in the first place.
# `[[:space:]]*` before the redirect, not `+`: the GLUED spelling `pr>log` has no space at all.
_CMD_GH_PR_SEP='(([[:space:]]*'"$_CMD_REDIR"')*[[:space:]]+)'

# Verb alternations, named ONCE. cmd_git_repo_dir (below) must be called with the SAME verb
# set as the predicate whose match it is qualifying — passing a wider set re-opens the
# false-DENY described in that function's header — so the sets are constants rather than
# literals repeated at each call site. test-cmd-detect.sh pins the pairing.
_CMD_GIT_VERBS_COMMIT='commit'
_CMD_GIT_VERBS_COMMIT_PUSH='(commit|push)'
_CMD_GIT_VERBS_HEAD_MOVER='(commit|push|rebase|reset|pull|merge|cherry-pick)'
# Verbs that can DISCARD uncommitted work (checkpoint triggers — spec 2026-09-27 §4.2).
# Keep this a single line: .claude/hooks/test-checkpoint.sh mutates it by text.
_CMD_GIT_VERBS_WORK_DISCARDER='(checkout|restore|reset|stash|clean|switch)'
_CMD_GIT_VERBS_BRANCH='(checkout|switch)'

# Repo-redirecting tokens, in TWO classes, because they differ in what the gate did BEFORE
# this change — and "skip when unresolvable" is only safe for the class the old predicate
# could not see.
#
#   GLOBAL form (`-C`, `--git-dir`, `--work-tree`) — sits between `git` and the verb, where
#   the old predicate modelled nothing but `-c key=value`. `git -C /x commit` therefore did
#   NOT match on main (measured), so declining to judge it is exactly the old behaviour.
#
#   ENV form (`GIT_DIR=`, `GIT_WORK_TREE=`) — an inline assignment BEFORE `git`, which
#   `_CMD_POS_PREFIX`'s env-assignment absorber has swallowed since long before this change.
#   `GIT_DIR=.git git commit` DID match on main and DID deny on a detached HEAD (measured).
#   Skipping it would be a deny->allow in a data-loss gate, so it must keep resolving to cwd.
#
# Collapsing the two into one "unresolvable" bucket was a CRITICAL (review, 2026-09-01):
# it silently dropped the deny for `GIT_DIR=.git git commit`, `GIT_WORK_TREE=. git commit`
# and `git -c GIT_DIR=x commit` — the last not even a redirect, just the text `GIT_DIR=`
# appearing as a `-c` VALUE.
#
# `-C` is matched as a PREFIX so the glued `-C/path` form counts too (real git rejects it
# with exit 129, but it must still not be mistaken for a cwd-local invocation). `-c`
# (lowercase, config) is in NEITHER class — it changes settings, never the repository.
_CMD_GIT_REDIRECTS_REPO='(^|[[:space:]])(-C|--git-dir|--work-tree)'
_CMD_GIT_REDIRECT_ENV='(^|[[:space:]])(GIT_DIR|GIT_WORK_TREE)='

# cmd_bare: read a shell command string on STDIN, emit a "bare" copy with the CONTENTS
# of every quoted span (and every backslash-escaped character) replaced by spaces, via a
# single quote-state scan. Unquoted separators, operators and command words survive, so
# a downstream ERE sees only genuinely-unquoted syntax. Quote state carries ACROSS
# newlines (the whole input is slurped) so a multi-line quoted body cannot leak its
# contents. The single-quote char is obtained via sprintf("%c",39) to avoid embedding a
# literal ' inside this single-quoted awk program.
cmd_bare() { _cmd_bare_awk 0; }
_cmd_bare_awk() {  # $1 = per_body (see the note in the program)
  awk -v per_body="$1" '
    # ONE PROGRAM, TWO DRIVERS (2026-11-25). With per_body=0 the whole input is
    # one command (the rendering this function has always produced). With
    # per_body=1 every input line is one substitution body, rendered on its own
    # exactly as `printf %s "$body" | <this function>` would (state starts over
    # for each line, an empty line is skipped), each preceded by a newline: the
    # *_deep loops used to start one awk per body, about 2.6 ms each, and a
    # command of 4000 substitutions outran the 10 s hook timeout.
    BEGIN { SQ = sprintf("%c", 39); DQ = "\""; BS = "\\" }
    { if (!per_body) buf = buf $0 "\n"; else if ($0 != "") { buf = $0 "\n"; render(); printf "\n%s", out } }
    END { if (!per_body) { render(); printf "%s", out } }
    function render() {
      # 0 = unquoted, 1 = single quotes, 2 = double quotes, 3 = ANSI-C $(quote)
      st = 0
      n = length(buf)
      out = ""
      for (i = 1; i <= n; i++) {
        c = substr(buf, i, 1)
        if (st == 0) {
          if (c == BS)      { out = out " "; i++; if (i <= n) out = out " " }
          # `$` immediately before a quote is a QUOTING SIGIL, not part of the
          # word: bash strips it from $(sq)…(sq) and $"…". Keeping it left the
          # verb as `$eas`, which no command-position anchor can match — a
          # silent ALLOW on every gate (review, 2026-08-16). Consume both.
          else if (c == "$" && i < n && (substr(buf, i+1, 1) == SQ || substr(buf, i+1, 1) == DQ)) {
            if (substr(buf, i+1, 1) == SQ) st = 3; else st = 2
            i++
            out = out "  "
          }
          else if (c == SQ) { st = 1; out = out " " }
          else if (c == DQ) { st = 2; out = out " " }
          else                out = out c            # keep separators/words/newlines
        } else if (st == 1) {
          if (c == SQ)      { st = 0; out = out " " }
          else                out = out " "          # single quotes: no escapes inside
        } else if (st == 3) {
          # ANSI-C $(sq)…(sq): a backslash ESCAPES the next character, so \(sq)
          # is a literal apostrophe and does NOT close the span. Treating it as a
          # closer ended the span early and let the trailing quote re-open one
          # that swallowed the rest of the command — `echo $(sq)it\(sq)s ok(sq); eas update`
          # hid EVERY deny family in this lib and its consumers.
          if (c == BS)      { out = out " "; i++; if (i <= n) out = out " " }
          else if (c == SQ) { st = 0; out = out " " }
          else                out = out " "
        } else {
          if (c == BS)      { out = out " "; i++; if (i <= n) out = out " " }  # \" stays in span
          else if (c == DQ) { st = 0; out = out " " }
          else                out = out " "
        }
      }
    }'
}

# cmd_words: the SECOND rendering, for INVOCATION detection only. Where cmd_bare
# BLANKS a quoted span whole, cmd_words reproduces the shell's own word model:
#
#   A QUOTED SPAN IS EXACTLY ONE ARGV WORD.
#
# So the quote characters are DELETED (`eas "update"` word-splits, and
# `eas up"date"` concatenates, to the same `eas update` a bare invocation
# produces), and every character inside the span that could break it into two
# words or open a command position — whitespace, `; & | ( ) { } !`, a backtick,
# a newline — becomes a single `x` placeholder (alphanumeric on purpose; see BEGIN).
#
# Keeping the BYTES is not the invariant; keeping the WORD BOUNDARIES is. An
# earlier version of this function preserved intra-span whitespace, which split
# `X="a b" eas update` into the tokens `X=a` and `b` and broke the NAME=value
# absorber in _CMD_POS_PREFIX — the verb then sat outside command position and
# every guard in this file ALLOWED it (caught in review, 2026-08-16).
#
# The one-word property is load-bearing three times over: a quoted span can never
# split a token, never contribute a separator, and never equal a bare flag — so
# `-b "use --auto next time"` yields the single token `usex--autoxnextxtime`,
# which is not `--auto`, and a carve-out keyed on that flag stays withheld.
#
# WHY A SECOND FUNCTION AND NOT A FIX TO cmd_bare (2026-08-16): blanking is
# load-bearing in two places that must NOT see the words, and changing cmd_bare
# in place broke exactly those two, each caught by an existing test:
#   * FLAG-PRESENCE checks that GRANT a carve-out — `gh pr merge 42 -b "use
#     --auto next time"` must keep denying, which only holds while the quoted
#     `--auto` is blanked out of view (guard-outward-cli.sh's decoy test).
#   * LOOSE, non-command-position-anchored matchers — pr-verify.sh has no anchor,
#     so blanking is the only thing suppressing `echo "... gh pr create ..."`.
# Only the ANCHORED cmd_is_* matchers below use cmd_words: their
# `_CMD_POS_PREFIX` is what keeps a kept-word mention from matching, and
# test-cmd-detect.sh pins that in both directions.
#
# NOTE this corrects the header's residual note above: blanking is NOT what kills
# the `echo "gh pr create"` false match — the command-position anchor is. Blanking
# is what keeps a SEPARATOR inside a span from opening a command position, which
# is precisely the part cmd_words preserves.
cmd_words() { _cmd_words_awk 0; }
_cmd_words_awk() {  # $1 = per_body (see the note in the program)
  awk -v per_body="$1" '
    # ONE PROGRAM, TWO DRIVERS (2026-11-25). With per_body=0 the whole input is
    # one command (the rendering this function has always produced). With
    # per_body=1 every input line is one substitution body, rendered on its own
    # exactly as `printf %s "$body" | <this function>` would (state starts over
    # for each line, an empty line is skipped), each preceded by a newline: the
    # *_deep loops used to start one awk per body, about 2.6 ms each, and a
    # command of 4000 substitutions outran the 10 s hook timeout.
    # Everything a quoted span must NOT be able to emit: whitespace (which would
    # split one argv word into two) and every character that can OPEN or CLOSE a
    # command position in either anchor — `; & | ( )` plus backtick, `{`, `}`, `!`
    # (now part of THIS lib`s own `_CMD_POS_PREFIX`/`_CMD_POS_SUFFIX`, not exclusively
    # guard-local -- see the anchor definition above) -- and a newline (grep is
    # line-oriented, so a surviving newline is a start-of-line command position).
    # `<`, `>`, `#` joined this set on 2026-09-01, when
    # cmd_git_branch_create_segment started treating an unquoted redirect and an
    # unquoted word-start comment as segment boundaries. That made them
    # boundary-significant downstream, and this set`s contract is "everything a
    # quoted span must NOT be able to emit" — so leaving them out let a QUOTED
    # occurrence render identically to real syntax once the quotes were deleted.
    # Both directions were live, and both were caught by review, not by 833
    # green assertions: `git commit -m "#123 fix" && git checkout -b x` had the
    # rest of the line eaten as a comment (a real create went UNDETECTED —
    # deny→allow), and `git checkout -b foo ">bar"` lost a legitimate quoted
    # start-point (`>bar` is a legal ref name). Quote state does not survive to
    # the consumer, so this MUST be fixed here rather than there.
    function neutral(ch) {
      return (ch == ";" || ch == "&" || ch == "|" || ch == "(" || ch == ")" \
              || ch == "{" || ch == "}" || ch == "!" || ch == BT \
              || ch == "<" || ch == ">" || ch == "#" \
              || ch == "\n" || ch == "\r" || ch == " " || ch == "\t")
    }
    # An EMPTY quoted span (open immediately followed by its own close) needs a
    # placeholder ONLY when it is the WHOLE argv word — flanked by a separator
    # (or start/end of input) on BOTH sides, e.g. `--body ""`. Real bash deletes
    # an empty quote and lets adjacent literal text concatenate straight through
    # it (`eas u''pdate` -> `update`), so a MID-WORD empty span — flanked by a
    # literal word character on either side — must emit NOTHING. Failing to
    # distinguish the two shapes rendered `eas u''pdate --branch preview
    # --platform all` as `eas uxpdate ...`, splitting the verb the
    # `eas[[:space:]]+update` deny pattern anchors on: a silent ALLOW of a real
    # OTA publish (review, 2026-08-16). `sp` is the length `out` had when the
    # span opened, so `substr(out, sp, 1)` is the character that preceded it;
    # `i` is the position of the CLOSING quote in `buf`, so
    # `substr(buf, i+1, 1)` is the raw character that follows it.
    function empty_span_needs_ph(sp,    nc) {
      nc = (i < n) ? substr(buf, i + 1, 1) : ""
      return (sp == 0 || neutral(substr(out, sp, 1))) && (nc == "" || neutral(nc))
    }
    # PH must be ALPHANUMERIC, not punctuation. Consumers spell their token
    # boundaries as `[^-A-Za-z0-9]` (the --repo/--admin/--auto-submit flag
    # checks), and `_` SATISFIES that class — so an underscore placeholder made
    # `--title "use --repo carefully"` render as `use_--repo_carefully`, where
    # the `_` read as a boundary and a prose mention became a flag hit. A letter
    # is a boundary in none of the classes in play, so a span collapses to one
    # contiguous word for every consumer, not just the whitespace-based ones.
    BEGIN { SQ = sprintf("%c", 39); DQ = "\""; BS = "\\"; BT = sprintf("%c", 96); PH = "x" }
    { if (!per_body) buf = buf $0 "\n"; else if ($0 != "") { buf = $0 "\n"; render(); printf "\n%s", out } }
    END { if (!per_body) { render(); printf "%s", out } }
    function render() {
      # 0 = unquoted, 1 = single quotes, 2 = double quotes, 3 = ANSI-C $(quote)
      st = 0
      n = length(buf)
      out = ""
      for (i = 1; i <= n; i++) {
        c = substr(buf, i, 1)
        if (st == 0) {
          # An unquoted backslash must NEVER render as whitespace. `\ ` is an
          # escaped space: the shell JOINS on it, so `--body "ship it"\ --auto`
          # is ONE argv word `ship it --auto` and gh never sees an --auto flag.
          # Rendering it as spaces SPLIT what the shell joined, manufacturing a
          # standalone `--auto` token that GRANTED guard-outward-cli`s
          # immediate-merge carve-out (review, 2026-08-16). Emitting more tokens
          # than argv contains is harmless for a deny-shaped check and fatal for
          # a grant-shaped one, so the rendering must not do it at all.
          #   \<newline>  -> emit NOTHING: a line continuation is REMOVED by the
          #                  shell, joining the two lines into one word-stream.
          #   \<anything> -> emit the placeholder twice: keeps the join, keeps
          #                  the escaped char out of view (so `e\as` stays split
          #                  and undetected — the documented backslash residual).
          if (c == BS) {
            i++
            if (i <= n) { if (substr(buf, i, 1) != "\n") out = out PH PH }
            else out = out PH
          }
          # `$` immediately before a quote is a QUOTING SIGIL that bash strips
          # from the word ($(sq)…(sq) ANSI-C, $"…" locale). Emitting it left the verb
          # as `$eas`, which no command-position anchor matches — a silent ALLOW
          # on every gate (review, 2026-08-16). Consume the sigil AND enter the
          # right span state; a bare `$` (e.g. `$VAR`) is untouched.
          else if (c == "$" && i < n && (substr(buf, i+1, 1) == SQ || substr(buf, i+1, 1) == DQ)) {
            if (substr(buf, i+1, 1) == SQ) st = 3; else st = 2
            i++
            sp = length(out)
          }
          else if (c == SQ) { st = 1; sp = length(out) }   # DELETE the quote char: the
          else if (c == DQ) { st = 2; sp = length(out) }   # shell omits it from argv too
          else                out = out c
        } else if (st == 1) {
          if (c == SQ)         { st = 0; if (length(out) == sp && empty_span_needs_ph(sp)) out = out PH }
          else if (neutral(c))   out = out PH
          else                   out = out c         # keep the word bytes
        } else if (st == 3) {
          # ANSI-C $(sq)…(sq): a backslash ESCAPES the next character, so \(sq) is a
          # literal apostrophe that does NOT close the span. Treating it as a
          # closer ended the span early and let the trailing quote re-open one
          # that swallowed the rest of the command — a one-token prefix
          # (`echo $(sq)it\(sq)s ok(sq); `) hid EVERY deny family, and in the other
          # direction forged a standalone `--auto` that granted the
          # immediate-merge carve-out. Escapes keep the span ONE word.
          if (c == BS) { i++; if (i <= n) out = out PH PH; else out = out PH }
          else if (c == SQ)    { st = 0; if (length(out) == sp && empty_span_needs_ph(sp)) out = out PH }
          else if (neutral(c))   out = out PH
          else                   out = out c
        } else {
          if (c == BS)         { out = out PH; i++; if (i <= n) out = out PH }
          else if (c == DQ)    { st = 0; if (length(out) == sp && empty_span_needs_ph(sp)) out = out PH }
          else if (neutral(c))   out = out PH
          else                   out = out c
        }
      }
    }'
}

# cmd_extract_substitutions <command>  → echo the RAW body text of every
# $(...)/backtick command-substitution found in a LIVE quote context (state 0
# unquoted, or state 2 double-quoted), one body per line, recursing into
# nested substitutions (both `$(a $(b))` nesting and a substitution appearing
# inside a nested double-quoted span within an outer one). A substitution
# found inside a SINGLE-quoted or ANSI-C `$'...'` span is genuinely inert in
# bash (those quote forms disable substitution entirely) and is correctly
# skipped — see docs/solutions/logic-errors/quoted-command-substitution-always-executes-2026-08-17.md.
#
# THE MECHANISM cmd_bare/cmd_words fundamentally cannot express: both are a
# FLAT, single-pass state machine (states 0/1/2/3, no stack), so neither can
# represent "resume the outer quote after this nested construct closes" —
# which is exactly what finding a substitution's own matching closer, through
# arbitrary further nesting, requires. This function is a genuinely different
# class of mechanism (an explicit array-based STACK, one quote-state per
# nesting level) rather than a state added to that same machine — the
# Scope Contract of todos/P1-2026-08-17-quoted-command-substitution-inert.md
# (archived) rules out the latter specifically.
#
# WHY NOT DELEGATE TO AN EXISTING PARSER (the design/spike this todo
# required): bash's own DEBUG-trap + extdebug "skip the next command" trick
# (the todo's own parenthetical example) requires a bash feature this
# project's runtime does not have — verified empirically, not assumed: on
# this project's actual `#!/usr/bin/env bash` runtime (macOS system bash
# 3.2.57, confirmed via `bash --version`), neither `command_not_found_handle`
# nor a non-zero DEBUG-trap return skipping the pending command has any
# effect (both probed directly: a `touch` inside a "vetoed" `$(...)` still
# ran). Even where that trick DOES work, it requires literally letting bash
# begin evaluating the untrusted string — an execution-during-detection
# surface this file has never had, and bare redirection (`: > ~/.bashrc`)
# still causes real file damage with PATH emptied, since redirection and
# builtins need no external program. A real parser LIBRARY was evaluated too:
# npm's `shell-quote` (already a project dependency) does not interpret
# `$(...)`/backtick substitution at all (verified: it renders identically for
# single- and double-quoted `$(...)`, losing exactly the live/inert
# distinction this fix depends on); `bash-parser` does build a real AST but is
# 4+ years unmaintained (last publish 2022-06-13) on top of the deprecated
# `babylon` parser, 21 transitive deps — an unacceptable supply-chain
# addition for a security-critical local guard. A hand-written, but properly
# RECURSIVE (stack-based) extractor, reusing this file's own proven
# character-by-character quote-state conventions, was the remaining option.
#
# OUTPUT IS DELIBERATELY NOT A FAITHFUL RECONSTRUCTION of the outer body: when
# a nested substitution is found, its delimiters and contents are NOT
# additionally copied into the enclosing level's own accumulated text (the
# enclosing level gets a "hole" where the nested one was) — the nested body is
# independently emitted as its OWN line instead. Detection does not need the
# enclosing level's text to be complete, only that every substitution's own
# content is captured somewhere in the output; each line is independently
# re-scanned by the caller (cmd_words_deep, below).
#
# UNBALANCED INPUT (a syntax error in real bash, so it would never actually
# run): whatever is accumulated at every still-open level is emitted at EOF
# rather than discarded. Best-effort over-matching is the safe direction for
# every DENY-shaped consumer this function feeds (see cmd_words_deep).
#
# DELIBERATE SIMPLIFICATION, documented rather than silently incomplete: a
# backtick encountered while already inside a nested double-quote (state 2 at
# some depth) always OPENS a new level, never treated as closing an
# enclosing backtick span — real bash's own rules for an unescaped backtick
# nested this way are themselves inconsistent/rarely-used (POSIX recommends
# `$(...)` specifically because backtick nesting requires escaping); this
# matches the common case (a plain, non-nested backtick substitution) and is
# not tuned for a nested-unescaped-backtick corner case no caller writes.
cmd_extract_substitutions() {
  awk '
    # kwbound(ch): true when ch is a REAL bash word-terminator -- empty (end
    # of buffer), a blank (space or tab), a newline, or a shell operator
    # character (; & | ( ) < >). This is the word-end test the case/esac
    # recognizer below needs so it never fires mid-word (casexyz, lowercase).
    # CORRECTED (post-implementation review, round 1): the ORIGINAL version
    # treated ANY non-identifier character as a boundary, but bash word
    # boundaries are far narrower than that -- `=` is not a terminator
    # (case=2 is ONE word, never the keyword case followed by =2), and
    # neither is a backtick or `$` (case`x`/case$x glue onto the same word
    # too). Ground-truthed live: `e$(case x in a) : ; case=2 ;; esac)as
    # update --branch preview` really invokes `eas update --branch preview`
    # in real bash, and the old kwbound let the embedded `case=2` spuriously
    # re-open casedepth, permanently suppressing the substitution close and
    # ALLOWing the publish on the precise path. `#` is deliberately excluded:
    # it only starts a comment at WORD START, so mid-word it is not a
    # terminator either (case#x is one word).
    # CORRECTED AGAIN (post-implementation review, round 2): the round-1 fix
    # above ALSO wrongly included `\r` (carriage return) as a terminator.
    # This file already carries a mutation-confirmed precedent for exactly
    # this byte class, ~1300 lines below (search "THE BOUNDARY WHITESPACE
    # MUST BE"): bash`s tokenizer does not treat CR (or VT/FF) as
    # word-separating at all -- glued between two halves of a word they fuse
    # into ONE token, the same shape as `=` above. Ground-truthed live with a
    # literal CR byte: `e$(case x in a) : ; case<CR>2 ;; esac)as update
    # --branch preview` really invokes `eas update --branch preview` (the CR
    # fuses into `case<CR>2`, one non-keyword word), and the `\r` entry in
    # kwbound spuriously re-opened casedepth on it -- the SAME regression
    # class as the `=` fix, reintroduced through a different decoy byte one
    # round later. `\n` stays IN the set (newline genuinely IS a bash command
    # separator, unlike CR/VT/FF); only `\r` was removed.
    function kwbound(ch) { return (ch == "" || ch == " " || ch == "\t" || ch == "\n" || ch == ";" || ch == "&" || ch == "|" || ch == "(" || ch == ")" || ch == "<" || ch == ">") }
    BEGIN { SQ = sprintf("%c", 39); DQ = "\""; BS = "\\"; BT = sprintf("%c", 96) }
    { buf = buf $0 "\n" }
    END {
      n = length(buf)
      depth = 0
      state[0] = 0
      parens[0] = 0
      cmdpos[0] = 1
      casedepth[0] = 0
      for (i = 1; i <= n; i++) {
        c = substr(buf, i, 1)
        d = depth
        s = state[d]
        # COMMAND-POSITION TRACKING, read-then-set at the very top of every
        # iteration, before any branch below (2026-09-13, cmd-detect-case-arm
        # todo). atcmd records whether position i is a genuine command-word
        # start for level d, decided BEFORE this character is consumed;
        # cmdpos[d] is then updated in the same motion for whatever comes
        # next. One update point, not one per branch, is required in
        # _cmd_vanish_pass (which continues out of most branches before a
        # trailing update would ever run) and is mirrored here so both
        # scanners share the same shape. The reset set matches MOST of the
        # openers in _CMD_POS_PREFIX above (semicolon, ampersand, pipe, open
        # paren, brace, bang, start of line) MINUS a closing paren -- a
        # case/esac glued directly onto one with no separator is NOT a live
        # gap: ground-truthed via `bash -n`, that shape is not valid bash to
        # begin with (`(:)case x in a) : ;; esac` is a syntax error), so the
        # omission costs nothing reachable. CORRECTED (post-
        # implementation review): _CMD_POS_PREFIX`s opener class also
        # includes a backtick, deliberately NOT in this set -- a backtick
        # command-position transition is handled explicitly at the push/pop
        # sites below (cmdpos[depth]=1 on open, cmdpos[depth]=0 on close),
        # never through this generic reset list, so listing it here would
        # have been a duplicate, not a gap. Whitespace (space/tab) PRESERVES
        # whatever cmdpos[d] already was (a run of spaces/tabs after a
        # separator must not lose the boundary before the next word is
        # reached); anything else clears it. CORRECTED (post-implementation
        # review, round 2): `\r` was wrongly in the PRESERVE set too, the
        # mirror of the kwbound CR fix on the PRECEDING side of a word
        # instead of the trailing side -- a CR does not separate in real
        # bash, so `;<CR>case` is the single token `<CR>case` (never a
        # recognised keyword; confirmed with `bash -n`, a syntax error),
        # while treating `\r` as preserving meant this scanner could still
        # think atcmd was true right at the `c` of `case` there. No live
        # guard-level bypass was found through this specific path (the
        # over-recognition this caused only ever advances casedepth, which
        # is the over-DENY / safe direction, not a missed deny), but it is
        # the same category error kwbound had, and removing `\r` can only
        # narrow what preserves command position -- the safe direction.
        # WHY THIS IS NOT GATED ON s == 0, stated as an invariant rather than left for
        # the next reader to re-derive: it runs for quoted bytes too, and that is safe
        # because every quote-CLOSING delimiter -- single, double, and the ANSI-C form
        # -- is itself a non-blank, non-operator byte, so it falls into the else-if and
        # forces cmdpos[d] = 0 at the instant the quote closes. That happens to match
        # real bash: a word glued onto a closed quote is never at a fresh command-word
        # start, so "e"as update is one word. Checked against the boundary shapes that
        # could break it -- an operator byte inside a quote immediately before the
        # close, and an empty quote followed by a glued keyword -- neither produces a
        # false open or a false close. The mirrored placement in _cmd_vanish_pass is
        # REQUIRED there by its continue-based control flow; here it is kept identical
        # so the two scanners share one shape, and the invariant above is what makes
        # that safe rather than merely symmetrical.
        #
        # NOTE FOR EDITORS: this whole awk program is inside a single-quoted shell
        # string, so a literal apostrophe anywhere in these comments TERMINATES it and
        # the file stops parsing. Write "single-quote" in words. (Learned the direct
        # way while adding this very comment.)
        atcmd = cmdpos[d]
        if (c == ";" || c == "&" || c == "|" || c == "(" || c == "{" || c == "!" || c == "\n") cmdpos[d] = 1
        else if (c != " " && c != "\t") cmdpos[d] = 0
        # REDIRECT-TARGET FLAG, per level, read-then-set like cmdpos above (rows ST2). atredir is
        # true when position i follows an UNQUOTED, UNESCAPED `<` or `>` and only blanks since.
        # A backslash clears it and the escaped byte is skipped by its branch, so
        # `a=\> $(true) tool` is not a redirect. One step per byte: a regex over the enclosing
        # body at every nested substitution took a 199 KB body past the hook timeout (ST2
        # security review; row ND5o). Not after `>&` or `<&`: the hole there leaves `>& tool`,
        # which the readers already split at the `&` and so already flag, and a placeholder
        # would make it the command for nudge-dependency-add (found by a main-versus-head
        # comparison: `echo "$(>& $(echo x) npm install left-pad)"` stopped nudging). Only an
        # operator that STARTS a word, alone or after an fd number (`2>`, `&>`), or one glued to
        # an assignment word (rows GA, below; the nudge now drops that redirect). One glued to
        # any other word (`foo> $(echo x) tool`, where the tool is an argument) keeps the hole,
        # as on main (the ST2 confirmation review). A second `<` or `>` (`>>`) keeps the first
        # one`s answer. The look-back crosses only the digits right before this byte, each run once.
        atredir = redir[d]
        if (s == 0 && (c == "<" || c == ">")) {
          if (i > 1 && (substr(buf, i-1, 1) == "<" || substr(buf, i-1, 1) == ">")) redir[d] = atredir
          else {
            for (j = i - 1; j >= 1 && substr(buf, j, 1) ~ /[0-9]/; j--) ;
            redir[d] = (j < 1 || substr(buf, j, 1) ~ /[ \t\n;&|(){]/ || substr(buf, j, 1) == BT)
            # GA (2026-12-07): an operator glued to an ASSIGNMENT word counts too. Bash ends the
            # word at the operator, so `a=> $(echo x) tool` assigns `a=` and runs the tool, and
            # without a placeholder the redirect took the tool as its file (nudge-dependency-add
            # rows GA; the guards already denied). Plain characters only, back to a word start;
            # a `$name` or `${...}` in the value counts too (rows GD); a `{` is crossed only as
            # part of `${`, since a bare one starts the word (rows GD2, security review). The scan
            # stops at a quote, a backslash, a paren or an earlier operator, so each byte is
            # crossed at most once per word.
            if (!redir[d]) {
              for (j = i - 1; j >= 1; j--) {
                if (substr(buf, j, 1) ~ /[A-Za-z0-9_=.\/:@%+,$}-]/) continue
                if (substr(buf, j, 1) == "{" && j > 1 && substr(buf, j - 1, 1) == "$") continue
                break
              }
              redir[d] = (substr(buf, j + 1, i - 1 - j) ~ /^[A-Za-z_][A-Za-z0-9_]*=/ && (j < 1 || substr(buf, j, 1) ~ /[ \t\n;&|(){]/ || substr(buf, j, 1) == BT))
            }
          }
        }
        else if (!(s == 0 && (c == " " || c == "\t"))) redir[d] = 0
        if (s == 0) {
          if (c == BS) {
            if (d >= 1) accbuf[d] = accbuf[d] c
            i++
            if (i <= n) { if (d >= 1) accbuf[d] = accbuf[d] substr(buf, i, 1) }
          }
          # A substitution right after a redirect operator, inside an enclosing body, is that
          # redirect`s target: the hole it leaves would let the redirect take the next word (the
          # tool) as its file, so a placeholder word stands in, as _cmd_vanish_pass does at the
          # top level (`echo $(2>$(echo x) eas update)`; guard-outward-cli rows ST2). It only
          # adds a letter to the enclosing body; the nested body is still emitted on its own.
          # Blanks only: with a backslash-newline before the substitution, the body is printed
          # on two lines and a placeholder would start the second one, the tool line, as a
          # command word of its own; left as a hole, that line starts with the tool and denies.
          else if (c == "$" && i < n && substr(buf, i+1, 1) == "(") {
            if (d >= 1 && atredir) accbuf[d] = accbuf[d] "x"
            depth++; state[depth] = 0; kind[depth] = "P"; accbuf[depth] = ""; redir[depth] = 0; parens[depth] = 0
            cmdpos[depth] = 1; casedepth[depth] = 0
            i++
          }
          else if (c == BT) {
            if (d >= 1 && kind[d] == "B") { print accbuf[d]; depth--; cmdpos[depth] = 0 }
            else if (d >= 1 && atredir) { accbuf[d] = accbuf[d] "x"; depth++; state[depth] = 0; kind[depth] = "B"; accbuf[depth] = ""; redir[depth] = 0; parens[depth] = 0; cmdpos[depth] = 1; casedepth[depth] = 0 }
            else { depth++; state[depth] = 0; kind[depth] = "B"; accbuf[depth] = ""; redir[depth] = 0; parens[depth] = 0; cmdpos[depth] = 1; casedepth[depth] = 0 }
          }
          else if (c == "$" && i < n && substr(buf, i+1, 1) == SQ) {
            state[d] = 3
            if (d >= 1) accbuf[d] = accbuf[d] c
            i++
            if (d >= 1) accbuf[d] = accbuf[d] SQ
          }
          else if (c == "$" && i < n && substr(buf, i+1, 1) == DQ) {
            state[d] = 2
            if (d >= 1) accbuf[d] = accbuf[d] c
            i++
            if (d >= 1) accbuf[d] = accbuf[d] DQ
          }
          else if (c == SQ) { state[d] = 1; if (d >= 1) accbuf[d] = accbuf[d] c }
          else if (c == DQ) { state[d] = 2; if (d >= 1) accbuf[d] = accbuf[d] c }
          # CASE/ESAC, command-position anchored (2026-09-13, this todo). A
          # case arm pattern (a with a closing paren) has no matching opener
          # for that paren, so the bare-paren counter just below can never
          # reach it. Recognising the bare words case/esac unconditionally
          # would be a deny-to-ALLOW regression generator on its own (an
          # argument such as `echo case` would open a depth nothing ever
          # closes, emptying the rendering), so both words count ONLY at
          # atcmd (a genuine command-word start for this level, which already
          # guarantees the preceding boundary) and ONLY as a whole word
          # (kwbound guards the trailing boundary). esac never decrements
          # below zero, so a decoy esac with no case open is inert. The
          # optional leading-paren arm form needs no extra handling: that
          # pair is balanced, so the EXISTING bare-paren counter absorbs it
          # before the casedepth guard below is ever reached.
          else if (c == "c" && atcmd && substr(buf, i, 4) == "case" && kwbound(substr(buf, i+4, 1))) {
            casedepth[d]++
            if (d >= 1) accbuf[d] = accbuf[d] "case"
            i += 3
          }
          else if (c == "e" && atcmd && substr(buf, i, 4) == "esac" && kwbound(substr(buf, i+4, 1))) {
            if (casedepth[d] > 0) casedepth[d]--
            if (d >= 1) accbuf[d] = accbuf[d] "esac"
            i += 3
          }
          # RESERVED-WORD COMMAND-POSITION OPENERS (found by post-implementation
          # review, fixed same change). `atcmd` alone missed a `case` nested
          # directly after `then`/`do`/`else`/`elif`/`time` -- these five
          # reserved words open a fresh command position with NO operator
          # between them and what follows. Ground-truthed live:
          # `e$(if true; then case x in a) : ;; esac; fi)as update --branch
          # preview` really invokes `eas update --branch preview`, and without
          # this arm the case never opened, so the arm`s `)` closed the
          # substitution early exactly like the original defect. Scoped to
          # match guard-outward-cli.sh`s OWN existing `_OUT_POS_PREFIX`, which
          # already absorbs precisely this five-word set as runner words --
          # not a new judgement call, the same precedent this file`s own
          # header already cites as the gap in the lib`s general verb anchor.
          #
          # STILL OPEN (found live by round-2 review): `if`/`while`/`until`
          # are NOT in this set, and a `case` nested directly after one of
          # them is still invisible -- `e$(if case x in a) : ;; esac; then
          # :; fi)as update --branch preview` (and the `while`/`until`
          # equivalents) really invoke `eas update --branch preview`
          # (ground-truthed live) and are silently ALLOWED. `_OUT_POS_PREFIX`
          # does not cover these three either, so this is a genuine
          # pre-existing sibling gap this todo`s scope does not require
          # closing, not a regression this change opened. Disclosed in
          # guard-outward-cli.sh`s DOCUMENTED RESIDUALS, pending an owner
          # decision on whether to fold it into a future widening pass.
          else if (c == "t" && atcmd && substr(buf, i, 4) == "then" && kwbound(substr(buf, i+4, 1))) {
            if (d >= 1) accbuf[d] = accbuf[d] "then"
            i += 3
            cmdpos[d] = 1
          }
          else if (c == "d" && atcmd && substr(buf, i, 2) == "do" && kwbound(substr(buf, i+2, 1))) {
            if (d >= 1) accbuf[d] = accbuf[d] "do"
            i += 1
            cmdpos[d] = 1
          }
          else if (c == "e" && atcmd && substr(buf, i, 4) == "else" && kwbound(substr(buf, i+4, 1))) {
            if (d >= 1) accbuf[d] = accbuf[d] "else"
            i += 3
            cmdpos[d] = 1
          }
          else if (c == "e" && atcmd && substr(buf, i, 4) == "elif" && kwbound(substr(buf, i+4, 1))) {
            if (d >= 1) accbuf[d] = accbuf[d] "elif"
            i += 3
            cmdpos[d] = 1
          }
          else if (c == "t" && atcmd && substr(buf, i, 4) == "time" && kwbound(substr(buf, i+4, 1))) {
            if (d >= 1) accbuf[d] = accbuf[d] "time"
            i += 3
            cmdpos[d] = 1
          }
          # BARE-PAREN DEPTH, per level, state 0 ONLY (2026-09-06). A bare `(`
          # opens a SUBSHELL inside a substitution body, and its `)` must not be
          # mistaken for the one closing the enclosing $(...). Before this, the
          # first `)` of `$( (:) )` closed the outer construct three characters
          # early and everything after it was re-scanned as if outside the
          # substitution. Gated to state 0 because a paren inside a quoted span
          # is literal text -- counting it there would unbalance the level and
          # reopen the very desynchronisation this closes.
          else if (c == "(") { parens[d]++; if (d >= 1) accbuf[d] = accbuf[d] c }
          else if (c == ")" && d >= 1 && kind[d] == "P" && parens[d] == 0 && casedepth[d] == 0) { print accbuf[d]; depth--; cmdpos[depth] = 0 }
          else if (c == ")" && parens[d] > 0) { parens[d]--; if (d >= 1) accbuf[d] = accbuf[d] c }
          else { if (d >= 1) accbuf[d] = accbuf[d] c }
        }
        else if (s == 1) {
          if (d >= 1) accbuf[d] = accbuf[d] c
          if (c == SQ) state[d] = 0
        }
        else if (s == 3) {
          if (c == BS) {
            if (d >= 1) accbuf[d] = accbuf[d] c
            i++
            if (i <= n) { if (d >= 1) accbuf[d] = accbuf[d] substr(buf, i, 1) }
          }
          else if (c == SQ) { state[d] = 0; if (d >= 1) accbuf[d] = accbuf[d] c }
          else { if (d >= 1) accbuf[d] = accbuf[d] c }
        }
        else {
          # s == 2: double-quote at this level -- the LIVE context this whole
          # function exists for. A substitution opener here starts a NEW
          # nested level exactly like the unquoted case; that recursion is
          # the fix.
          #
          # NO DOLLAR-SIGN QUOTE-SIGIL HANDLING HERE, deliberately unlike
          # state 0 above -- NO apostrophe or double-quote character appears
          # ANYWHERE in this comment block; this whole function body is
          # itself inside a bash single-quoted awk program, so a literal
          # apostrophe here would close that outer bash string early and
          # break the file (exactly the mistake a first version of this
          # comment made, see below). cmd_bare and cmd_words -- the two
          # PROVEN, already-shipped renderings this function sits beside --
          # have NO such sigil handling in their own double-quote branches
          # either (grep them for st == 2). The ANSI-C and locale-string
          # sigils are WORD-START constructs in real bash, meaningful only
          # where a NEW word is beginning; inside an ALREADY-OPEN double
          # quote there is no new word starting, so a dollar sign immediately
          # followed by a quote character there is just two ordinary literal
          # bytes, and that quote character is evaluated FRESH on the next
          # loop iteration -- a double-quote closes the span via the DQ
          # branch below (matching real bash exactly), and the ANSI-C form
          # has no special state-2 handler of its own at all, so it falls
          # through to accumulate as literal text like any other character.
          #
          # A first version of this branch copied state ZERO sigil handling
          # in here too, on the assumption the two branches should mirror
          # each other -- that assumption was wrong and cost a CRITICAL
          # (security review, 2026-09-02): a live command substitution
          # immediately preceded by the ANSI-C dollar-quote sigil, while
          # already inside an open double-quoted span, genuinely executes in
          # real bash (the sigil bytes print literally, proving bash never
          # treated them as quote delimiters there) -- but the erroneous
          # branch put THIS function into ANSI-C state at that sigil, which
          # never recognizes a paren-opener as starting a substitution, so
          # the live substitution was silently skipped. Ground-truthed by
          # running the exact string through a real bash and comparing
          # against the output this function itself produces; see
          # test-cmd-detect.sh for the pinned regression case.
          if (c == BS) {
            if (d >= 1) accbuf[d] = accbuf[d] c
            i++
            if (i <= n) { if (d >= 1) accbuf[d] = accbuf[d] substr(buf, i, 1) }
          }
          else if (c == "$" && i < n && substr(buf, i+1, 1) == "(") {
            depth++; state[depth] = 0; kind[depth] = "P"; accbuf[depth] = ""; redir[depth] = 0; parens[depth] = 0
            cmdpos[depth] = 1; casedepth[depth] = 0
            i++
          }
          else if (c == BT) {
            depth++; state[depth] = 0; kind[depth] = "B"; accbuf[depth] = ""; redir[depth] = 0; parens[depth] = 0
            cmdpos[depth] = 1; casedepth[depth] = 0
          }
          else if (c == DQ) { state[d] = 0; if (d >= 1) accbuf[d] = accbuf[d] c }
          else { if (d >= 1) accbuf[d] = accbuf[d] c }
        }
      }
      while (depth >= 1) { print accbuf[depth]; depth-- }
    }'
}

# cmd_words_deep <command>  → cmd_words(command), joined by NEWLINE with
# cmd_words(body) for every command-substitution body cmd_extract_substitutions
# finds (recursively, so a substitution nested inside another still gets its
# own line).
#
# CALLING CONVENTION DIFFERS from cmd_bare/cmd_words/cmd_extract_substitutions,
# deliberately: those three read the command from STDIN (`printf '%s' "$1" |
# cmd_words`); this one takes it as `$1` directly, like the cmd_is_* wrapper
# functions below, because its body needs the same command text more than
# once (once for cmd_words, once for cmd_extract_substitutions) and re-reading
# stdin a second time is not possible in a plain pipeline. Call it as
# `cmd_words_deep "$CMD"` — piping into it (`... | cmd_words_deep`) leaves its
# own `$1` unset under this file's callers' `set -u` and aborts with an
# "unbound variable" error (caught empirically integrating this into
# guard-outward-cli.sh — the first version of that call site got this wrong).
#
# NEWLINE-joined, never concatenated: grep's `^`/`$` and this file's
# own separator classes are per-line (verified: `grep -oE 'a[^;]*'` over
# multi-line input never spans a match across the newline), so each extracted
# body starts a fresh command position and cannot graft its own tokens onto an
# adjacent line's — the exact "seam spells tokens present in neither string"
# hazard this file's `scan_renderings` already documents for its own three-source join.
#
# DENY-SHAPED CONSUMERS ONLY — never call this from a check that GRANTS
# something (a carve-out, an allow) rather than only adding a deny. Widening
# can only ADD a match, which is safe for every deny/warn consumer in this
# file, but is UNSAFE for a check keyed on a flag's ABSENCE-grants-nothing /
# PRESENCE-grants-something shape (guard-outward-cli.sh's `gh pr merge --auto`
# carve-out is the one such check in this codebase) — a decoy substitution
# manufacturing that flag as its own, unrelated invocation must never be read
# as satisfying a DIFFERENT command's carve-out. Plain `cmd_words` stays
# byte-identical (this function does not modify it) specifically so that
# check can keep reading it unchanged. See lib/cmd-detect.sh's own header and
# guard-outward-cli.sh's carve-out comments for the fuller reasoning.
#
# EMPTY-OUTPUT INVARIANT PRESERVED: this always calls plain `cmd_words` FIRST,
# unconditionally, so a broken/absent awk still produces the same "empty from
# a non-empty command" signature the existing blocking-gate detectors already
# check for — a bug or pathological input inside cmd_extract_substitutions can
# only cost the ADDED matches, never corrupt or blank the base rendering.
cmd_words_deep() {
  printf '%s' "$1" | cmd_words
  printf '%s' "$1" | cmd_extract_substitutions | _cmd_words_awk 1
}

# cmd_words_vanished <cmd> -- a rendering in which every construct PROVABLY
# capable of expanding to the empty string is DELETED, so a verb split by a
# vanishing sigil rejoins into the word bash actually builds. Makes the
# mid-token case (`me` + vanishing sigil + `rge` -> argv `merge`) VISIBLE, which
# no boundary character class can reach because the verb is SPLIT, not bounded.
#
# "MAKES VISIBLE", not "closes" -- corrected 2026-09-06 after the security
# review of PR #926. The earlier wording said this function CLOSES the mid-token
# case. It cannot: a rendering closes nothing on its own. Whether a case is
# closed depends entirely on which gates run BEFORE this rendering is computed
# and which consumers actually READ it, and PR #926 shipped with a prefilter
# that exit 0'd first (the tool position) and consumers that read this only as
# an `if [ -z "$deep" ]` fallback (the flag position). Both were live bypasses
# under a comment claiming closure. A producer's header must describe what it
# PRODUCES; only the consumer can claim a case is closed.
#
# Consumes lib/cmd-detect.sh:cmd_words. Takes the command as $1 directly, the
# same calling convention as cmd_words_deep (piping in instead leaves $1
# unset under this file's callers' `set -u` and aborts) -- NOT the stdin
# convention plain cmd_words/cmd_bare/cmd_extract_substitutions use. Produces
# ONE line on stdout with NO trailing newline (unlike cmd_words_deep, this is
# not newline-joined with anything -- there is nothing to join). WIRED
# 2026-09-05 into guard-outward-cli.sh, which is its only caller: it feeds
# $WORDS_SCAN (the boolean-matcher union), _out_max_count (the per-rendering
# occurrence maximum), the GH_API_CLAUSE cuts (all of them; see _GH_API_ITEMS), gh_pr_clause_has_repo's clause
# loop and scan_renderings' flag scan, and since rows CB it is also run on the
# comment-stripped text ($WORDS_UNCOMMENTED_VANISHED). Never $WORDS, whose one grant-shaped
# reader must not see a deletion-synthesized flag.
#
# EVERY CONSUMER UNIONS THIS IN; NONE SUBSTITUTES IT FOR the deep rendering, and
# that distinction is not stylistic. cmd_words_deep APPENDS, so "this check is
# deny-shaped, so a wider rendering can only ADD a deny" is sound for it. This
# function DELETES, and deletion DISARMS any check triggered by a token's
# PRESENCE (`--repo`, `--admin`, `--auto-submit`, a literal HTTP method, a
# `$`/backtick). Three of the four CRITICALs in the PR #926 security review were
# that one invalid transfer, written into three separate comments as if proven.
# A consumer that reads this rendering INSTEAD of the deep one -- including the
# `if [ -z "$deep" ]; then use_vanished; fi` shape, which is substitution
# wearing a fallback's clothes -- reopens them.
#
# UNBALANCED INPUT is asymmetric depending on which construct is unbalanced:
# an unterminated $(...)/backtick emits NOTHING (see the depth check at the
# end of the awk program) -- but an unterminated ${ with no closing `}`
# anywhere in the rest of the string is a SAFE MISS instead: the lone `$` is
# emitted literally and scanning continues normally, same as any other
# ordinary character. Neither shape can manufacture a rejoined verb, which is
# why both are safe, but a caller must not assume empty-output uniformly means
# unbalanced.
#
# DENY-SHAPED CONSUMERS ONLY. Over-deletion here produces an over-DENIAL (a
# `${x}` that is actually set renders a word the shell would not build), which
# is the safe direction for a deny gate and the unsafe direction for a segment
# extractor -- which is why this is a separate rendering and not a change to
# cmd_words. This is the OPPOSITE operation to cmd_words_deep
# (lib/cmd-detect.sh:cmd_words_deep): that one EXTRACTS and APPENDS
# substitution bodies so a verb hiding inside one is still seen; this one
# DELETES them so a verb split by a vanishing one is still seen. Both are
# wanted; neither subsumes the other.
#
# THE ALLOW-LIST IS THE POINT. An expansion form must be proven capable of
# evaluating to EMPTY before it may be deleted, not merely opened with `${`
# (see cmd_git_branch_create_segment's KNOWN RESIDUALS item 4: a pass that
# deleted `${#x}` -- always a non-empty digit string -- manufactured a clean
# boundary for text that can never execute, and was reverted). Deletable:
#   ${name}  ${!name}  ${name:-}  ${name-}  ${name:+}  ${name+}  ${name:=}
#   ${name=}  $(...)  `...`
# Left verbatim: everything else, ${#name} foremost.
#
# NO BALANCED-BRACE WALK IS NEEDED, and that is not an oversight: every
# deletable body above is brace-free by construction, so scanning to the next
# `}` and testing the body against the grammar is provably sufficient. A
# nested form (`${a:-${b}}`) fails the grammar test and is left alone -- a
# safe MISS, never a false match: the two literal `{`/`}` bytes of each brace
# pair stay in the rendering, so no two halves of a split verb can rejoin
# through it. This is NOT the reverted pass's hazard (that pass deleted a
# NEVER-empty form outright); a safe miss just fails to widen coverage.
#
# ORDER IS LOAD-BEARING: `${...}` is tested BEFORE the `$(...)` walk descends,
# never after. Reversed, `${x:-$(echo hi)}` -- which can never be empty --
# would have its inner substitution deleted first, leaving `${x:-}`, which
# then matches the empty-default grammar and is deleted too. Two individually
# correct passes composing into exactly the regression this allow-list exists
# to prevent. THE MECHANISM: on a grammar-test FAILURE, the entire matched
# span -- from the opening `$` through the first `}` found, inclusive -- is
# copied out VERBATIM (or dropped, at depth >= 1) and `i` is advanced past it
# in ONE step, exactly like the success path advances past a deletion. The
# span's interior is never re-scanned character-by-character, so an embedded
# $(...)/backtick inside a non-empty default is never independently reached
# and deleted. (An earlier draft of this function emitted only the bare `$`
# on grammar failure and let the loop re-scan the body normally -- exactly
# the reversed-pass-order bug this comment warns against; caught before this
# landed by running `${x:-$(echo hi)}` through it and observing `${x:-}`
# come out, not the input unchanged.)
#
# Quote states mirror cmd_extract_substitutions exactly (0 unquoted, 1 single,
# 2 double, 3 ANSI-C): a substitution inside single quotes is INERT and must
# survive, or the rendering forges a verb the shell never builds. The
# backtick-close and `)`-close conditions are gated to state 0 ONLY, never
# state 2, for the same reason cmd_extract_substitutions gates them that way
# (see that function's own s==2 comment): a `)` or backtick met while still
# inside a double-quoted span nested in an outer $(...)/backtick body does
# NOT close the outer construct in real bash, so closing early there would
# reopen quote-tracking on already-consumed text and corrupt everything after
# it. Sharing the close condition across both states unconditionally (an
# earlier draft did exactly this) let `$(echo "a)b")` close after the FIRST
# `)`, and let a backtick nested inside a double-quoted span inside an outer
# backtick body close the OUTER span instead of opening its own -- both
# caught by comparing this function's output against cmd_extract_substitutions
# on the same input (see the differential pins in test-cmd-detect.sh) before
# either draft shipped.
# _cmd_vanish_pass <pcount>  -- ONE pass of the vanishing rendering, reading the
# command text on STDIN. `pcount=1` counts bare-paren depth (so a subshell inside
# a substitution does not close it early); `pcount=0` reproduces the ORIGINAL
# close semantics exactly -- first unquoted `)` wins -- while keeping every other
# deletion this rendering performs. Not called directly by anything but
# cmd_words_vanished, which unions the two.
_cmd_vanish_pass() {
  awk -v pcount="$1" '
    # ANSI-C decoding helpers. BSD awk (this runtime) has NO strtonum, so hex and
    # octal are converted by digit-position lookup rather than a library call.
    function hexval(s,   k, v, p) {
      v = 0
      for (k = 1; k <= length(s); k++) {
        p = index("0123456789abcdef", tolower(substr(s, k, 1))) - 1
        v = v * 16 + p
      }
      return v
    }
    function octval(s,   k, v) {
      v = 0
      for (k = 1; k <= length(s); k++) v = v * 8 + (substr(s, k, 1) + 0)
      return v
    }
    # A decoded byte is emitted LITERALLY only when it is inert to cmd_words
    # state (not a quote, backslash or dollar) and to every consumer boundary
    # class in this file and in guard-outward-cli.sh (not whitespace, not a
    # separator, not a command-position opener or closer). Everything else
    # becomes the placeholder, which keeps the span ONE argv word and makes
    # syntax injection through a decoded byte structurally impossible.
    function safech(ch) {
      return (ch != "" && index(SAFE, ch) > 0) ? ch : PH
    }
    # kwbound(ch): true when ch is a REAL bash word-terminator -- empty (end
    # of buffer), a blank (space or tab), a newline, or a shell operator
    # character (; & | ( ) < >). This is the word-end test the case/esac
    # recognizer below needs so it never fires mid-word (casexyz, lowercase).
    # CORRECTED (post-implementation review, round 1): the ORIGINAL version
    # treated ANY non-identifier character as a boundary, but bash word
    # boundaries are far narrower than that -- `=` is not a terminator
    # (case=2 is ONE word, never the keyword case followed by =2), and
    # neither is a backtick or `$` (case`x`/case$x glue onto the same word
    # too). Ground-truthed live: `e$(case x in a) : ; case=2 ;; esac)as
    # update --branch preview` really invokes `eas update --branch preview`
    # in real bash, and the old kwbound let the embedded `case=2` spuriously
    # re-open casedepth, permanently suppressing the substitution close and
    # ALLOWing the publish on the precise path. `#` is deliberately excluded:
    # it only starts a comment at WORD START, so mid-word it is not a
    # terminator either (case#x is one word).
    # CORRECTED AGAIN (post-implementation review, round 2): the round-1 fix
    # above ALSO wrongly included `\r` (carriage return) as a terminator.
    # This file already carries a mutation-confirmed precedent for exactly
    # this byte class, ~1300 lines below (search "THE BOUNDARY WHITESPACE
    # MUST BE"): bash`s tokenizer does not treat CR (or VT/FF) as
    # word-separating at all -- glued between two halves of a word they fuse
    # into ONE token, the same shape as `=` above. Ground-truthed live with a
    # literal CR byte: `e$(case x in a) : ; case<CR>2 ;; esac)as update
    # --branch preview` really invokes `eas update --branch preview` (the CR
    # fuses into `case<CR>2`, one non-keyword word), and the `\r` entry in
    # kwbound spuriously re-opened casedepth on it -- the SAME regression
    # class as the `=` fix, reintroduced through a different decoy byte one
    # round later. `\n` stays IN the set (newline genuinely IS a bash command
    # separator, unlike CR/VT/FF); only `\r` was removed.
    function kwbound(ch) { return (ch == "" || ch == " " || ch == "\t" || ch == "\n" || ch == ";" || ch == "&" || ch == "|" || ch == "(" || ch == ")" || ch == "<" || ch == ">") }
    # CODE 0 EMITS NOTHING, and that is the one case here that is a security
    # property rather than a fidelity one. Verified by od, bash 3.2:
    # e$(sq)\0(sq)as builds the three bytes `eas` -- the NUL is DROPPED and the token
    # REJOINS. Emitting a placeholder there would render `exas`, which matches no
    # deny pattern, so the guard would ALLOW a real invocation. zsh keeps a NUL
    # byte instead, which cannot survive execve either; deleting is the
    # over-DENY direction and over-denial is this rendering documented posture.
    # Every other sub-space or DEL code becomes the placeholder: those are real
    # bytes in argv that keep the token split, exactly like a separator inside a
    # quoted span.
    function fromcode(code) {
      if (code == 0) return ""
      return (code >= 32 && code < 127) ? safech(sprintf("%c", code)) : PH
    }
    BEGIN {
      SQ = sprintf("%c", 39); DQ = "\""; BS = "\\"; BT = sprintf("%c", 96); PH = "x"
      SAFE = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_./:=+,@%"
    }
    { buf = buf $0 "\n" }
    END {
      n = length(buf); depth = 0; state[0] = 0; parens[0] = 0; out = ""
      cmdpos[0] = 1; casedepth[0] = 0
      for (i = 1; i <= n; i++) {
        c = substr(buf, i, 1); d = depth; s = state[d]
        # COMMAND-POSITION TRACKING, read-then-set at the top of the
        # iteration, before any branch below can `continue` past a trailing
        # update -- see the mirrored comment in cmd_extract_substitutions,
        # which this shares the shape with (including the round-2 `\r`
        # correction -- CR does not preserve command position, it clears it
        # like any other non-blank byte). Whitespace (space/tab) preserves
        # whatever cmdpos[d] already was; a reset operator sets it; anything
        # else clears it.
        atcmd = cmdpos[d]
        if (c == ";" || c == "&" || c == "|" || c == "(" || c == "{" || c == "!" || c == "\n") cmdpos[d] = 1
        else if (c != " " && c != "\t") cmdpos[d] = 0
        if (s == 0 || s == 2) {
          if (c == BS) {
            if (d == 0) out = out c
            i++
            if (i <= n && d == 0) out = out substr(buf, i, 1)
            continue
          }
          if (c == "$" && i < n && substr(buf, i+1, 1) == "{") {
            j = index(substr(buf, i+2), "}")
            if (j > 0) {
              body = substr(buf, i+2, j-1)
              if (body ~ /^!?[A-Za-z_][A-Za-z0-9_]*$/ || \
                  body ~ /^[A-Za-z_][A-Za-z0-9_]*(:?[-+=])?$/) {
                i = i + 1 + j
                continue
              }
              if (d == 0) out = out substr(buf, i, j + 2)
              i = i + 1 + j
              continue
            }
            if (d == 0) out = out c
            continue
          }
          if (c == "$" && i < n && index("!@*123456789", substr(buf, i+1, 1)) > 0) {
            i++
            continue
          }
          # ARITHMETIC EXPANSION IS NOT SPECIAL-CASED, and the removal of that
          # arm is deliberate. It once copied `$((...))` out VERBATIM, because
          # arithmetic is never empty and deleting it manufactures `foo` from
          # `f$((1+2))oo` (real argv `f3oo`) -- the ${#x} hazard.
          #
          # WHY IT IS GONE (2026-09-07, security review of this change). Deciding
          # "is this span arithmetic?" from text is undecidable here, and every
          # attempt produced a defect: the end-finder was quote-blind (CRITICAL),
          # then comment-blind, then command-list-blind, and then separator-blind
          # -- `$((X)|(Y))` is a command SUBSTITUTION bash executes: run
          # `e$((:)|(:))as` through a real shell and it really invokes `eas`.
          # Seven separator
          # spellings (`|`, `&&`, `||`, `&`, `|&`, a bare SPACE, a TAB) reached a
          # live invocation, and the arm is what PRESERVED them: without it the
          # bare-paren counter deletes the span and the verb rejoins.
          #
          # The arm only ever prevented a FALSE POSITIVE -- an over-denial, never
          # a bypass -- so trading four defects and seven live spellings for it
          # was the wrong direction for a deny gate. Its measured value was also
          # zero: across 3,883 unique commands in this project`s own history, the
          # mid-token `$((` shape it protects appears TWICE, and both are this
          # suite`s own fixtures. Deleting the arm is the simplification, not a
          # regression to be repaired by a fifth grammar bet.
          #
          # CONSEQUENCE, pinned in test-cmd-detect.sh: `$((expr))` now deletes
          # like any other `$(...)`, so a gated verb split by one renders as
          # rejoined. That is an over-DENIAL, which this rendering documents as
          # its safe direction.
          # A substitution right after a redirect operator is its target, and bash never runs a
          # redirect whose target expands to nothing (ambiguous redirect): a placeholder word stands
          # in, so the redirect does not take the next word (the tool) as its file
          # (`2>$(echo x) eas update`; guard-outward-cli rows ST). Blanks and a backslash-newline line
          # continuation may sit between the operator and the substitution, as bash joins them.
          if (c == "$" && i < n && substr(buf, i+1, 1) == "(") {
            if (d == 0 && s == 0 && out ~ /[<>]&?([ \t]|\\\n)*$/) out = out PH
            depth++; state[depth] = 0; kind[depth] = "P"; parens[depth] = 0
            cmdpos[depth] = 1; casedepth[depth] = 0
            i++
            continue
          }
          if (c == BT) {
            if (s == 0 && d >= 1 && kind[d] == "B") { depth--; cmdpos[depth] = 0 }
            else {
              if (d == 0 && s == 0 && out ~ /[<>]&?([ \t]|\\\n)*$/) out = out PH
              depth++; state[depth] = 0; kind[depth] = "B"; parens[depth] = 0; cmdpos[depth] = 1; casedepth[depth] = 0
            }
            continue
          }
          # BARE-PAREN DEPTH, per level, state 0 ONLY (2026-09-06) -- the mirror
          # of the counter in cmd_extract_substitutions, applied in the SAME
          # change because a detector widened without its sibling consumer is
          # the documented recurring defect of this file. A bare `(` opens a SUBSHELL
          # inside a substitution body; before this, the first `)` of `$( (:) )`
          # closed the outer construct three characters early, leaving a stray
          # `)` in the rendering so `eas` never re-formed and the guard ALLOWED a
          # real OTA publish. NEITHER arm emits or suppresses anything: the
          # counter changes only the CLOSE DECISION, so a paren at depth 0 is
          # still written out exactly as before. Gated to state 0 for the same
          # reason the close condition is -- a paren inside a quoted span is
          # literal text, and counting it there would unbalance the level.
          # pcount=0 never increments, so parens[d] stays 0 and the close below
          # fires at the FIRST unquoted `)` -- byte-for-byte the original
          # semantics. That pass is what the union restores; see the function
          # header for why a second pass exists at all.
          if (c == "(" && s == 0 && pcount) parens[d]++
          if (c == ")" && s == 0) {
            if (d >= 1 && kind[d] == "P" && parens[d] == 0 && casedepth[d] == 0) { depth--; cmdpos[depth] = 0; continue }
            if (parens[d] > 0) parens[d]--
          }
          # CASE/ESAC, command-position anchored, COUNTING PASS ONLY
          # (2026-09-13, cmd-detect-case-arm todo) -- gated on `pcount` so the
          # BLIND pass (cmd_words_vanished_blind, pcount=0) stays exactly as
          # it was: this rendering exists to be UNIONED with that one at the
          # consumer, never substituted for it, and adding case-tracking to
          # both would collapse that union (an unterminated `case` with no
          # matching `esac` would then empty BOTH renderings, a deny->ALLOW
          # regression the union exists to prevent). Same recognition rule as
          # cmd_extract_substitutions: only at a genuine command-word start
          # (atcmd) and only as a whole word (kwbound). Gated to `d >= 1`
          # because only the closing condition just above ever reads
          # casedepth, so tracking it at depth 0 (outside every substitution)
          # would be inert bookkeeping.
          if (pcount && d >= 1 && s == 0 && atcmd && c == "c" && substr(buf, i, 4) == "case" && kwbound(substr(buf, i+4, 1))) {
            casedepth[d]++
            i += 3
            continue
          }
          if (pcount && d >= 1 && s == 0 && atcmd && c == "e" && substr(buf, i, 4) == "esac" && kwbound(substr(buf, i+4, 1))) {
            if (casedepth[d] > 0) casedepth[d]--
            i += 3
            continue
          }
          # RESERVED-WORD COMMAND-POSITION OPENERS, same fix and same
          # gating as cmd_extract_substitutions -- see that function`s
          # header for the full rationale and the ground-truthed live
          # construction. `then`/`do`/`else`/`elif`/`time` open a fresh
          # command position with no operator before them; without this,
          # `case` nested directly after one of them was never recognised
          # as command position and its arm`s `)` closed the substitution
          # early exactly like the original defect. Gated identically to
          # case/esac (pcount + d>=1): nothing downstream reads cmdpos
          # outside the counting pass`s own case/esac recognition, and at
          # d>=1 no branch here ever emits to `out` regardless, so gating
          # costs nothing and keeps this extension`s scope exactly as wide
          # as case/esac`s own.
          if (pcount && d >= 1 && s == 0 && atcmd && c == "t" && substr(buf, i, 4) == "then" && kwbound(substr(buf, i+4, 1))) {
            i += 3
            cmdpos[d] = 1
            continue
          }
          if (pcount && d >= 1 && s == 0 && atcmd && c == "d" && substr(buf, i, 2) == "do" && kwbound(substr(buf, i+2, 1))) {
            i += 1
            cmdpos[d] = 1
            continue
          }
          if (pcount && d >= 1 && s == 0 && atcmd && c == "e" && substr(buf, i, 4) == "else" && kwbound(substr(buf, i+4, 1))) {
            i += 3
            cmdpos[d] = 1
            continue
          }
          if (pcount && d >= 1 && s == 0 && atcmd && c == "e" && substr(buf, i, 4) == "elif" && kwbound(substr(buf, i+4, 1))) {
            i += 3
            cmdpos[d] = 1
            continue
          }
          if (pcount && d >= 1 && s == 0 && atcmd && c == "t" && substr(buf, i, 4) == "time" && kwbound(substr(buf, i+4, 1))) {
            i += 3
            cmdpos[d] = 1
            continue
          }
        }
        if (s == 0) {
          if (c == "$" && i < n && (substr(buf, i+1, 1) == SQ || substr(buf, i+1, 1) == DQ)) {
            if (substr(buf, i+1, 1) == SQ) state[d] = 3; else state[d] = 2
            # The ANSI-C sigil is CONSUMED, not emitted -- see the state-3
            # decoder below. The locale form $"..." keeps its old passthrough.
            if (d == 0 && substr(buf, i+1, 1) == DQ) out = out c substr(buf, i+1, 1)
            i++
          }
          else if (c == SQ) { state[d] = 1; if (d == 0) out = out c }
          else if (c == DQ) { state[d] = 2; if (d == 0) out = out c }
          else { if (d == 0) out = out c }
        }
        else if (s == 1) { if (d == 0) out = out c; if (c == SQ) state[d] = 0 }
        else if (s == 3) {
          # ANSI-C RESPELLING IS DECODED HERE, not passed through (2026-09-06).
          # $(sq)\x61(sq) is not empty, but it RESPELLS a character, which splits a
          # token just as effectively as a vanishing expansion: e + $(sq)\x61(sq) + s
          # is really the single word eas, and the guard could not see it.
          # Previously this branch copied the span verbatim and cmd_words then
          # rendered each escape as two placeholder letters, so \x61 became xx61
          # and the verb never re-formed.
          #
          # DECODED HERE AND NOT IN cmd_words, deliberately. This rendering is
          # DENY-SHAPED CONSUMERS ONLY, so a decoder here can never manufacture a
          # flag that GRANTS a carve-out; cmd_words is read by the one
          # grant-shaped check in this codebase (the --auto carve-out, via
          # $WORDS). Blast radius is also one rendering here versus all seven
          # fast-path hooks there.
          #
          # THE OUTPUT OF THIS FUNCTION IS RE-SCANNED BY cmd_words, so a decoded
          # byte is not inert -- a decoded quote would open a span and corrupt
          # everything after it. Only characters that are inert to BOTH cmd_words
          # state and every consumer boundary class are emitted literally; every
          # other decoded byte becomes the placeholder. That is a structural
          # closure of the injection surface, not an enumeration of bad bytes.
          if (c == BS && i < n) {
            i++
            esc = substr(buf, i, 1)
            code = -1
            if (esc == "x") {
              hv = ""
              while (length(hv) < 2 && i < n && index("0123456789abcdefABCDEF", substr(buf, i+1, 1)) > 0) {
                i++; hv = hv substr(buf, i, 1)
              }
              if (hv != "") code = hexval(hv)
            }
            else if (esc == "u" || esc == "U") {
              maxd = (esc == "u") ? 4 : 8
              hv = ""
              while (length(hv) < maxd && i < n && index("0123456789abcdefABCDEF", substr(buf, i+1, 1)) > 0) {
                i++; hv = hv substr(buf, i, 1)
              }
              if (hv != "") code = hexval(hv)
            }
            else if (index("01234567", esc) > 0) {
              ov = esc
              while (length(ov) < 3 && i < n && index("01234567", substr(buf, i+1, 1)) > 0) {
                i++; ov = ov substr(buf, i, 1)
              }
              code = octval(ov)
            }
            # \cX consumes the X. Emitting only one placeholder for the `c` and
            # then letting X fall through as a literal rendered \cA as `xA`,
            # two characters where real bash builds one control byte.
            # \cX consumes its operand -- BUT NOT WHEN THE OPERAND IS THE CLOSING
            # QUOTE. Consuming it unconditionally ate the `(sq)` that ends the span,
            # so state 3 never exited and every later byte was placeholder-mangled:
            # the `${...}`/`$(` deletion arms are gated on s == 0 || s == 2 and
            # never ran again. A two-character decoy anywhere EARLIER in the string
            # therefore disarmed both vanishing renderings for everything after it:
            #     x=$(sq)\c(sq); e${UNSET}as update --branch preview
            #     main DENY   this branch ALLOW   real argv: eas update ...
            # A DENY->ALLOW regression introduced by this PR, bisected to the
            # commit that added ANSI-C decoding, and live for 40/40 combinations
            # of gated family x split mechanism. Real bash 3.2 renders $(sq)\c(sq) as a
            # single backslash and zsh as `c`; NEITHER consumes the closing quote.
            # The corruption is forward-only, which is what bounds it: a trailing
            # $(sq)\c(sq) after the verb denies on every version.
            #
            # THE GUARD IS ON THE CLASS, NOT ON TWO BYTES. A first repair excluded
            # only SQ and was defeated one round later by a BACKSLASH operand:
            # consuming it shifted escape pairing by one, so the NEXT backslash
            # paired with the closing quote and the span again never ended.
            #     x=$(sq)\c\\(sq); e${UNSET}as update --branch preview
            #     main DENY   that repair ALLOW   real argv: eas update ...
            # Enumerating a second bad byte would have invited a third. The rule
            # below is bash-s own lexer instead: inside $(sq)...(sq) a backslash escapes
            # exactly ONE character and an unescaped quote terminates, so `\c` may
            # never consume a character that is itself structurally significant.
            else if (esc == "c") {
              cop = (i < n) ? substr(buf, i+1, 1) : ""
              if (cop != "" && cop != SQ && cop != BS) i++
              # \c@, \c<space> and \c(backtick) all decode to NUL, which bash
              # DROPS -- so the token REJOINS and the rendering must delete, not
              # emit a placeholder. Exactly the rule fromcode() already applies to
              # \0, verified the same way (od on the real argv): e$(sq)\c@(sq)as builds
              # the three bytes `eas`. Missing this left `e$(sq)\c@(sq)as update` ALLOWED
              # while the sibling \0 and \x00 spellings denied.
              #
              # THESE THREE ARE BASH SEMANTICS ONLY, and the sibling \0 comment
              # above already carries its own zsh clause -- this one omitted it.
              # zsh 5.9 does not implement \cX at all: it renders $(sq)\c@(sq) as the
              # literal `c@`, so all three deletions are OVER-denials there. Safe
              # direction, and worth stating so a later round does not re-derive
              # it. RESIDUAL, deliberately not chased: bash masks the LEAD BYTE of
              # a multibyte operand (U+0800..U+0FFF collapses to NUL) and consumes
              # the whole character, while this scan is byte-oriented -- so
              # `e$(sq)\c<3-byte char>(sq)as` rejoins in bash and renders split here.
              # No deny is lost (main allows it identically) and it is reachable
              # only through the documented `bash -c` residual, which already
              # allows the completely unobfuscated spelling.
              code = (cop == "@" || cop == " " || cop == BT) ? 0 : -3
            }
            # \a \b \e \E \f \n \r \t \v \\ \(sq) \" \? -- a control character, a
            # quote, a backslash or punctuation, never a word character. The
            # list must be COMPLETE: omitting `r` sent \r down the unknown-escape
            # arm below, which emits TWO characters, and the byte-exact ground
            # truth caught it as `xr` against a real one-byte argv.
            else if (index("abeEfnrtv\\" SQ DQ "?", esc) > 0) { code = -3 }
            # ANY OTHER escape is kept by BOTH shells as the backslash AND the
            # character, two bytes (verified by od: bash 3.2 and zsh both build
            # `e\qas` for e$(sq)\q(sq)as), so it must render as two, not one.
            else { if (d == 0) out = out PH safech(esc); code = -4 }
            # A HEX OR UNICODE ESCAPE WITH ZERO DIGITS IS AN UNKNOWN ESCAPE, not a
            # control character. `$(sq)\x(sq)` is the literal two bytes backslash-x in real
            # bash (verified by execution), but the branches above leave `code`
            # at its -1 initialiser when the digit loop consumes nothing, and
            # fromcode(-1) returns ONE placeholder -- indistinguishable from the
            # -3 "known single-byte control escape" case. A sentinel collision:
            # -1 meant "parsed nothing" and -3 meant "deliberately one char", and
            # only -3 was handled. Re-route to the two-character arm so the
            # rendering keeps bash-s own byte count.
            if (code == -1) { if (d == 0) out = out PH safech(esc); code = -4 }
            if (d == 0 && code != -4) out = out fromcode(code)
          }
          else if (c == SQ) { state[d] = 0 }
          else { if (d == 0) out = out safech(c) }
        }
        else {
          if (c == DQ) { state[d] = 0; if (d == 0) out = out c }
          else { if (d == 0) out = out c }
        }
      }
      # Unbalanced input swallowed the tail. Over-deletion is the direction
      # that MANUFACTURES matches, so emit nothing rather than a truncated
      # rendering.
      if (depth >= 1) exit
      sub(/\n$/, "", out)
      printf "%s", out
    }'
}

cmd_words_vanished() {
  printf '%s' "$1" | _cmd_vanish_pass 1 | cmd_words
}

# cmd_words_vanished_blind <cmd>  -- the SECOND HALF of the vanishing rendering,
# and a SEPARATE VARIABLE rather than an extra line inside cmd_words_vanished.
#
# WHY IT EXISTS. The bare-paren counter moved the close decision LATER, which is
# right for a subshell and wrong for a construct the counter cannot read: a `(`
# inside a shell COMMENT (`e$(: # (` newline `)as update`) is inert to bash but
# counted here, so the level never closed, the rendering came back EMPTY, and a
# real OTA publish that the OLD close semantics DENIED was ALLOWED. Confirmed
# against a PATH-stubbed binary -- a DENY->ALLOW regression, not a missed
# widening. This function reproduces those old semantics (first unquoted `)`
# wins) while keeping every other deletion, so the two are UNIONED at the
# consumers rather than one SUBSTITUTED for the other -- the rule
# cmd_words_vanished`s own header states, applied to itself.
#
# Comment-tracking was considered and rejected: `#` opens a comment only at word
# start, so a wrong guess there under-counts, closes early, and re-opens the
# original bug -- a fifth grammar bet to repair the fourth.
#
# RETRACTED 2026-09-07, and the narrowing matters. This comment shipped the claim
# "a union has no missed-deny direction at all". THAT IS FALSE, and review found
# the counter-example by COMPOSING the two mechanisms the union is built from:
#
#     e$( (: # (        <- a bare-paren subshell whose body also holds a comment
#     ) )as update --branch preview
#
# The counting pass counts BOTH the subshell `(` and the comment `(`, so the level
# never closes and it emits nothing; the blind pass closes at the first unquoted
# `)` -- the SUBSHELL closer -- so `eas` never re-forms. Both halves fail on the
# same input, and it is a live invocation (PATH-stubbed ground truth). ALLOW on
# `main` too, so this is a pre-existing class rather than something the union
# opened -- but the sentence claiming coverage was written here by this change.
#
# THE TRUE STATEMENT IS NARROWER: a union of two close semantics covers each
# mechanism IN ISOLATION; it does not cover their COMPOSITION, because neither
# pass is correct for an input that defeats both. Whoever adds a third pass should
# assume the same is true of it. Tracked at
# todos/archive/P1-2026-09-07-outward-cli-guard-threat-model-decision.md
#
# WHY NOT A SECOND LINE INSIDE cmd_words_vanished, which was tried first and
# MEASURED WRONG: guard-outward-cli.sh`s `_out_max_count` COUNTS occurrences
# across a rendering, so two lines carrying the same `gh api` turned ONE
# occurrence into two and tripped the ">1 occurrence means ambiguous" branch.
# Found in a false-positive harvest over real command history, on a genuine
# `gh api` read that had denied nowhere before. Keeping the renderings in
# separate variables lets each be counted on its own, which is what "the larger
# of the per-rendering counts" always meant.
#
# DENY-SHAPED CONSUMERS ONLY, same contract as cmd_words_vanished.
cmd_words_vanished_blind() {
  printf '%s' "$1" | _cmd_vanish_pass 0 | cmd_words
}

# cmd_strip_comments <cmd>  -- the command with every shell COMMENT deleted: an
# unquoted `#` at the start of a word, up to (not including) the next newline.
# The flat renderings above keep no comment state, and two things in a comment
# then hid the NEXT line from them. A backslash-newline at the end of a comment
# was read as a line continuation and joined that line onto the comment
# (`echo hi # a\` newline `eas update` rendered as `# aeas update`), and a quote
# character in a comment opened a span that swallowed it (`echo hi # it's`
# newline `eas update`). Bash ends a comment at the newline, and a backslash or a
# quote inside it is plain comment text, so the gated command runs.
#
# "Start of a word" is: the start of the command, or right after a blank, a
# newline, or one of `; & | ( ) < >`. Mid-word `#` (`issue#42`, `${#x}`, `$#`)
# is literal, and so is one escaped by a backslash or inside any quote form.
# A backtick is NOT a word start here, so a comment inside a backtick body is
# left alone (the renderings see it as before).
#
# A GUESS, the "grammar bet" the comment-tracking notes above declined, so its
# output is never SUBSTITUTED for a rendering: guard-outward-cli.sh renders it as
# one MORE rendering and unions it. A wrong guess can cost only that rendering:
# where `#` is not a comment (inside `${x:-a #b}`), the deleted text is still in
# every other rendering. The one false-positive shape is a quote in such a deleted
# span that bash really opened, which takes a contrived command. DENY-SHAPED
# CONSUMERS ONLY, same contract as cmd_words_vanished.
#
# HERE-DOCUMENT BODIES (rows HB, 2026-11-30): a quote in a comment BEFORE a heredoc
# and the other quote type in its body (`# "`, `cat <<X`, `it's`, `X`, then the
# gated command, or the same with `# "` on the `cat <<X` line) hid the gated line:
# the stripper deleted the comment but then read the body quote as open to the
# end. Bash ends a body at its terminator line whatever it holds and reads no `#`
# or quote in it. So an unquoted `<<` (not `<<<`, not in a comment) queues its
# delimiter (quotes and backslashes removed, `<<-` strips leading tabs), and at
# the next unquoted newline each queued body is read up to its terminator. The
# body text is KEPT as written, `#` included (bash runs a
# `bash <<X` body; dropping it hid that text, DENY on main -> ALLOW, measured on
# the first draft), and when the body left a quote open, the matching closing
# quote is inserted just before the terminator line, as _out_heredoc_close does:
# the renderings fed from this text carry quote state across lines. A `<<` inside
# `((`, `$[`, `${` or an unclosed `[` is a shift and is not queued (same rule as
# that pass). A body whose terminator line is never found is not modelled: that
# heredoc and the ones queued after it are read as plain text, as before (this
# also covers the heredoc pass output with a closing quote already inserted).
#
# Accumulates records rather than setting RS, so it runs on the BWK awk on macOS
# as well as gawk and mawk, and the output keeps the input's bytes otherwise.
cmd_strip_comments() {
  printf '%s' "$1" | awk '
    # Delimiter of the heredoc whose `<<` ends just before position p; sets DASH for `<<-`.
    function delim(p,   w, c, q) {
      DASH = 0
      if (substr(buf, p, 1) == "-") { DASH = 1; p++ }
      while (substr(buf, p, 1) == " " || substr(buf, p, 1) == "\t") p++
      w = ""; q = ""
      while (p <= n) {
        c = substr(buf, p, 1)
        if (q != "") { if (c == q) q = ""; else w = w c; p++; continue }
        if (c == SQ || c == DQ) { q = c; p++; continue }
        if (c == BS) { w = w substr(buf, p + 1, 1); p += 2; continue }
        if (index(" \t\n;&|()<>", c)) break
        w = w c; p++
      }
      return w
    }
    # 1 when the line starting at position p, or a later one, is the terminator of queued
    # heredoc h. A table lookup (LAST/LASTT, built once in END): a scan of the rest of the
    # command here, once per `<<`, took 8000 unterminated `cat <<Z` lines past the 10 s hook
    # timeout, where a timed-out hook fails open (HB security review).
    function term(h, p) {
      if (!(p in START)) return 0
      return (QD[h] ? LASTT[QW[h]] : LAST[QW[h]]) >= START[p]
    }
    BEGIN { SQ = sprintf("%c", 39); DQ = "\""; BS = "\\" }
    { buf = (NR > 1 ? buf "\n" : "") $0 }
    END {
      # body: inside heredoc qh of the nq queued. ar/sb/pb/bk: inside `((`, `$[`, `${` or an
      # unclosed `[` in the word, where `<<` is a shift and not a heredoc (as _out_heredoc_close).
      n = length(buf); out = ""; st = 0; ws = 1; nq = 0; qh = 1; body = 0; ar = 0; sb = 0; pb = 0; bk = 0
      # The lines, once: START maps a line start position to its line number; LAST and LASTT map
      # a line text (LASTT: leading tabs removed, for `<<-`) to the last line number it is on.
      m = split(buf, LN, "\n"); p = 1
      for (k = 1; k <= m; k++) {
        START[p] = k; LAST[LN[k]] = k; t = LN[k]; sub(/^\t+/, "", t); LASTT[t] = k
        p += length(LN[k]) + 1
      }
      for (i = 1; i <= n; i++) {
        # The terminator line of the body being read: close the quote the body left open (the
        # renderings fed from this text carry quote state across lines), keep the line as is.
        if (body && (i == 1 || substr(buf, i - 1, 1) == "\n")) {
          line = LN[START[i]]
          t = line; if (QD[qh]) sub(/^\t+/, "", t)
          if (t == QW[qh]) {
            if (st == 1 || st == 3) out = out SQ; else if (st == 2) out = out DQ
            st = 0; out = out line; i += length(line) - 1; ws = 0
            qh++
            if (qh > nq || !term(qh, i + 2)) { body = 0; qh = nq + 1 }
            continue
          }
        }
        c = substr(buf, i, 1)
        if (st == 0) {
          # A backslash-newline is removed before bash splits words, so it leaves the
          # word-start state as it was (`echo a \` newline `# x` is a comment).
          if (c == BS) {
            out = out c
            if (i < n) { i++; out = out substr(buf, i, 1); if (substr(buf, i, 1) != "\n") ws = 0 } else ws = 0
            continue
          }
          if (!body) {
            if (c == "#" && ws) { while (i < n && substr(buf, i + 1, 1) != "\n") i++; continue }
            if (!ar && c == "(" && substr(buf, i + 1, 1) == "(") { ar = 2; out = out "(("; i++; ws = 1; continue }
            if (ar && c == "(") ar++; else if (ar && c == ")") ar--
            if (!sb && c == "$" && substr(buf, i + 1, 1) == "[") { sb = 1; out = out "$["; i++; ws = 0; continue }
            if (sb && c == "]") sb = 0
            if (c == "$" && substr(buf, i + 1, 1) == "{") { pb++; out = out "${"; i++; ws = 0; continue }
            if (pb && c == "}") pb--
            if (c == "[") bk = 1; else if (c == "]" || index(" \t\n;&|()", c)) bk = 0
            if (!ar && !sb && !pb && !bk && c == "<" && substr(buf, i + 1, 1) == "<" && substr(buf, i + 2, 1) != "<" \
                && (i == 1 || substr(buf, i - 1, 1) != "<")) {
              w = delim(i + 2); if (w != "") { nq++; QW[nq] = w; QD[nq] = DASH }
              out = out "<<"; i++; ws = 1; continue
            }
            # The first unquoted newline after a queued `<<` starts its body. A body whose
            # terminator line is never found is not modelled: read on as plain text, as before.
            if (c == "\n" && nq >= qh) { if (term(qh, i + 1)) body = 1; else qh = nq + 1 }
          }
          if (c == "$" && i < n && substr(buf, i + 1, 1) == SQ) { out = out c SQ; i++; st = 3; ws = 0; continue }
          if (c == SQ) st = 1; else if (c == DQ) st = 2
          out = out c
          ws = (c == " " || c == "\t" || c == "\n" || c == ";" || c == "&" || c == "|" \
                || c == "(" || c == ")" || c == "<" || c == ">")
        } else if (st == 1) { out = out c; if (c == SQ) { st = 0; ws = 0 } }
        else if (st == 3) {
          out = out c
          if (c == BS && i < n) { i++; out = out substr(buf, i, 1) } else if (c == SQ) { st = 0; ws = 0 }
        } else {
          out = out c
          if (c == BS && i < n) { i++; out = out substr(buf, i, 1) } else if (c == DQ) { st = 0; ws = 0 }
        }
      }
      printf "%s", out
    }'
}

# cmd_unescape <command> → the command with each backslash that bash would REMOVE before a
# word character removed (rows BS, 2026-12-06). bash drops the backslash of `\x` for an ordinary
# character, so `\gh pr merge 1` (the alias-bypass idiom) runs gh and `g\h` and `me\rge` are the
# words `gh` and `merge`. cmd_words renders `\g` as two placeholder letters, which hid all of
# these from every check that reads it.
#
# Only a backslash before [A-Za-z0-9_./:@%+,=-] is removed. One before a space, a separator, a
# quote, `$`, a backtick or a newline stays: removing it would turn a literal character into
# syntax that bash never saw. Runs are paired the way bash pairs them: `\\` stays (a literal
# backslash), so `\\gh` stays the command `\gh`, and of `\\\gh` only the third goes.
#
# QUOTE-BLIND on purpose. Inside quotes bash keeps the backslash, so this over-removes there. A
# quoted span is one token in every rendering, so that adds no command word on its own, and a
# quoted body handed to `bash -c` is unescaped by the inner shell the same way, so reading it
# unescaped here is what the inner shell does.
#
# Takes the command as $1 (cmd_words_deep's convention); prints the result without a trailing
# newline. One awk pass, linear: each piece is printed, never appended to a growing string.
# LC_ALL=C so a byte that is not valid UTF-8 cannot stop the split.
cmd_unescape() {
  printf '%s' "$1" | LC_ALL=C awk '
    {
      if (NR > 1) printf "\n"
      n = split($0, p, "\\")
      printf "%s", p[1]
      i = 2
      while (i <= n) {
        run = 1
        while (p[i] == "" && i < n) { run++; i++ }
        if (run % 2 == 1 && substr(p[i], 1, 1) ~ /[A-Za-z0-9_.\/:@%+,=-]/) run--
        for (j = 0; j < run; j++) printf "\\"
        printf "%s", p[i]
        i++
      }
    }'
}

# cmd_norm_words <command> → the command with two word shapes rewritten to what the shell runs
# (rows EB and ZE, 2026-12-06; EB2 and ZE2 from their security review):
#   - After a word `env` (or `.../env`), every argument holding `=` is an assignment to env,
#     whatever its name: `A{,B}=1` (bash brace-expands it), `A.=1`, `A-=1`, `'A{,B}=1'`. Each
#     whose name is not [A-Za-z_][A-Za-z0-9_]* gets `XB=` in front of it, so it reads as one
#     (`XB=A.=1`). Every assignment matcher reads a name as [A-Za-z_][A-Za-z0-9_]*, so such a word
#     ended the wrapper run and hid the command after it. Options (`-i`, `-u NAME`, `-C DIR`) are
#     skipped; the first word with no `=` ends the run. PREFIXED, never replaced: plain letters
#     in front of a word cannot change the shell's quote state, while dropping the name could
#     drop a quote (the first version re-added unpaired quotes by counting, which opened a
#     quote in `"a'b"x=1` and hid every later command from merge-review-guard.sh). Any word
#     `env` starts a run, even as an argument (`echo env x.y=1`): an over-read, harmless in a
#     deny-only rendering.
#   - A word that starts with `=` before a name character (`=gh`) loses the `=`, and a zsh glob
#     qualifier right after it (`=eas(:A)`, no quote or backslash inside) goes too. zsh replaces `=gh` with gh's full path
#     (EQUALS, on by default); bash runs a command named `=gh`, which does not exist, so reading
#     it as gh over-reads under bash and never hides a command. A word starts at the start of a
#     line or after a space, one of ;&|(`!{ or a quote (so `zsh -c "=gh …"` reads as gh).
# Neither rewrite adds or removes a separator or a newline. QUOTE-BLIND, like cmd_unescape: a
# quoted span is one token in every rendering, so a rewrite inside one adds no command word. NOT
# for reading arguments: `gh pr merge =42` reads as 42 while bash passes `=42`
# (merge-review-guard.sh refuses a merge holding such a word). Takes the command as $1; prints
# the result without a trailing newline.
cmd_norm_words() {
  printf '%s' "$1" | LC_ALL=C sed -E \
    -e 's/(^|[[:space:];&|(`!{"'"'"'])=([A-Za-z0-9_.\/~][^[:space:];&|()`]*)\([^()[:space:]"'"'"'`\\]*\)/\1\2/g' \
    -e 's/(^|[[:space:];&|(`!{"'"'"'])=([A-Za-z0-9_.\/~])/\1\2/g' \
  | LC_ALL=C awk '
    {
      if (NR > 1) printf "\n"
      line = $0; out = ""; inenv = 0; skip = 0
      while (match(line, /[^ \t]+/)) {
        pre = substr(line, 1, RSTART - 1); tok = substr(line, RSTART, RLENGTH)
        line = substr(line, RSTART + RLENGTH)
        if (inenv) {
          if (skip) skip = 0
          else if (tok ~ /^-/) { if (tok ~ /^(-u|-C|--unset|--chdir)$/) skip = 1 }
          else if ((e = index(tok, "=")) > 0) {
            if (substr(tok, 1, e - 1) !~ /^[A-Za-z_][A-Za-z0-9_]*$/) tok = "XB=" tok
          } else inenv = 0
        }
        if (tok ~ /(^|[;&|(`!{\/])env$/) { inenv = 1; skip = 0 }
        out = out pre tok
      }
      printf "%s%s", out, line
    }'
}

# cmd_bare_deep <command>  → cmd_bare(command), joined by NEWLINE with
# cmd_bare(body) for every command-substitution body cmd_extract_substitutions
# finds (recursively). Same shape as cmd_words_deep immediately above, but
# built on the cmd_bare rendering instead of cmd_words — for the ONE consumer
# pair (cmd_gh_pr_write_subcommand / cmd_gh_pr_ref, below) that reads cmd_bare
# rather than cmd_words, because pr-verify.sh deliberately matches MENTIONS,
# not command-position invocations (see cmd_gh_pr_write_subcommand's own
# header) — cmd_words's argv-faithful, boundary-anchored rendering is not
# what those two callers want; cmd_bare's plain "blank the quoted spans,
# leave everything else" rendering is.
#
# WHY THIS WAS MISSING (todo P1-2026-08-17-quoted-command-substitution-inert):
# a command hidden inside a live `"$(...)"` genuinely executes regardless of
# the surrounding double quotes, but cmd_bare alone blanks the ENTIRE quoted
# span — substitution included — same as any other quoted data, so
# `echo "$(gh pr merge --admin 42)"` produced an empty SUBCOMMAND and
# pr-verify.sh exited silently, never calling `gh` at all (verified by
# construction: PATH-stubbed `gh` recorded zero invocations for that input,
# versus the unquoted control `gh pr merge --admin 42`, which correctly
# resolved and looked up PR 42). This function surfaces that hidden text the
# same way cmd_words_deep does for the anchored matchers.
#
# SAME newline-join and empty-output-invariant reasoning as cmd_words_deep —
# see its header; not restated here.
#
# WIDENING HERE IS SAFE FOR cmd_gh_pr_write_subcommand IN THE SENSE THAT IT
# NEVER GRANTS A GATE BYPASS: this is a pure BOOLEAN mention-detector feeding a
# NON-blocking verifier, and every one of its four outcomes (create/merge/
# close/edit/none) only ever triggers a redundant `gh pr view`, never skips a
# real check. CORRECTED (round-2 security-auditor, 2026-09-02, after the
# wording below went unchallenged into a second CRITICAL — the same failure
# mode that hit cmd_gh_pr_ref in round 1): "only ever ADDS a lookup" is true
# but incomplete — WHICH of the four subcommands wins the first-match still
# determines WHICH lookup pr-verify.sh performs (create → no-args, resolving
# the CURRENT branch's PR; merge/close/edit → ref-based, resolving the PASSED
# ref's PR), and those two lookups can name DIFFERENT PRs. A decoy `gh pr
# create` mention that wins ahead of a real, substitution-hidden `gh pr merge
# 42` therefore does not merely add a lookup — it silently SWAPS which PR gets
# reported as verified. This function now carries its own create-vs-rest
# co-occurrence refuse-guard for exactly that reason (see inside the
# function, below); the claim above holds ONLY because of that guard, not
# inherently from being boolean-shaped.
#
# NOT SAFE BY THE SAME REASONING for cmd_gh_pr_ref, and it must not be
# assumed to be just because it is the file's other caller (corrected,
# review round 1, 2026-09-02, after the original wording here claimed
# otherwise and that claim went unchallenged into a CRITICAL): cmd_gh_pr_ref
# returns a VALUE — a specific ref string — not a boolean, and a wider match
# can change WHICH value comes back, not merely whether a lookup happens.
# The general "more than one gh-pr-<verb> mention → could not verify" multi-
# occurrence guard (below) catches a cross-clause mispair, but does NOT catch
# a single substitution body whose OWN internal content (a nested
# substitution, an embedded quote, or an embedded backslash-escape) corrupts
# cmd_gh_pr_ref's positional token extraction into a confidently WRONG ref —
# cmd_gh_pr_ref carries its own SEPARATE, dedicated guard for exactly that
# failure class; see the comment at the top of cmd_gh_pr_ref itself for the
# three constructed-and-run mechanisms that motivated it.
#
# KNOWN NARROW RESIDUAL, pinned rather than fixed (found by construction while
# implementing this function, 2026-09-02): a BARE (unquoted, no surrounding
# quotes at all) `$(...)`/backtick substitution is visible TWICE — once in the
# outer line (cmd_bare does not blank unquoted text) and again as its own
# extracted-body line — and cmd_gh_pr_ref's occurrence guard cannot tell that
# apart from two GENUINELY different clauses. Whether this actually produces a
# double count depends on incidental spacing at the anchor: `$(gh pr merge
# 42)` (no space after the opener) resolves fine, because the outer line's
# "gh" is glued to `(`, which fails the `(^|[[:space:]])` anchor — only the
# extracted-body line matches, occurrences=1. `$( gh pr merge 42)` (one space
# after the opener) does NOT: the outer line's "gh" is now preceded by that
# space, satisfying the anchor there too, so BOTH lines match and
# occurrences=2 degrades to "could not verify" — a real usefulness
# regression for a shape that plain cmd_bare already resolved correctly
# pre-cmd_bare_deep, ground-truthed by running the pre-fix code. The QUOTED
# form (`echo "$( gh pr merge 42)"`) is NOT affected either way: the whole
# span, leading space included, is blanked in the outer line, so only the
# extracted body ever matches there — this residual is specific to a bare,
# top-level substitution, never to the live-inside-quotes case this function
# exists to fix. Safe-direction (degrades to a missed verification message,
# never a wrong one) and narrow (an unusual phrasing a human rarely types),
# so left as a documented, pinned residual rather than adding positional
# de-duplication to an already carefully-scoped scanner — see
# test-pr-verify.sh's "bare + leading-space" tests.
cmd_bare_deep() {
  printf '%s' "$1" | cmd_bare
  printf '%s' "$1" | cmd_extract_substitutions | _cmd_bare_awk 1
}

# cmd_is_gh_pr_create <command>  → exit 0 if it invokes `gh pr create` in command position.
# Reads cmd_words_deep, not plain cmd_words: this is a pure boolean DENY-shaped
# predicate (never grants anything), so also matching a verb hidden inside a
# LIVE command substitution can only add a true positive — see cmd_words_deep.
#
# CAPTURE FIRST, THEN GREP — `cmd_words_deep "$1" | grep -Eq ...` looks
# equivalent but is NOT: cmd_words_deep runs as the LEFT side of a pipe, so
# bash executes its whole body (multiple sequential printf/awk calls, unlike
# plain cmd_words's single END-block printf) in a subshell; `grep -Eq` exits
# the instant it finds a match, closing the read end, and cmd_words_deep's
# NEXT write then dies of SIGPIPE (exit 141) — which `pipefail` (every caller
# of this library sets it) turns into a NON-ZERO exit for this whole function,
# even though grep's `-q` short-circuit means it DID find the match. A real
# positive silently read as "not detected" is a fail-OPEN, exactly the
# "early-exiting reader under pipefail" class this repo has hit before (see
# docs/legacy-patterns or grep the codebase for "fails open under pipefail").
# Caught empirically: `cmd_is_git_commit '\`git commit -m x\`'` under `set -o
# pipefail` returned 141, not 0, despite grep genuinely matching line 1.
# `$(...)` command substitution waits for the whole subshell to finish before
# the pipe closes, so there is no live pipe for an early exit to break.
cmd_is_gh_pr_create() {
  local words
  words=$(cmd_words_deep "$1")
  grep -Eq "${_CMD_POS_PREFIX}gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}create${_CMD_POS_SUFFIX}" <<< "$words"
}

# cmd_is_git_commit <command>  → exit 0 if it invokes `git [-c k=v]* commit` in command position.
# Deep (see cmd_is_gh_pr_create's note): DENY-shaped, feeds commit-verify.sh only.
# Capture-first (see cmd_is_gh_pr_create's note on the pipefail/SIGPIPE hazard).
cmd_is_git_commit() {
  local words
  words=$(cmd_words_deep "$1")
  grep -Eq "${_CMD_POS_PREFIX}git${_CMD_GIT_GLOBALS}[[:space:]]+${_CMD_GIT_VERBS_COMMIT}${_CMD_POS_SUFFIX}" <<< "$words"
}

# cmd_is_git <command>  → exit 0 if it invokes `git` in command position (ANY subcommand, or
# bare git). Used by core-bare-guard.sh, which heals core.bare before ANY git op.
# Deep (see cmd_is_gh_pr_create's note): advisory-only consumer, always exits 0 itself.
# Capture-first (see cmd_is_gh_pr_create's note on the pipefail/SIGPIPE hazard).
cmd_is_git() {
  local words
  words=$(cmd_words_deep "$1")
  grep -Eq "${_CMD_POS_PREFIX}git${_CMD_POS_SUFFIX}" <<< "$words"
}

# cmd_is_git_commit_or_push <command>  → exit 0 if it invokes `git [-c k=v]* (commit|push)`
# in command position. Used by drift-detect.sh (the two HEAD-movers it warns on).
# Deep (see cmd_is_gh_pr_create's note): warn-only consumer, never denies.
# Capture-first (see cmd_is_gh_pr_create's note on the pipefail/SIGPIPE hazard).
cmd_is_git_commit_or_push() {
  local words
  words=$(cmd_words_deep "$1")
  grep -Eq "${_CMD_POS_PREFIX}git${_CMD_GIT_GLOBALS}[[:space:]]+${_CMD_GIT_VERBS_COMMIT_PUSH}${_CMD_POS_SUFFIX}" <<< "$words"
}

# cmd_is_git_head_mover <command>  → exit 0 if it invokes a HEAD-moving
# `git [-c k=v]* (commit|push|rebase|reset|pull|merge|cherry-pick)` in command position.
# Used by drift-detect-update.sh (the PostToolUse baseline writer).
# Deep (see cmd_is_gh_pr_create's note) — deliberately, even though this is this
# file's ONE consumer where over-matching is SUPPRESSIVE rather than safe (a
# spurious match here refreshes the baseline without a real HEAD move,
# narrowing the drift-detection window; see the residual note near
# _CMD_GIT_GLOBALS above). The reasoning still holds: cmd_extract_substitutions
# only surfaces content from a LIVE quote context, so any match this adds
# corresponds to a substitution that genuinely executes and genuinely moves
# HEAD — refreshing the baseline for it is correct, not spurious. A
# SINGLE-quoted or `$'...'`-quoted head-mover mention (inert, never executes)
# must NOT be matched — pinned in test-cmd-detect.sh specifically for this
# consumer, since it is the one place the distinction is load-bearing rather
# than merely safe-direction.
# Capture-first (see cmd_is_gh_pr_create's note on the pipefail/SIGPIPE hazard).
cmd_is_git_head_mover() {
  local words
  words=$(cmd_words_deep "$1")
  grep -Eq "${_CMD_POS_PREFIX}git${_CMD_GIT_GLOBALS}[[:space:]]+${_CMD_GIT_VERBS_HEAD_MOVER}${_CMD_POS_SUFFIX}" <<< "$words"
}

# Print the verb of the first positional `git [globals] <work-discarding verb>` invocation;
# rc 1 and no output when there is none. The verb is read from the END of the matched span,
# so a value that merely CONTAINS a verb (`git -C /tmp/checkout-x status`) is not reported.
# A value that IS a bare verb (`git -C checkout status`) is — harmlessly: one extra snapshot.
cmd_git_work_discarder_verb() {
  local words span
  words=$(cmd_words_deep "$1")
  span=$(grep -oE "${_CMD_POS_PREFIX}git${_CMD_GIT_GLOBALS}[[:space:]]+${_CMD_GIT_VERBS_WORK_DISCARDER}${_CMD_POS_SUFFIX}" <<< "$words" | head -1)
  [ -n "$span" ] || return 1
  span=$(printf '%s' "$span" | sed -E 's/[^A-Za-z]+$//')
  printf '%s\n' "${span##*[[:space:]]}"
}

# cmd_git_repo_dir <command> <verb-ere>  → echo WHICH REPOSITORY the matching git
# invocations act on, so a consumer that reads repo state does not read the wrong repo:
#
#   `.`   (exit 0) — they act on the hook's own cwd; behave exactly as before.
#   <abs> (exit 0) — EVERY one of them is redirected there by `-C <absolute path>`.
#   (exit 1, no output) — a repo redirect is present but unresolvable at the command-string
#                         layer. The caller MUST SKIP its check. Falling back to cwd here
#                         would evaluate a repository the command never touches.
#
# WHY THIS EXISTS. Widening _CMD_GIT_GLOBALS made `git -C /elsewhere commit` visible to the
# predicates above for the first time. On its own that is a REGRESSION, not a fix: every
# consumer of those predicates then reads HEAD, the upstream, or the staged set from its own
# cwd — so a correct command in another repo is judged against this one. The parse and the
# repo resolution are one change or neither.
#
# THE VERB SET IS A PARAMETER, AND MUST MATCH THE CALLER'S PREDICATE. Pass a wider set and
# an unrelated invocation votes on the answer: for `git -C /wt commit && git status`, a
# verb set that accepted `status` would find an unredirected git and return `.`, sending a
# commit-shaped DENY gate to inspect a repo where nothing is committed — a false DENY that
# does not exist today. Use the _CMD_GIT_VERBS_* constant the predicate itself uses.
#
# THE `.`-ON-ANY-UNREDIRECTED-INVOCATION RULE IS WHAT PRESERVES TODAY'S DENIES. In
# `git -C /wt commit && git commit` the second invocation really does commit in cwd, and
# today's gate denies on it. Resolving the command to `/wt` would turn that into an ALLOW —
# a deny→allow transition in a data-loss gate, which is the exact regression class that
# consumed two review rounds of the redirect fix below. One unredirected invocation of a
# verb we care about therefore settles the answer as cwd, immediately.
#
# Segments are split with `tr` rather than a quote-aware scanner because cmd_words has
# ALREADY neutralised quoting: a separator inside a quoted span became the placeholder, so
# every `;`/`&`/`|`/backtick still standing is a real control operator.
#
# ONLY those four, and the omissions are load-bearing. `(`, `)`, `{`, `}` were in this set in
# the first version and it was a CRITICAL: they are not operators, they are ordinary content
# inside an unquoted global's value. `git -c core.hooksPath=$(pwd)/hooks commit -m x` is ONE
# real commit — an argv shim confirms `[-c][core.hooksPath=/…/hooks][commit][-m][x]` — but the
# split severed `git` from its verb, no segment matched, and every consumer skipped: 144
# base-DENY -> new-ALLOW rows over a 6400-input corpus, in the detached-HEAD data-loss gate,
# plus 216/9600 in check 2 (security review, 2026-09-01). This file had already litigated the
# same class once, when adding `{`/`}` to the extractor's terminator class truncated a real
# ref name and was rejected. Nothing is lost by dropping them: `_CMD_POS_PREFIX`'s opener
# class already contains `(`, `{` and backtick, so `( git commit )` and `{ git commit; }` are
# still found without a split. `!` is likewise NOT split on — an opener, not a separator.
#
# RESOLUTION IS DELIBERATELY NARROW — everything it cannot prove falls to exit 1, which is
# today's behaviour (blind), never a new judgement. Unresolvable: a relative `-C` (it
# resolves against the SHELL's cwd, which a `cd` earlier in the same command can have moved
# away from the hook's); an unexpanded `$VAR` (the common `git -C "$WORKTREE"` spelling —
# genuinely unknowable here); the glued `-C/path` form (real git rejects it, exit 129);
# `--git-dir`/`--work-tree`/`GIT_DIR=`/`GIT_WORK_TREE=` (git resolves the git-dir and the
# work-tree INDEPENDENTLY — see git-safety.sh's git_c_target — so one path is not an
# answer); and two invocations naming DIFFERENT directories. Two naming the SAME directory
# resolve fine. Existence is NOT checked here: the function stays pure and string-only, and
# every caller already gates on `git -C "$REPO" rev-parse`, which subsumes it.
#
# NO NECESSARY-SUBSTRING FAST PATH, deliberately. ~8 ms, and only on a command that already
# matched a git-verb predicate — i.e. a real commit/push/checkout, not every Bash call. The
# obvious optimisation, globbing raw "$1" for `-C` and returning `.` on a miss, is unsound
# for the reason every hook in this directory carries a two-stage filter: `git -"C" /tmp
# commit` holds no literal `-C` until cmd_words deletes the quotes. If this ever does need a
# fast path, it needs the stripped second stage too.
cmd_git_repo_dir() {
  local seg span targets="" unresolved=0 saw=0 ntok nval vals uniq

  while IFS= read -r seg; do
    span=$(printf '%s' "$seg" \
      | grep -oE "${_CMD_POS_PREFIX}git${_CMD_GIT_GLOBALS}[[:space:]]+$2${_CMD_POS_SUFFIX}" \
      | head -1) || true
    [ -n "$span" ] || continue
    saw=1

    # No GLOBAL-form redirect ⇒ this invocation is judged against cwd, and that settles the
    # whole command (see the rule above). An ENV-form redirect alone lands here deliberately:
    # the old gate judged those against cwd, and keeping that is what stops this from
    # becoming a deny->allow. See the two-class note on _CMD_GIT_REDIRECTS_REPO.
    printf '%s' "$span" | grep -qE "$_CMD_GIT_REDIRECTS_REPO" || { printf '.\n'; return 0; }

    # A GLOBAL redirect AND an env one together: git resolves the git-dir and the work-tree
    # independently, so neither path is the answer on its own. Unresolvable — and safely so,
    # since a global redirect means the old predicate did not match this command at all.
    if printf '%s' "$span" | grep -qE "$_CMD_GIT_REDIRECT_ENV"; then unresolved=1; continue; fi

    # Every redirecting token must be a clean separate-arg `-C <value>`, or we cannot say
    # where this invocation points. Counting both sides is what rejects the glued and
    # --git-dir forms without enumerating them a second time.
    ntok=$(printf '%s' "$span" | grep -oE "$_CMD_GIT_REDIRECTS_REPO" | grep -c . || true)
    vals=$(printf '%s' "$span" | grep -oE '(^|[[:space:]])-C[[:space:]]+[^[:space:]]+' \
           | sed -E 's/.*-C[[:space:]]+//' || true)
    nval=$(printf '%s' "$vals" | grep -c . || true)
    if [ "$ntok" != "$nval" ]; then unresolved=1; continue; fi
    targets="${targets}${vals}
"
  done <<EOF
$(printf '%s' "$1" | cmd_words | tr ';&|`' '\n\n\n\n')
EOF

  # The predicate matched but this segment scan found no invocation — the two disagree, so we
  # do not know which repo. `git -C /tmp/`pwd` commit` is the shape: the predicate's `-C`
  # value class tolerates the backtick, the split above treats it as the command-position
  # boundary it is. SKIP, do not guess cwd. Answering `.` here was the first version and it
  # is a false-DENY generator — a command that commits somewhere else would be judged against
  # this repo's HEAD.
  #
  # Skipping here CAN lose a deny the old predicate had, but only a SPURIOUS one. The old `-c`
  # value class is `[^[:space:]]+`, which swallows an unquoted separator, so main reads
  # `git -c foo=a;b commit` as a commit. Bash does not — it runs `git -c foo=a`, then a
  # command named `b` — so nothing commits and that deny was never real. A REAL invocation
  # always survives into some segment: `git -c foo=a;git commit` resolves to `.` and keeps
  # its deny. Both are pinned, because only the PAIR discriminates the two readings.
  #
  # This sentence has been wrong twice and both times in the confident direction, so it is
  # worth saying what makes the current version safe rather than plausible: the split is now
  # over unconditional control operators ONLY. When `(`/`)`/`{`/`}` were in that set, a
  # `-c` value containing `$(...)` — a single real invocation — was severed here and the deny
  # was genuinely lost, 144 times over a 6400-input corpus.
  [ "$saw" = 1 ] || return 1
  [ "$unresolved" = 0 ] || return 1

  uniq=$(printf '%s' "$targets" | grep -v '^[[:space:]]*$' | sort -u || true)
  [ "$(printf '%s' "$uniq" | grep -c . || true)" = 1 ] || return 1
  case "$uniq" in
    /*) ;;                  # a relative -C resolves against the shell's cwd, not the hook's
    *) return 1 ;;
  esac
  case "$uniq" in
    *'$'* | *'`'*) return 1 ;;   # an unexpanded substitution is unknowable here
  esac
  printf '%s\n' "$uniq"
}

# cmd_git_branch_create_segment <command>  → echoes the "checkout ..."/"switch ..." argument
# segment (that subcommand through the next control-operator boundary) that carries a real
# create flag, tolerating (a) an attached value (`-bfoo`, no space — genuinely common, not
# exotic) and (b) other flags appearing before it (`-q -b foo`, `--track -c foo`). If the
# command contains MORE THAN ONE checkout/switch invocation, returns the FIRST one that
# actually carries a create flag — not simply the first occurring segment: `git checkout main
# && git checkout -b foo` must resolve to the SECOND segment (a regression found by a second
# review pass, 2026-08-28, in this function's first version, which `head -1`'d the first
# occurrence unconditionally and so missed a real create hiding behind an earlier unrelated
# checkout — exactly the 2026-08-28 incident's own shape). Echoes nothing and returns 1 if no
# segment carries a create flag. Deliberate scope gaps, both documented rather than silently
# incomplete:
#   - plain `git branch <name>` (create-without-switching) is NOT matched — rarer, and
#     ambiguous to distinguish from `-d`/`-D`/`-m`/`-a`/`--list` without a fuller parse.
#   - a BUNDLED short flag where the create letter isn't the bundle's own leading character
#     (`-qb foo`, meaning `-q -b foo` bundled) is NOT matched — the attached-value case above
#     only covers `-b<name>` where `-b` itself leads the token.
# Shared by cmd_is_git_branch_create (below) AND branch-preflight.sh's own start-point
# extraction — ONE definition of "which segment is the real create" for both, since the
# original bug this fixes was exactly two call sites silently disagreeing about that.
# The terminator class `[^;&|)`]` does NOT simply mirror `_CMD_POS_SUFFIX`'s closer set —
# the two classes answer different questions and must be derived independently. Found by
# two /code-review passes, 2026-08-28:
#   (1) `_CMD_POS_SUFFIX` closes a span immediately after a FIXED verb token (`git commit`,
#       `checkout`/`switch` itself) — a backtick belongs there because an unquoted backtick
#       is ALWAYS command-substitution syntax in real bash, never literal payload, so when
#       stage 1 (cmd_is_git_branch_create, which anchors on _CMD_POS_SUFFIX) widened to
#       treat a bare backtick as a boundary, this stage-2 extraction's own terminator had to
#       gain backtick too, or a backtick-wrapped `` `git checkout -b foo` `` would leak the
#       trailing text AFTER the closing backtick into the extracted segment as if it were
#       part of the invocation — manufacturing a spurious start-point token.
#   (2) This terminator instead closes a MULTI-TOKEN ARGUMENT span (the branch/ref name and
#       everything after the create flag) — a real, unquoted git ref name CAN legitimately
#       contain `{`/`}` (`git check-ref-format --branch 'foo{bar}'` exits 0, and bash passes
#       an unquoted `foo{bar}` through to argv literally with no comma/range to expand), so
#       adding `{`/`}` here — done in a first attempt at fix (1), reasoning "stay in sync
#       with _CMD_POS_SUFFIX" — silently TRUNCATED a real explicit start-point
#       (`git checkout -b feature/six{seven} origin/main` lost `origin/main` entirely),
#       flipping branch-preflight.sh's HAS_START_POINT 1→0 and spuriously re-running the
#       stale-upstream check on a command that correctly named one. `{`/`}` must NOT be in
#       this class; only backtick, which can never be real unquoted ref-name content.
# REDIRECTS AND COMMENTS (fixed 2026-09-01, previously the "KNOWN PRE-EXISTING GAP" here).
# An ordinary `git checkout -b foo 2>/dev/null` used to leak the redirection into the
# segment, manufacturing a spurious start-point token and flipping branch-preflight.sh's
# HAS_START_POINT 0→1 — which SKIPS the stale-upstream check on a command that never named
# a start point. Same for `>log.txt` and for a trailing ` # comment`.
#
# These are NOT fixed by widening the terminator character class, and the reason is the
# lesson in (2) above restated for three more characters. `git check-ref-format --branch`
# accepts ALL of `foo#bar`, `foo<bar`, `foo>bar`, so none of them can be excluded on the
# grounds of being illegal in a ref name. What actually separates them is what BASH does
# with them unquoted, which is not the same answer for all three (all verified by running
# them, not by reading):
#   * `<` / `>` — ALWAYS redirection, never literal argv content. `printf x foo>bar`
#     creates a FILE named `bar`; the text never reaches argv. So, like backtick, they can
#     never be real unquoted ref-name content and are always a boundary.
#   * `#` — a comment ONLY at the start of a word. Mid-word it is ordinary literal text:
#     `echo issue#42` prints `issue#42`, and `issue#42` is a legal branch name. Putting a
#     bare `#` in the terminator class would truncate it — exactly the `{`/`}` regression
#     in (2). It is a boundary only when preceded by whitespace or start-of-string.
#   * the fd-prefix DIGITS (`2` in `2>`) cannot be stripped positionally either: a
#     pure-digit trailing token is a REAL start point (`git checkout -b foo 1234567` names
#     an abbreviated SHA). The digits are only an fd when ATTACHED to the redirect operator.
#
# So instead of widening the class, both forms are neutralised before extraction.
# `(^|[[:space:]])` on both is what keeps `issue#42` and `release/2.0` intact.
#
# A REDIRECT IS DELETED, NOT TURNED INTO A TERMINATOR — this distinction is load-bearing
# and the first version of this fix got it wrong. Bash permits a redirection ANYWHERE in a
# simple command, including BETWEEN the subcommand and the create flag
# (`git checkout 2>/dev/null -b foo` really does create a branch — verified with
# `printf '[%s]' checkout 2>/dev/null -b foo` → `[checkout][-b][foo]`). Rewriting it to `;`
# ended the segment BEFORE `-b`, so the extractor found no create flag, returned 1, and
# `cmd_is_git_branch_create` reported "not a create" for a real one — a deny→allow
# regression in the very gate this fix hardens (security review, 2026-09-01). Injecting a
# terminator at a computed offset IS a positional widening of the terminator class, and it
# inherits every hazard the class-widening lesson above describes. Deleting the operator,
# its fd digits and its target word instead leaves the surrounding command intact.
# THE TARGET-WORD CLASS MUST BE THE EXTRACTOR`S TERMINATOR CLASS UNION WHITESPACE. The first
# deleting version wrote the target word as `[^[:space:]]*`, excluding only whitespace — so it
# also ate `;`, `&`, `|`, `)` and backtick, the very characters the `grep -oE` below uses as
# its segment boundary. When a redirect ended a clause with NO space before the separator, the
# separator was deleted and two clauses FUSED into one segment; the `case` then dispatched on
# the merged segment`s first word and never looked for the second verb:
#     git checkout main 2>/dev/null;git switch -c foo
#       -> checkout main  switch -c foo      (one segment, greps for -[bB], finds none)
#       -> NOT a create, though it really creates a branch.
# 240 deny→allow transitions over a 2189-input combinatorial corpus (security review,
# 2026-09-01); the 240 is 10 matched redirect forms × 4 unspaced separators × 6
# verb-mismatched pairs —
# an order of magnitude worse than the regression it was repairing.
# NOTE the direction of the coupling here, because it is the OPPOSITE of the lesson above:
# `_CMD_POS_SUFFIX` and this extractor`s terminator must be derived INDEPENDENTLY, but this
# deletion`s stop-set and that same terminator class are coupled BY CONSTRUCTION — the
# deletion must never consume a character the extractor needs to see. That terminator class
# has already changed twice (backtick added 2026-08-28; `{`/`}` tried and rejected), so a
# reader who over-applies the independence lesson here will desync them and revive the merge.
# `[&|]?` rather than `&?` so the noclobber `>|` form is consumed as one unit too.
#
# TWO EXPRESSIONS, NOT ONE, AND THE SPLIT IS THE WHOLE POINT (review round 4, 2026-09-01 —
# a CRITICAL). Round 3 matched the `&>`/`&>>` family by widening the operator to
# `([0-9]*|&)`, but left it sharing the digit form's `(^|[[:space:]])` boundary. Real bash
# needs no such boundary: it always splits at `<`/`>`, so a redirect GLUED to the preceding
# word is an ordinary invocation. `git checkout main&>/dev/null -b foo` really creates the
# branch (run, not reasoned: the branch exists afterwards), yet the glued `&` survived the
# deletion, and `&` is in the `grep -oE` terminator class below — so the segment was
# TRUNCATED before the create flag and the command reported not-a-create, skipping the very
# stale-base check this todo exists to protect. `>&` and `>|` glued fail identically; only
# the reviewer's `&>` case had been noticed.
#   * expression 1 — the fd-DIGIT form, which KEEPS the boundary, because bash only reads
#     digits as an fd at a word start: `main2>` is the word `main2` plus `>`, verified by
#     running `git checkout main2>/dev/null -b sp` (it creates `sp` off `main2`). Stripping
#     the digit positionally would rename the ref.
#   * expression 2 — everything else, boundary-FREE, because an unquoted `<`/`>` can never
#     be argv content wherever it appears.
# The target class is `+`, not `*` — the change deferred from the branch that split this sed,
# because only now is it observable. A redirect's target is MANDATORY in bash; modelling it as
# optional lets the pattern match a bare `> ` and hand the FOLLOWING word back to be read as
# the command. Once `_CMD_POS_PREFIX` absorbs a redirect (below), `true && > git commit` —
# which creates a FILE named `git` and then runs `commit`, verified with an argv shim — was
# read as a real `git commit`: a false DENY in branch-preflight and, worse, a baseline STAMP
# in drift-detect-update, which absorbs a genuine external drift (security review, 2026-09-01).
# `_CMD_REDIR` carries the same `+` and the same reasoning; the two are a literal copy of one
# another, so any edit to one must be made to both.
#
# THE THREE ANCHOR RESIDUALS THIS BLOCK USED TO LIST ARE NOW CLOSED, all in the anchor where
# they belonged: a redirect BEFORE the subcommand and one glued to the SUBCOMMAND
# (`_CMD_REDIR` in `_CMD_POS_PREFIX`, plus `<`/`>` in `_CMD_POS_SUFFIX`), and the
# `git -C <path>` blindness (`_CMD_GIT_GLOBALS`, with cmd_git_repo_dir for the repo half).
# Still read the list as "what we knew about", never as "everything else is covered": a
# previous version of this note claimed the fix covered every position "from the SUBCOMMAND
# rightward", and the very next review round found a defect living inside the region that
# sentence called covered. The corpus that cleared round 3 reported 190 residual
# missed-creates out of 3811 and they are not all accounted for here.
#
# A COMMENT is still a terminator, because an unquoted `#` genuinely does end the line in
# bash — `git commit -m x # c && git checkout -b foo` never runs the create.
#
# Both rewrites rely on quoted occurrences never reaching them: that is `neutral()`'s job
# (see cmd_words), which is why `<`, `>` and `#` were added to it in the same change. Quote
# state is already gone by the time these run, so it cannot be recovered here.
#
# THE EXTRACTION MUST REQUIRE A REAL WORD BOUNDARY BEFORE `checkout`/`switch`, not just the
# literal text (fixed 2026-09-02,
# todos/P3-2026-08-28-branch-create-segment-decoy-substring-false-negative.md).
# Before this fix `grep -oE '(checkout|switch)[[:space:]]+…'` matched the
# literal substring ANYWHERE it occurred, including glued to a preceding word: `gcheckout -b
# decoy origin/main` contains `checkout` starting one byte after the `g`, immediately followed
# by whitespace, so it satisfied the pattern exactly like a real `git checkout` would. In a
# compound command carrying BOTH a decoy word shaped like this AND a real, later create with no
# start-point (`gcheckout -b decoy origin/main && git checkout -b real`), the `while` loop below
# hit the decoy segment FIRST, found its `-b` flag, and returned early — never reaching the real
# create at all. Confirmed by running the unfixed function directly (not by reasoning about the
# regex): `cmd_git_branch_create_segment` returned `checkout -b decoy origin/main` for that
# input, discarding the real segment entirely.
#
# The strict stage-1 check (`cmd_is_git_branch_create`'s own `grep`, anchored via
# `_CMD_POS_PREFIX`/`_CMD_POS_SUFFIX`) already rejects a bare decoy as the sole basis for
# detection, because it requires the LITERAL word `git` in command position first. This gap was
# specific to this LOOSE stage-2 extraction, which has no equivalent anchor of its own — it
# searches for `checkout`/`switch` directly, not `git checkout`/`git switch`, precisely so it
# still finds the segment when options sit between `git` and the subcommand (`git -C /tmp
# checkout -b foo`). That is also why this can't reuse `_CMD_POS_PREFIX` verbatim: that anchor's
# openers answer "is `git` in command position", a different question from "is `checkout` a
# standalone word", and the Scope Contract for this fix is this function only.
#
# The boundary added is a WHITELIST of characters that can genuinely precede a standalone bash
# word, GLUED (no space) or not — start-of-string, whitespace, or one of the operators that
# ALWAYS end the PREVIOUS token with no separator required: `;`, `&`, `|`, `(`, `)`, and backtick
# (a command substitution boundary) — not a blacklist of "non-alphanumeric". A blacklist would
# wrongly treat `-`, `/`, `.` and similar identifier-continuing punctuation as valid boundaries
# too, which would still admit a decoy like `x-checkout -b decoy` (one bash word, `x-checkout`,
# with no real separator inside it). The grep's boundary alternative is captured as part of the
# match (POSIX ERE has no lookbehind), so a trailing `sed` strips exactly one leading non-letter
# byte before the `case` dispatch below sees it — `checkout`/`switch` always start with a letter,
# so the start-of-string alternative (which leaves nothing to strip) is untouched by the same sed.
#
# `!`, `{`, `}`, `<`, `>` are DELIBERATELY EXCLUDED from the boundary WHITELIST itself, even
# though the first version of this fix included them (copied from `_CMD_POS_PREFIX`/
# `_CMD_POS_SUFFIX` above, which use a wider class for a different, whitespace-gated purpose).
# `!` and bare `{`/`}` are RESERVED-WORD boundaries, not metacharacters: `! command` and
# `{ command; }` require a SPACE after the opener to be recognized as the negation/brace-group
# reserved word. GLUED with no space, they do not separate anything — `x!checkout`, `x{checkout`,
# `x}checkout` each tokenize as ONE literal command word and never invoke `checkout`/`switch` at
# all (confirmed by running each: `bash -c 'checkout(){ :; }; x!checkout -b x'` -> `bash:
# x!checkout: command not found`; identical for `x{checkout`/`x}checkout`). `_CMD_POS_PREFIX`'s
# own `[[:space:]]*` (zero-or-more) after these openers is a KNOWN, ACCEPTED over-inclusion there
# (see the KNOWN RESIDUAL note above it) -- safe ONLY because that anchor feeds a boolean,
# DENY-shaped check where over-triggering is the safe direction. Copying that same tolerance into
# THIS extraction reopened the exact decoy-shadows-a-later-real-create bug this fix exists to
# close, just via `x!checkout`/`x{checkout`/`x}checkout` instead of `gcheckout` -- found and
# reproduced live by `security-auditor` review, 2026-09-02, on the first version of this fix.
# `<`/`>` are excluded for an unrelated reason: the redirect-stripping `sed` passes above ALWAYS
# delete them together with their whole target -- including `checkout` itself when glued
# (`x>checkout` matches the target-word class `[^[:space:];&|)`]+` whole) -- before this `grep`
# ever runs, so they can never reach it as live boundary text; including them would be inert, not
# wrong, but naming only what this stage can actually observe keeps the class honest.
#
# EXCLUDING BARE `}` HAS A KNOWN, DELIBERATELY ACCEPTED COST: `}` also closes a `${...}`
# PARAMETER EXPANSION, and `${x}checkout` (with `x` unset or empty) really runs `checkout` --
# confirmed (`bash -c 'checkout(){ echo REAL "$@"; }; x=; ${x}checkout -b real'` -> `REAL -b
# real`). Excluding bare `}` from the whitelist means this extraction MISSES that real,
# start-point-less create -- found by `code-reviewer`, 2026-09-02 round 2. A follow-up attempt to
# recover it by NEUTRALIZING (deleting) `${...}` spans in their own `sed` pass before the boundary
# check -- mirroring how a redirect is deleted -- was tried and REVERTED the same day: a single
# non-recursive ERE substitution cannot balance nested braces, so `${a:-${b}}checkout` (confirmed
# LIVE: `bash -c 'checkout(){ :; }; a=; b=; ${a:-${b}}checkout -b real'` really invokes it) left a
# dangling `}` the pass never reached, an undetected miss at BOTH stages of this file, not just
# this function. Worse, the pass could not distinguish an expansion that CAN be empty from one
# that NEVER can: `${#x}` (length) always yields a non-empty digit string, so `${#x}checkout`
# NEVER runs `checkout` in real bash (confirmed: `bash: 0checkout: command not found`), yet the
# pass deleted it unconditionally, MANUFACTURING a clean, falsely-boundary-anchored fake
# `checkout` segment that shadowed a REAL later create end-to-end through `branch-preflight.sh`'s
# own `HAS_START_POINT` computation -- found by `security-auditor`, 2026-09-02 round 3, and
# reproducing the EXACT class of bug this whole todo exists to close, via the very mechanism meant
# to close a different instance of it. Given the choice between (a) MISSING a real create that
# uses an exotic, unlikely-by-accident glue mechanism -- the safe-fail direction this check's own
# severity note already accepts elsewhere ("fails open by design... only ever prevents redundant
# work, never data loss") -- and (b) a neutralization pass sophisticated enough to be provably
# correct (balanced-brace matching, an allow-list of which expansion forms can truly be empty),
# which is a materially larger change than this todo's character-class scope, (a) was kept and
# (b) was abandoned rather than iterated a fourth time. `${...}`/nested-`${...}`/`${#...}`-glued
# creates are a KNOWN RESIDUAL (see below), not silently unhandled.
#
# `$(...)` command substitution needs no such pass and carries none of this risk: unlike `}`, a
# bare `)` is never a live glued boundary on its own (`(true)checkout` is always a syntax error,
# confirmed with `bash -n`), so `)` in the whitelist is unconditionally safe -- correct for
# `$(true)checkout` (confirmed live) and inert for the bare-subshell form at the same time, with
# no ambiguity for a plain character check to resolve, and no balanced-parsing problem the way
# `${...}` has one (a stray, unbalanced `)` from a malformed `$(...)` is exactly as safe as a
# balanced one, since either way it is never itself live glued text). `{` (the OPENER) has no
# analogous live-glued form either -- a brace GROUP `{ ...; }` requires a space after `{` to be
# recognized at all, so a glued `{word` is always just one literal token, never a real command
# position.
#
# THE BOUNDARY WHITESPACE MUST BE `[[:blank:]]` (space + tab), NOT `[[:space:]]` (which POSIX also
# defines to include vertical tab 0x0B, form feed 0x0C, and carriage return 0x0D). Bash's
# tokenizer does not treat those three bytes as word-separating at all -- glued between an
# arbitrary prefix and `checkout`/`switch` they fuse into ONE non-existent command word, the same
# shape as `gcheckout` -- confirmed by running each (`bash: xcheckout: command not found` for a
# literal VT byte between `x` and `checkout`, the VT itself invisible in the error text but the
# fused word is not). Found by `security-auditor`, 2026-09-02 round 2, and confirmed by mutation
# (reverting this one occurrence to `[[:space:]]` reproduces the decoy-wins bug for all three
# bytes). The three OTHER `[[:space:]]` occurrences in this function -- the post-verb separator,
# and the two flag-presence greps (`'(^|[[:space:]])-[bB]'`/`-[cC]'`) -- were left unchanged.
# CORRECTION (round 3, 2026-09-02): an earlier version of this note claimed this was because a
# stray VT/FF/CR there "can only fuse checkout with what follows into a token real git would
# reject, which is fail-safe" -- `security-auditor` confirmed the CONCLUSION (no live decoy-wins
# bypass found through those three occurrences, by construction) but showed the STATED REASON
# does not establish it: a VT-glued flag (`checkout<VT>-b fake`) DOES make this function return
# the wrong (fake) segment, `rc=0 seg=[checkout<VT>-b fake ...]` -- it is safe ONLY because
# `branch-preflight.sh`'s OWN consumer code (`set -- $SEGMENT`, unquoted) is independently
# VT-blind in the same direction, so the corrupted flag token never matches `-b`/`-B`/`-c`/`-C`
# downstream either. That is a property of the CALLER, not of this function, and is not something
# a future edit to either side is obligated to preserve -- flagged here so a change to
# `branch-preflight.sh`'s own token-walk (e.g. quoting `"$SEGMENT"`) does not silently reopen it.
#
# This narrows what the extraction accepts, which is the opposite direction from most of this function's
# other fixes (deliberately, per the note above: this stage feeds `branch-preflight.sh`'s
# START-POINT extraction, so picking the WRONG segment produces wrong DATA, not just an
# over-triggered boolean -- unlike the boolean-only stage-1 anchor, over-inclusion here is not the
# safe side). It cannot narrow away a real create the suite already covers: every existing test
# for this function precedes `checkout`/`switch` with plain whitespace (after `git`, after a
# global, after a separator), which is in the whitelist; verified by re-running the full existing
# corpus after this change (see test-cmd-detect.sh) with zero regressions.
#
# THE BOUNDARY WHITELIST IS COUPLED TO THE ARGUMENT TERMINATOR CLASS UNION WHITESPACE, BY
# CONSTRUCTION -- this is the OPPOSITE direction from the independence coupling documented ~10
# lines up (`_CMD_POS_SUFFIX` vs. this extractor's own terminator: those must be derived
# independently, not mirrored). Here the two ARE required to agree: the grep match CONSUMES its
# boundary byte (there is no lookbehind to leave it unconsumed), so whatever character ends one
# segment's argument span is exactly the character the NEXT segment's boundary alternative must
# be able to match as an opener -- `;`, `&`, `|`, `)`, and backtick all appear on both sides for
# this reason, and MUST stay in this whitelist even though `)` does not appear in
# `_CMD_POS_PREFIX`'s own opener-only class (`[;&|(`{!]`). The two classes actually SHARE five
# characters (`;`, `&`, `|`, `(`, backtick) -- `)` is the only one unique to THIS whitelist, and
# `{`/`!` are the only ones unique to `_CMD_POS_PREFIX`'s. `)`'s justification differs from the
# other four: it is not merely inert-but-present for symmetry, it is load-bearing for the
# `$(...)checkout` case documented above, the same way `(` is load-bearing for `(checkout -b x)`
# (confirmed live). A maintainer narrowing this whitelist to mirror `_CMD_POS_PREFIX`'s
# opener-only class would silently drop `)` and backtick and desync it from the terminator class
# it must consume after, reintroducing a "next segment invisible" gap for whichever closer got
# dropped, AND independently break the `$(...)` case above -- ten lines from where the OPPOSITE
# lesson (derive independently, don't mirror) is stated correctly for `_CMD_POS_SUFFIX` vs. this
# same terminator.
#
# KNOWN RESIDUALS, pre-existing and NOT closed by this fix:
#   1. (found by `code-reviewer`, 2026-09-02) This whitelist only rules out a decoy word GLUED to
#      `checkout`/`switch` -- it does not require the matched word to be a `git` subcommand at
#      all, by design (see the note above on why this can't reuse `_CMD_POS_PREFIX` verbatim). A
#      properly word-BOUNDED but non-`git` "checkout"/"switch" -- e.g. an argument to an unrelated
#      command -- can still be picked ahead of a later real create: `echo checkout -b decoy
#      origin/main && git checkout -b real` resolves to the `echo` argument's segment, confirmed
#      by running it. Stage 1 (`cmd_is_git_branch_create`'s own anchor) does not save this,
#      because it only proves SOME real `git <branch-verb>` invocation exists somewhere in the
#      command, not that it is the segment stage 2 picked. Closing this needs Implementation
#      Notes option (b) -- re-validate each candidate segment against the strict command-position
#      pattern before accepting it, which this todo's own Scope Contract permits (it stays inside
#      this one function, reusing the existing `_CMD_POS_PREFIX`/`_CMD_POS_SUFFIX` anchor rather
#      than adding a new mechanism) -- deferred here only because it is a materially larger change
#      than a character-class fix, not because the contract forbids it.
#   2. (found by `security-auditor`, 2026-09-02 round 2) This extraction has no concept of
#      control-flow reachability: it returns the first segment carrying a create flag regardless
#      of whether that segment can ever actually execute. `true || git checkout -b decoy
#      origin/main; git checkout -b real` -- the decoy sits on the unreached side of a `||`
#      (`true` already succeeded) yet its segment is still returned ahead of the real,
#      start-point-less create that follows, confirmed by running both sides with side-channel
#      markers. Also a materially larger change (would need to track `&&`/`||`/`;` semantics, not
#      just split on them), also left as a residual rather than folded into this fix.
#   3. (found by `security-auditor`, 2026-09-02 round 3) A real create GLUED via `${...}`
#      parameter expansion -- bare (`${x}checkout`), nested (`${a:-${b}}checkout`), or any other
#      form closing on `}` -- is MISSED by this extraction, a deliberate trade-off explained in
#      full at the boundary-whitelist paragraph above (a neutralization attempt was tried,
#      reverted the same day for creating a WORSE bug: see item 4 below).
#   4. (found by `security-auditor`, 2026-09-02 round 3, closed the same day) The reverted
#      neutralization pass for item 3 deleted `${...}` unconditionally, so `${#x}checkout` --
#      which can NEVER be a live invocation, since `${#x}` always yields a non-empty digit string
#      -- was wrongly treated as a clean boundary and could shadow a real later create. Recorded
#      here as a worked example of the failure mode any future attempt at item 3 must avoid: an
#      expansion form must be proven capable of evaluating to EMPTY before it may be neutralized,
#      not merely opened with `${`.
#   5. (found by `security-auditor`, 2026-09-02 round 3) Bare brace EXPANSION (no `$`, requiring
#      >=2 comma-separated alternatives -- `{,}checkout`) glues a live word onto `checkout` the
#      same way `${x}checkout` does and is equally missed. Unlike items 3-4, no successful
#      exploitation was found: brace expansion's >=2-alternative grammar always leaves a second,
#      non-empty word glued into argv where git's own checkout/switch parser reads a ref, and
#      every attempt tried collided there (`git checkout checkout -b probe` -> `fatal: 'checkout'
#      is not a commit...`, no branch created) -- noted as a detection gap, not a confirmed bypass.
# All five are read as "what we knew about", never as "everything else is covered" -- the same
# convention this file uses elsewhere (~20 lines up, and at the top-level `_CMD_POS_PREFIX` note).
cmd_git_branch_create_segment() {
  local segment
  while IFS= read -r segment; do
    case "$segment" in
      checkout*) printf '%s' "$segment" | grep -Eq '(^|[[:space:]])-[bB]' \
                   && { printf '%s\n' "$segment"; return 0; } ;;
      switch*)   printf '%s' "$segment" | grep -Eq '(^|[[:space:]])-[cC]' \
                   && { printf '%s\n' "$segment"; return 0; } ;;
    esac
  done <<EOF
$(printf '%s' "$1" | cmd_words \
  | sed -E -e 's/(^|[[:space:]])[{]([A-Za-z_][A-Za-z0-9_]*|[0-9]+)[}][[:space:]]*&?[<>]+&?[|!]?[[:space:]]*[^[:space:];&|)`]+/\1/g' \
           -e 's/(^|[[:space:]])[0-9]+&?[<>]+&?[|!]?[[:space:]]*[^[:space:];&|)`]+/\1/g' \
           -e 's/&?[<>]+&?[|!]?[[:space:]]*[^[:space:];&|)`]+//g' \
           -e 's/(^|[[:space:]])#.*$/\1;/' \
  | grep -oE '(^|[[:blank:]]|[;&|()`])(checkout|switch)[[:space:]]+[^;&|)`]*' \
  | sed -E 's/^[^A-Za-z]//')
EOF
  return 1
}

# cmd_is_git_branch_create <command>  → exit 0 if it invokes `git checkout -b/-B` or
# `git switch -c/-C` (branch-creation forms) in command position. Two-stage: stage 1 (strict,
# command-position anchored) confirms `checkout`/`switch` is really invoked — this is what
# suppresses a quoted MENTION; stage 2 delegates to cmd_git_branch_create_segment (see above)
# to find the create flag itself, tolerant of an attached value or preceding flags.
# Used by branch-preflight.sh's stale-base-branch check.
#
# DELIBERATELY STAYS ON PLAIN cmd_words, not cmd_words_deep, for BOTH stages —
# unlike every other cmd_is_* predicate in this file. Stage 2
# (cmd_git_branch_create_segment) always reads plain cmd_words on the
# ORIGINAL "$1", and its own `tr`-based clause split is exactly the fragile,
# previously-144-lost-denies-over-6400-inputs logic documented on that
# function above — extending it to see substitution content is out of this
# fix's scope. Making JUST stage 1 deep was tried and measured to have NO
# observable effect (stage 2 remains the bottleneck: it can never find a
# create-flag segment hidden inside a substitution either way), so stage 1
# stays shallow too rather than adding an unused, misleading widening.
# Documented residual: a `checkout`/`switch` create invocation hidden inside a
# live command substitution is not detected by this predicate. None of this
# todo's four reproduction cases are this shape.
cmd_is_git_branch_create() {
  printf '%s' "$1" | cmd_words \
    | grep -Eq "${_CMD_POS_PREFIX}git${_CMD_GIT_GLOBALS}[[:space:]]+${_CMD_GIT_VERBS_BRANCH}${_CMD_POS_SUFFIX}" \
    || return 1
  cmd_git_branch_create_segment "$1" >/dev/null
}

# cmd_gh_pr_write_subcommand <command>  → echo the gh pr WRITE subcommand
# (create|merge|close|edit) if present, else nothing. Deliberately LOOSER than the strict
# matchers (matches after any whitespace, no command-position anchor): this feeds a
# NON-blocking verifier, so a false positive costs a redundant `gh pr view`, never a gate
# bypass. Genuinely INERT quoted mentions (single-quoted, or double-quoted text with no
# live substitution inside) are still suppressed, because cmd_bare_deep's per-line
# renderings each go through cmd_bare's own quote-blanking.
# That "only costs a redundant `gh pr view`" claim is CONDITIONAL, not inherent: it held
# because the ref this pairs with could address nothing but the LOCAL repo, so the
# redundant lookup was local. Matching MENTIONS rather than invocations means inert text —
# a shell COMMENT, a heredoc body — can still drive that lookup, and once cmd_gh_pr_ref
# learned to return URLs (2026-07-26) the redundant local lookup became network egress to
# an attacker-chosen host. pr-verify.sh now host-restricts the ref before forwarding it,
# which is the ONLY reason the claim above is still true. Keep that guard if you reuse
# this matcher with a ref extractor that can return a URL.
#
# READS cmd_bare_deep, NOT plain cmd_bare, as of todo
# P1-2026-08-17-quoted-command-substitution-inert: a `gh pr <write>` mention
# hidden inside a LIVE `"$(...)"`/backtick command substitution genuinely
# executes regardless of the surrounding double quotes, and plain cmd_bare
# blanked the whole quoted span — substitution included — so pr-verify.sh
# never called `gh` at all for e.g. `echo "$(gh pr merge --admin 42)"`
# (verified empirically: a PATH-stubbed `gh` recorded zero invocations for
# that input before this fix). See cmd_bare_deep's own header.
#
# CAPTURE FIRST, THEN GREP (security-auditor, 2026-09-02) — this function
# originally piped `cmd_bare_deep "$1" | grep -oE ... | grep -oE ... |
# head -1` directly, the same shape cmd_is_gh_pr_create's own header (above,
# in this file) documents as unsound: cmd_bare_deep runs as the LEFT side of
# a pipe and executes its whole body (multiple sequential printf/cmd_bare
# calls) in a subshell, so `head -1`'s early exit after the first
# create|merge|close|edit match can SIGPIPE a later `printf` in that body
# under `pipefail` (every caller of this library sets it). Confirmed
# empirically: a 540KB input with 20000 matching `gh pr merge 1` clauses
# returned RC=141 piped directly, RC=0 once captured first — the captured
# VALUE was correct in both cases (this function currently has no caller
# that checks its exit status, so the bug was latent, not yet observed), but
# a future caller that does check `$?` would read a genuine match as
# "not found" — the same fail-OPEN class the sibling note documents. Fixed
# to match every other deep-reading predicate in this file: capture into a
# local, then grep the captured text.
#
# RESIDUAL, deliberately not chased further (re-verified by construction,
# 2026-09-02): capturing `cmd_bare_deep` first eliminates SIGPIPE risk to
# the STDOUT VALUE this function returns — `$words` is now a fully-materialized
# string with nothing downstream able to interrupt its own production, so the
# captured value is correct even under load (re-tested at 135KB/5000
# occurrences: still correct). The TRAILING pipe below (`printf | grep -oE |
# grep -oE | head -1`) is its own separate chain and can still SIGPIPE the
# FUNCTION's own exit status at extreme input sizes (confirmed: the same
# 135KB/5000-occurrence input returns rc=141 from this function even after
# this fix) — this is the exact same latent-risk shape `cmd_gh_pr_ref`'s own
# established `full_match=$(printf ... | grep -oE ... | head -1)` line
# already carries (see below), not something this fix introduces or worsens.
# THE REFUSE GUARD'S TWO LEGS MOVED TO `<<<` 2026-09-15. SCOPE FIRST, because an earlier
# version of this note claimed more than it did: the TRAILING pipe this paragraph is about is
# UNCHANGED and still returns 141 from this function past the buffer (measured: a merge-only
# input of 80,013 bytes with 5001 occurrences yields value='merge' rc=141, with a small merge
# rc 0 and a no-gh input rc 1 as controls). cmd_gh_pr_ref's `full_match=$(printf ... | grep
# -oE ... | head -1)` is likewise untouched. So the residual below is STILL LIVE, and the
# instruction "fix both functions together" is NOT yet carried out -- only the refuse guard,
# whose failure direction is OPEN, was fixed.
# THE REASON RECORDED HERE WAS ALSO FALSE, and that half stands corrected.
# It read: "Left as-is rather than restructured to avoid the trailing pipe
# entirely (e.g. onto `<<<`), because no caller of either function checks `$?`
# today (`pr-verify.sh` reads only the captured stdout value)". A caller does:
# merge-review-guard.sh reads `SUB=$(cmd_gh_pr_write_subcommand "$CMD"); SUB_RC=$?`
# and routes `-ne 0` to a deny.
# NOTE THE DIRECTION before correcting this the other way — a stray 141 reaching
# THAT caller denies, which is the safe side. So the defect was the
# justification, not the caller's behaviour: a load-bearing reason that licensed
# leaving a hazard in place, and was no longer true of the tree it sat in. That
# is worse than no reason at all, because it stops the next reader looking.
# The refuse guard below was fixed because its failure direction is OPEN, which is
# what made it urgent; this trailing pipe's is not, and it stays as a disclosed
# residual rather than being quietly folded in.
cmd_gh_pr_write_subcommand() {
  local words
  words=$(cmd_bare_deep "$1")
  # CREATE-VS-REST CO-OCCURRENCE REFUSE-GUARD (CRITICAL fix, round-2
  # security-auditor, 2026-09-02). cmd_bare_deep prints the OUTER command's
  # cmd_bare rendering FIRST, then each extracted substitution BODY's
  # rendering after it — output ORDER, not the real command's execution
  # order. A decoy `gh pr create` mention sitting in the outer text (a
  # trailing `#` comment is the easiest to author, since cmd_bare does not
  # strip comments — see pr-verify.sh's own header) after a REAL
  # `gh pr merge/close/edit` hidden inside a live "$(...)"/backtick
  # substitution therefore wins this function's `head -1` even though the
  # comment never executes. Confirmed by construction (2026-09-02):
  #   echo "$(gh pr merge 42)" # gh pr create
  # really executes only `gh pr merge 42`, but pre-guard this function
  # returned "create" (the outer line's decoy, emitted before the
  # substitution-body line) — driving pr-verify.sh's create branch (a no-args
  # `gh pr view`, resolving the CURRENT branch's PR) instead of the merge
  # branch that would have resolved ref 42 correctly. That is not "one
  # redundant lookup", it is a SILENTLY WRONG PR reported as verified — the
  # same failure class round 1 fixed for cmd_gh_pr_ref, reached through this
  # sibling function instead.
  # WHY create-VS-REST SPECIFICALLY, not "any two mentions of anything"
  # (rejected, would also silence a currently-safe case — see below): the
  # create branch (pr-verify.sh line 71) is the ONLY branch that skips
  # cmd_gh_pr_ref entirely, so it is the only branch with no downstream
  # ref-based guard to catch a wrong pairing. A merge/close/edit mention
  # racing ANOTHER merge/close/edit mention (no create involved) is already
  # made safe by cmd_gh_pr_ref's own separate multi-occurrence guard below —
  # SUBCOMMAND may name the wrong one of {merge,close,edit}, but PR_REF still
  # correctly degrades to empty in that case (same >1-occurrence count,
  # counted independently there), so pr-verify.sh's fallback branch (line 78)
  # emits the honest "WARNING: could not verify" message rather than staying
  # silent — an intentionally MORE informative outcome than this function
  # refusing outright, and the exact behavior Tests 20/26/27/34/36 pin. A
  # blanket "any >1 occurrence of the four keywords" guard here (tried first,
  # reverted) silenced ALL of those cases too, trading useful WARNINGs for no
  # message at all with no corresponding safety gain — the actual exploit
  # needs a create among the mentions, since only create's branch is
  # unguarded downstream.
  # Cost (documented, matching cmd_gh_pr_ref's own accepted tradeoff for the
  # same input): `gh pr create -t x && gh pr merge 42` (previously resolved
  # "merge") now also refuses, as does a TRAILING create decoy after a real,
  # non-hidden merge — `gh pr merge 42 # gh pr create` (previously resolved
  # "merge" correctly, since cmd_bare does not strip the comment either, but
  # there was no guard to trip on it pre-fix). Missed verification, never a
  # wrong one — an honest silence beats a confidently wrong PR.
  # Existence checks (`grep -q`), not counts — a THIRD `create` mention
  # co-occurring with a `merge` is exactly as dangerous as a second, so a
  # count would add nothing here, and `grep -c` counts matching LINES (a
  # single-line compound with both keywords would misreport 1) — see
  # cmd_gh_pr_ref's own occurrence guard's header comment for that exact
  # documented gotcha; `grep -q` sidesteps it by not counting at all.
  # NO PIPES HERE EITHER. This refuse guard is the twin of cmd_gh_pr_has_merge's read and
  # failed open by the same mechanism until 2026-09-15. Both legs were
  # `printf '%s' "$words" | grep -qE ...` used as `&&` conditions. `grep -q` exits on its
  # first match and closes the pipe; past the 64KB pipe buffer with the match on an early
  # LINE the writer takes SIGPIPE, the leg returns 141 under the `pipefail` its callers set
  # (pr-verify.sh and git-safety.sh both set it and neither disables it around the call), the
  # `&&` is therefore false, and THE REFUSAL NEVER FIRES.
  # Measured with this function's OWN documented CRITICAL input -- a real hidden merge
  # carrying a decoy create:
  #        39 bytes             -> rc 1, refused    (positive control)
  #   114,039 bytes SINGLE-line -> rc 1, refused    (over the buffer, but grep cannot exit
  #                                                  mid-line so the writer never blocks)
  #   144,039 bytes MULTI-line  -> rc 0, "create"   <- the decoy wins head -1 over the real
  #                                                  hidden merge
  # with merge-only inputs resolving "merge" at both sizes and a no-gh input refusing, as
  # controls in the same run. The single-line row is the discriminator: same size, opposite
  # outcome once the single-line control is grown to the same byte length, so the cause is
# SIGPIPE and not length. A "create" answer here is precisely the
  # "SILENTLY WRONG PR reported as verified" this function's header warns about.
  # An earlier probe of this exact claim came back clean because its padding produced only
  # 48KB and never crossed the buffer. A negative from a probe that never traverses the path
  # is not evidence about the path.
  if grep -qE "(^|[[:space:]])gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}create([[:space:]]|\$)" <<< "$words" \
     && grep -qE "(^|[[:space:]])gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}(merge|close|edit)([[:space:]]|\$)" <<< "$words"; then
    return 1
  fi
  # THE VERB COMES FROM THE VERB SLOT, NOT FROM A RE-SCAN OF THE SPAN (2026-09-13).
  # This used to pluck the verb with a second, UNANCHORED `grep -oE
  # '(create|merge|close|edit)' | head -1` over whatever the first stage matched. That was
  # safe only while the span could not contain a repository name. Once _CMD_GH_GLOBALS put
  # the root-position flags INSIDE the span, `gh -R owner/merge pr create` matched stage one
  # and the re-scan returned `merge` — read out of the repo name — so a create was reported
  # as a merge. The `sed` below instead captures the alternation that actually sits in the
  # slot after `pr`: the greedy `.*` runs to the LAST ` pr <verb>` in the span, which is the
  # namespace-and-verb slot BY CONSTRUCTION — stage one's pattern ends at
  # `pr[[:space:]]+<verb>([[:space:]]|$)`, so no later occurrence can exist inside the span.
  # That argument is structural and holds whatever the globals contain, which matters because
  # the justification written here on 2026-09-13 ("a global's value cannot supply one, since
  # it carries no leading whitespace") was falsified the same day by the value arm: a value
  # CAN now be ` pr `. Both adversarial orderings are pinned — `gh -t merge pr create 42`
  # resolves `create`, and `gh -t pr pr close 42` resolves `close`.
  # `head -1` stays BEFORE the sed so first-occurrence semantics are unchanged — a leading
  # greedy `.*` applied across all lines would silently become last-occurrence — and `-n…p`
  # emits nothing rather than echoing the line back when the capture does not match.
  printf '%s' "$words" \
    | grep -oE "(^|[[:space:]])gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}(create|merge|close|edit)([[:space:]]|\$)" \
    | head -1 \
    | sed -nE 's/.*[[:space:]]*(create|merge|close|edit)[[:space:]]*$/\1/p'
}

# cmd_gh_pr_has_merge <command>  → rc 0 if ANY `gh pr merge` occurrence is present,
# rc 1 if none is. Echoes nothing.
#
# A BOOLEAN EXISTENCE READ, AND THAT IS THE WHOLE POINT OF IT EXISTING. Its consumer,
# merge-review-guard.sh, routes a NEGATIVE answer straight to an early-exit ALLOW, and an
# ALLOW keyed on an EXTRACTION is not monotone when the grammar widens: a wider
# _CMD_GH_GLOBALS makes a NEW clause match, and because cmd_gh_pr_write_subcommand takes
# `head -1`, that new clause can WIN the selection and rename the verb. Measured
# 2026-09-15, main vs this branch, with an empty stamp root and a risk-classified diff:
#   gh -t x pr close 1 ; gh pr merge 42 --squash   main DENY -> branch ALLOW
#   gh -Z somevalue pr close 1 ; gh pr merge 42    main DENY -> branch ALLOW
#   gh --match-head-commit abc pr close 1 ; gh pr merge 42  main DENY -> branch ALLOW
# with `gh pr merge 42 --squash` denying and `npm run lint` allowing on both as controls.
# The leading close-clause won `head -1`, the verb read `close`, and an unreviewed merge of
# a risk-classified PR was allowed through -- in the `ALLOW_OUTWARD_CLI=1 `-prefixed shape
# this repo actually merges with.
#
# Existence is monotone under exactly this widening: a wider grammar can only find MORE
# `pr merge` occurrences, never fewer, so the deny set can only grow. That is the
# distinction docs/solutions/logic-errors/widening-is-safe-on-every-deny-read-and-a-false-grant-at-the-one-allow-read-2026-09-13.md
# and .../widening-is-monotone-on-a-boolean-read-not-on-a-count-2026-09-14.md both name, and
# it is why the fix is a new READ rather than a change to the shared grammar: the grammar is
# right, the arity of the question asked of it was wrong.
#
# DELIBERATELY NOT the create-vs-rest refuse: that lives in cmd_gh_pr_write_subcommand and
# merge-review-guard.sh already routes its rc 1 to a deny BEFORE reaching this call, so
# duplicating it here would add nothing and would couple two consumers with different needs.
# Same input rendering as its sibling (cmd_bare_deep) and the same shared ${_CMD_GH_GLOBALS}
# -- re-deriving the needle locally in the consumer is the defect a previous fix had to
# remove from git-safety.sh, and it is not reintroduced here.
# NO PIPE, AND THE ANCHOR IS A UNION. Both halves of this one line were wrong in the
# commit that introduced this function, and both failed in the ALLOW direction at the one
# ALLOW-shaped read in merge-review-guard.sh.
#
# (1) NOT `printf | grep -q`. `grep -q` exits on its first match and closes the pipe. Once
# the rendered command exceeds the 64KB pipe buffer AND the match is on an early LINE, the
# writer takes SIGPIPE, the pipeline rc is 141 under `pipefail` (which the consumer sets),
# and `if ! cmd_gh_pr_has_merge` inverts 141 into exit 0. Measured on this tree, bash
# 5.3.15, pipefail on, with `npm run lint` as the negative control returning 1 throughout:
#     multi-line  57,713 bytes -> rc 0   (detected)
#     multi-line  96,913 bytes -> rc 141 (ALLOW -- a real merge, unreviewed)
#     SINGLE line 86,913 bytes -> rc 0   (detected)
# The single-line row is why an earlier review called this shape a measured non-issue: grep
# cannot exit mid-line, so it drains the whole input and the writer never sees SIGPIPE. Only
# the multi-line shape trips it, and it is trivially authorable. The herestring form below
# returns 0 on that same 96,913-byte input. This file already uses `<<<` at cmd_is_gh_pr_create
# and its siblings for the same reason.
#
# (2) UNION THE ANCHOR, DO NOT SUBSTITUTE IT. `(^|[[:space:]])gh` does not see a binary glued
# to its separator, which _CMD_POS_PREFIX exists to model. Measured: `gh pr close 1;gh pr merge 42`,
# the `&&`-glued-subshell form and the pipe-glued form were all MISSED and are all detected
# with the union, while `npm run lint`, `git commit -m "gh pr merge 42"` (cmd_bare blanks
# the quoted span) and a lone close gained nothing. Widening a DENY-direction read cannot
# subtract denies, which is what makes the union safe here and would not make a substitution
# safe. The residual extractor-miss class is still tracked in
# todos/archive/P1-2026-09-12-merge-review-guard-extractor-miss-is-a-silent-allow.md; this closes the
# glued-separator part of it AT THIS CALL SITE, AND ONLY FOR THE OPENERS
# _CMD_POS_PREFIX MODELS. `)` is not in that class, so a case-arm spelling still slips both
# layers: `case 1 in 1)gh pr merge 42 --squash;; esac` delivers argv
# <pr> <merge> <42> <--squash> under bash AND zsh (measured with an argv-dumping stub and a
# non-matching pattern as the control), and both merge-review-guard.sh and
# guard-outward-cli.sh ALLOW it -- on this branch and identically on main, so it is
# pre-existing and not a regression here. Do not read "closed" as covering it.
cmd_gh_pr_has_merge() {
  local words
  words=$(cmd_bare_deep "$1")
  grep -qE "(${_CMD_POS_PREFIX}|(^|[[:space:]]))gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}merge([[:space:]]|\$)" <<< "$words"
}

# cmd_gh_pr_ref <command>  → echo the PR ref (number, branch name, or URL) that
# FOLLOWS `gh pr <merge|close|edit>`, skipping flag tokens (and, for a known
# value-taking long-form flag, its value token too) along the way — not the
# first ref-shaped token anywhere in the line (a wrapper like `timeout 30 gh pr
# merge 42` must resolve 42, not 30; a boolean flag before the ref, `gh pr
# merge --squash 42`, must resolve 42, not --squash; a VALUE-taking flag
# before the ref, `gh pr edit --add-label bug 42` or `gh pr merge --body-file
# notes.md 42`, must resolve 42, not the flag's own value — but see the
# `--repo` carve-out below, which disqualifies rather than resolves). Renamed
# from cmd_gh_pr_number (2026-07-26) because it can now return a non-numeric
# ref; `gh pr view <ref>` accepts all three forms itself, so callers do not
# need to know which form it is. Reads cmd_bare_deep's output — NOT raw text:
# a greedy last-match search over raw text is a decoy vector (`gh pr merge 42
# --delete-branch && echo "done gh pr merge 999"` would resolve 999, not 42,
# if run on unblanked text) — same family as
# docs/solutions/logic-errors/quote-strip-escape-glue-hides-real-command-2026-07-18.md.
# READS cmd_bare_deep, NOT plain cmd_bare, as of todo
# P1-2026-08-17-quoted-command-substitution-inert — see cmd_gh_pr_write_subcommand's
# header immediately above and cmd_bare_deep's own header for the mechanism and the
# empirically-verified bypass this closes (a ref hidden inside a LIVE `"$(...)"`
# now resolves; the multi-occurrence guard below already degrades a decoy
# substitution to "could not verify" rather than risking a mispair).
# Returns EMPTY when the bare text contains MORE THAN ONE `gh pr
# <merge|close|edit>` occurrence. Taking the first match of each was not
# enough: `cmd_gh_pr_write_subcommand` (above) picks the first of
# create|merge|close|edit while this picks the first of merge|close|edit, and
# a match that is then REJECTED (by one of the checks below) is never retried
# against the next occurrence — so `gh pr close --delete-branch && gh pr merge
# 42` paired the FIRST clause's subcommand with the SECOND clause's ref and
# reported them as one invocation. Correlating positions across clauses would
# add real parsing to a hook that must never block; refusing to answer costs
# only a "could not verify". This is why the pairing SUBCOMMAND↔ref is
# best-effort, not guaranteed — the guarantee is only that a WRONG pairing
# cannot be reported confidently. Cost: `gh pr edit --add-label bug && gh pr
# merge 42` now returns empty where the numeric-only predecessor returned 42
# (safe direction, mild usefulness regression). `create` is deliberately NOT
# counted: when it is the first subcommand, pr-verify.sh takes its no-args
# path and never calls this function, so counting it would only cost
# usefulness (`gh pr create -t x && gh pr merge 42` still resolves 42).
# A leading `#` (`gh pr merge #42`) is stripped, matching the old numeric-only
# behavior; a ref that is dash-leading AFTER the strip is rejected, since the
# strip would otherwise re-open the very tokens the regex's first-char class
# excludes (`gh pr merge #-w` → `gh pr view -w`).
# `--repo`/`-R` in any spelling DISQUALIFIES the match (returns empty). The
# extractor can skip past that flag correctly, but its VALUE selects a
# different repository and this function has one return channel, so the ref
# would be resolved against the CURRENT repo — `gh pr merge --repo
# other-org/other-repo 42` would confidently report the local #42, an
# unrelated PR. Forwarding the repo instead would need a second output channel
# in a lib seven hooks source, plus its own host restriction (gh accepts a
# URL there too), to buy a shape this repo never invokes; and the short form
# is forced to empty by the value-flag check below regardless, so
# disqualifying simply makes both spellings agree. This restores exactly what
# the numeric-only predecessor did with that input.
# Value-taking flags are matched by LONG name in the regex; the SHORT forms
# that take a value (`-A -b -F -t -c -B`, derived against `gh pr
# merge|close|edit --help` for gh 2.95.0, where each is value-taking
# everywhere it appears and boolean nowhere) are rejected by the post-hoc
# `prev` check ONLY — deliberately not added to the regex alternation, so the
# boolean single-token skip path is preserved and every wrong-ref case
# (`gh pr merge -b message 42` → "message") converts to empty → warning
# instead. `-d -r -s` are boolean-only and correctly skipped as single tokens.
# `-m` is the one genuine ambiguity — boolean `--merge` in `merge` vs
# value-taking `--milestone` in `edit` — so `gh pr edit -m 5 42` still
# resolves `5`. Closing that needs subcommand-aware handling (the regex
# already captures `(merge|close|edit)`, so the information is available);
# deliberately NOT implemented here.
# The `value_flags` alternation is the complete set of long-form value-taking
# flags across `gh pr merge|close|edit --help` as of gh 2.95.0 — an UNLISTED
# value-taking flag (a future `gh` release adding one, not currently
# possible with any real `gh` flag) is treated as boolean by the same
# fallback, so its value is read as the ref and a REAL ref later in the
# command is silently skipped (`gh pr merge --foo bar 42` → `bar`, not `42`,
# if `--foo` were ever a real value-taking flag). Re-derive and extend this
# list against `gh pr <subcommand> --help` if `gh` adds one.
# Empty if no ref token is found: a flags-only tail (`gh pr merge --auto`), a
# value-taking flag with NOTHING after it (`gh pr edit --milestone 5` — ERE
# has no negative lookahead, so the regex alone cannot forbid a flag+value
# pair from being the final tokens; instead it MATCHES that shape via the
# generic single-token fallback, misreading "5" as a positional ref, and a
# second check below (is the token before the match's last token itself a
# known value-flag name?) rejects that parse and returns empty), or a QUOTED
# ref (cmd_bare blanks quoted content — an accepted residual, along with the
# narrower case where a value-flag's QUOTED value is immediately followed by
# a real positional ref, e.g. `gh pr merge --body "msg" 42` — cmd_bare blanks
# the quoted value to whitespace, which is indistinguishable from "nothing
# follows the flag" once blanked, so this now also returns empty rather than
# resolving 42; not currently exercised by any command this hook's callers
# are known to run). Callers MUST treat empty as "could not verify" and never
# fall back to a no-args lookup, which resolves the CURRENT branch's PR
# instead.
#
# NOT CAUGHT by the guard below (SUGGESTION, round-2 security-auditor,
# 2026-09-02 — noted, not fixed, since it never produces a clean digit-only
# wrong ref, unlike the three mechanisms the guard exists for): the guard's
# content check only looks for `'`/`"`/`\`, so a substitution body containing
# arithmetic expansion, another (empty) substitution, or a bare `$VAR`
# reference passes it untouched and this function returns the literal SOURCE
# TEXT rather than an evaluated value — `gh pr merge $((40+2))` returns
# `$((40+2))`, not `42`; `gh pr merge 4$()2` returns `4$()2`, not `42`; a
# bare `gh pr merge $SOME_VAR` (no substitution at all, pre-existing even
# before `cmd_bare_deep`) returns `$SOME_VAR` literally. Every such deviation
# retains stray shell-syntax punctuation (`$`, `(`, `)`), which a real
# `gh pr view` would need an implausibly exact-matching branch name to
# resolve — structurally different from the guard's three target mechanisms,
# each of which can produce an attacker-chosen, syntactically clean number.
# Confirmed pre-existing: replayed against the pre-`183ffa20` implementation,
# identical output. Also note the guard's own `[ -n "$raw_bodies" ]`
# short-circuit skips both of its checks when the only substitution is
# empty-bodied (`gh pr merge 4$()2` → `raw_bodies=""`, trailing-newline
# stripping erases the empty line) — harmless today only because the
# resulting ref still carries the same stray punctuation, not because the
# guard evaluated it.
# _cmd_after_first TEXT NEEDLE -- sets _CMD_AFTER to TEXT after the first NEEDLE, or to TEXT
# when NEEDLE is absent: the same answer as ${TEXT#*"$NEEDLE"}, in linear time. Bash matches
# `#*` against each prefix in turn, so 46 KB of words before a merge clause took cmd_gh_pr_ref
# 9 s and merge-review-guard past its 10 s hook timeout (fail-open; rows PR). `%%` finds the
# same first occurrence from the other end in one pass. No subshell: callers read _CMD_AFTER.
# Bytes, not characters (2026-12-12, rows PRL): in a UTF-8 locale each step of the cut decodes a
# character, about 16 times slower (0.3 s under C, 4.8 s under UTF-8 on 187 KB), which put the
# glued PR row past its limit on CI. The needles are ASCII and UTF-8 never puts an ASCII byte
# inside a multibyte character, so a byte cut finds the same place; the length and the slice
# below run in the same locale, so they agree. bash restores the caller's LC_ALL on return.
_cmd_after_first() {
  local LC_ALL=C
  local _p=${1%%"$2"*}
  if [ "${#_p}" -eq "${#1}" ]; then _CMD_AFTER=$1; else _CMD_AFTER=${1:${#_p}+${#2}}; fi
}
cmd_gh_pr_ref() {
  local value_flags='--author-email|--body-file|--body|--match-head-commit|--subject|--comment|--add-assignee|--add-label|--add-project|--add-reviewer|--base|--milestone|--remove-assignee|--remove-label|--remove-project|--remove-reviewer|--title|--repo'
  local bare occurrences full_match repo_clause clause_tail ref prev raw_bodies raw_body_count
  # SAFETY GUARD (CRITICAL fix, code-reviewer, 2026-09-02): cmd_bare_deep's
  # per-line union of extracted substitution bodies is proven correct for
  # BOOLEAN mention-detection only (cmd_gh_pr_write_subcommand above,
  # cmd_words_deep's own documented consumers) — NEVER for POSITIONAL VALUE
  # extraction, which is exactly what this function does ($NF/$(NF-1) below).
  # cmd_extract_substitutions's own header states an extracted body is NOT
  # guaranteed to be a contiguous, order-preserving substring of what bash
  # actually runs (a NESTED substitution leaves a "hole" — zero characters,
  # not a placeholder — where the nested part was, and that hole leaves NO
  # textual trace in the parent's own extracted line to grep for); cmd_bare
  # additionally BLANKS an embedded quoted span, or an escaped character, to
  # whitespace inside a body. Either corrupts the trailing-token position
  # this function's extraction depends on. Confirmed by construction, real
  # bash vs. this function, three independent mechanisms (2026-09-02):
  #   - nested substitution: `gh pr merge 4$(echo 9)2` really resolves to
  #     ref 492 (`bash -c 'echo "$(echo 4$(echo 9)2)"'` → 492); pre-guard
  #     this function resolved 42 (the nested part's hole swallowed "9)").
  #   - embedded quote: `gh pr merge 4'x'2` really resolves to ref 4x2;
  #     pre-guard this function resolved 4 (cmd_bare blanked the quoted `x`
  #     to a space, and the trailing-token capture stopped there).
  #   - embedded backslash-escape: `gh pr merge 4\x32` really resolves to
  #     ref 4x32; pre-guard this function resolved 4 (same blank-to-space
  #     mechanism as the quote case).
  # A refuse-to-answer here is always the safe direction for this
  # advisory-only, NON-blocking hook — "An honest 'could not verify' beats a
  # confident wrong answer" is pr-verify.sh's own stated design principle.
  # TWO SEPARATE checks, because the two failure classes leave DIFFERENT
  # evidence:
  #   1. Nesting leaves NO trace in any single extracted body's own text (the
  #      nested opener and everything up to its close is a hole, not
  #      preserved characters) — so it can only be detected COUNT-wise: MORE
  #      THAN ONE live substitution anywhere in the whole command (nested or
  #      sibling) means at least one body is not provably a leaf, so refuse.
  #      This is coarse — it also refuses a harmless SIBLING pair like
  #      `X=$(date); echo "$(gh pr merge 42)"` where neither substitution
  #      nests the other — but over-refusing costs only a missed
  #      verification message, never a wrong one, and precisely
  #      distinguishing "nested" from "sibling" would need per-line
  #      provenance tracking this file does not have.
  #   2. An embedded quote or backslash DOES survive verbatim in a
  #      single-substitution body's raw (pre-cmd_bare) text, so a direct
  #      content check catches it even when there is exactly one
  #      substitution total.
  # cmd_gh_pr_write_subcommand is UNAFFECTED by any of this — a boolean "was
  # gh pr <verb> mentioned at all" answer stays correct even when the exact
  # ref inside it is corrupted, which is why only this function (not that
  # one) needs the guard.
  raw_bodies=$(printf '%s' "$1" | cmd_extract_substitutions)
  if [ -n "$raw_bodies" ]; then
    raw_body_count=$(printf '%s\n' "$raw_bodies" | wc -l | tr -d '[:space:]')
    if [ "${raw_body_count:-0}" -gt 1 ]; then
      return 1
    fi
    if printf '%s' "$raw_bodies" | grep -q "['\"\\]"; then
      return 1
    fi
  fi
  bare=$(cmd_bare_deep "$1")
  # More than one `gh pr <write>` clause: refuse to pair a subcommand from one
  # clause with a ref from another (see comment above). Counted with `wc -l`
  # over `grep -oE` output, NOT `grep -c` — `-c` counts matching LINES, and a
  # compound command is normally one line.
  occurrences=$(printf '%s' "$bare" \
    | grep -oE "(^|[[:space:]])gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}(merge|close|edit)([[:space:]]|\$)" \
    | wc -l | tr -d '[:space:]')
  if [ "${occurrences:-0}" -gt 1 ]; then
    return 1
  fi
  full_match=$(printf '%s' "$bare" \
    | grep -oE "(^|[[:space:]])gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}(merge|close|edit)([[:space:]]+(${value_flags})[[:space:]]+[^[:space:];&|]*|[[:space:]]+-[^[:space:];&|]*)*[[:space:]]+[^[:space:];&|-][^[:space:];&|]*" \
    | head -1)
  [ -n "$full_match" ] || return 1
  # `--repo`/`-R` retargets another repository, which this function cannot
  # convey (see comment above) — disqualify every spelling gh's flag parser
  # accepts: `--repo v`, `--repo=v`, `-R v`, `-Rv`. This also subsumes `-R` as
  # a value-taking short flag, which is why `-R` is absent from the `prev`
  # list below; that list stays exactly the set derivable from `gh --help`.
  #
  # SCANNED OVER THE CLAUSE, NOT $full_match (2026-09-13). $full_match's trailing
  # `[[:space:]]+[^[:space:];&|-]…` must end on a NON-dash token, so when the ref precedes
  # the flag the greedy flag-run BACKTRACKS off the trailing `--repo other/org` to leave the
  # ref as the final token — and the flag then sits OUTSIDE the span this check reads.
  # Measured 2026-09-13: `gh pr merge 42 --repo other/org` resolved ref 42, and
  # merge-review-guard.sh went on to classify the LOCAL PR #42 — its deny text was
  # byte-identical to a bare merge's, i.e. the retarget was completely invisible. The
  # sibling ordering `--repo other/org 42` refused correctly, which is exactly why the gap
  # survived: merge-review-guard.sh's own "This mirrors the Bash arm" paragraph asserted this
  # refusal was unconditional, and for one of the two orderings it was not. (Cited by its
  # text, not a line range: this branch moved that sentence twice, and two other citations in
  # these files went stale the same way.)
  #
  # An earlier revision of THIS paragraph went on to claim the clause "is a strict SUPERSET
  # of $full_match — this can only add refusals, never remove one". That claim is refuted a
  # few lines below by the note that replaced the mechanism it described; it is removed here
  # rather than left standing, because a superseded justification sitting next to its own
  # refutation is worse than no justification.
  #
  # ACCEPTED RESIDUALS, both failing CLOSED (an honest "could not verify" here, a deny at
  # the gate), and stated together so the list is a partition rather than a sample:
  #   1. cmd_bare does not strip `#` comments, so a trailing
  #      `gh pr merge 42  # remember --repo` refuses.
  #   2. (CLOSED 2026-09-13, in two steps, and the two-step history is the point. The clause
  #      used to be cut by its own grep, so it could anchor EARLIER than the span that
  #      resolved the ref and MISS the retarget that span carried — measured end-to-end as an
  #      ALLOW of a cross-repository merge authorised by a local review record. Anchoring at
  #      $full_match fixed that and introduced a SECOND form of the same defect: truncating
  #      the concatenation cut inside $full_match whenever a global carried a separator,
  #      re-opening the identical ALLOW. Only truncating the tail closes both. Kept as a
  #      numbered entry rather than deleted so a reader can tell a closed residual from one
  #      that was never listed — and because it took two attempts, neither of which the
  #      suite caught until a row was written for it.)
  # Residual 1 has no plausible real-world shape — a panel of the commands this repo actually
  # runs resolves identically before and after — but a refusal costs a re-run, and the merge
  # gate has no per-command escape, so it is written down rather than discovered twice.
  # ANCHORED AT $full_match, not re-matched independently. An earlier revision cut the clause
  # with its own grep and claimed to be "a strict SUPERSET of $full_match". That was false:
  # this clause has no trailing-token requirement where $full_match does, so its own grep
  # could anchor at a DIFFERENT, EARLIER `gh` and stop at the separator, never reaching the
  # retarget the resolved clause carries. Measured: `gh pr mergeX ; gh pr merge 42 --repo
  # other/org` resolved ref 42, and end-to-end with a clean review record present for the
  # local PR the gate ALLOWED it — a local record authorising a merge into another
  # repository, which is the gap the trailing-ordering fix was written to close. The decoy
  # escapes the occurrence counter because its `([[:space:]]|$)` suffix rejects `mergeX`
  # while an independent `[^;&|]*` cut accepts it.
  #
  # Taking the text FROM $full_match's own position removes the second anchor entirely, so
  # there is nothing left to disagree about: the scan sees exactly the clause that produced
  # the ref, extended to the next command separator.
  #
  # ONLY THE TAIL IS TRUNCATED, and the distinction is the whole correctness of this block.
  # An earlier revision cut the CONCATENATION, justified by the sentence "$full_match cannot
  # itself contain `;`/`&`/`|` (its classes exclude them)". That was asserted, not traversed,
  # and it is false: _CMD_GH_GLOBALS's generic arm excludes only whitespace, so it admits all
  # three — and the header above says not to tighten it, because doing so is the PERMISSIVE
  # direction. (Cited by the PROPERTY, not the spelling: that arm gained an optional value
  # token on 2026-09-13, whose class excludes whitespace too, so the sentence survived the
  # re-spelling where a quoted literal would have gone quietly stale.) So the cut landed INSIDE $full_match and threw away the merge clause carrying
  # the retarget. Measured on `gh --version;gh pr merge 42 --repo other/org`:
  #     full_match [gh --version;gh pr merge 42]
  #     concatenated, then cut  ->  [gh --version]      <- the --repo is gone
  # which resolved ref 42 where main REFUSES, and end-to-end a clean local review record then
  # authorised a merge into another repository — verbatim the gap this anchoring was written
  # to close. Truncating the tail alone keeps $full_match whole by construction.
  #
  # A NEWLINE IS ALSO A SEPARATOR AND IS DELIBERATELY NOT IN THAT CLASS. $bare is multi-line
  # (cmd_bare_deep puts the outer command on one line and each substitution body on its own),
  # so the tail can run past a newline into the next rendering. That direction is safe by
  # construction — crossing EXTENDS the clause, so it can only ever ADD a refusal, never miss
  # one — and it is the behaviour you want here: measured, `gh pr merge 42 $(echo --repo
  # other/org)` refuses, which is correct, because the substitution really does supply the
  # retarget. Controls in the same run: a substitution carrying no flag still resolves 42,
  # and a merge hidden inside a substitution still resolves 42.
  _cmd_after_first "$bare" "$full_match"; clause_tail=$_CMD_AFTER
  repo_clause="$full_match${clause_tail%%[;&|]*}"
  # NO PIPE. This is the THIRD site of the same SIGPIPE family, after the refuse guard and
  # cmd_gh_pr_has_merge, and it is the one MOST exposed to it: the line above deliberately
  # lets $clause_tail run past newlines, and multi-line is the only shape that SIGPIPEs.
  # `grep -q` exits on its first match and closes the pipe; past the 64KB buffer the writer
  # takes SIGPIPE, the condition returns 141 under the `pipefail` its consumers have on, the
  # `if` is false, AND THE RETARGET REFUSAL NEVER FIRES. Measured on this tree with
  # `set -uo pipefail`, mirroring merge-review-guard.sh's call site:
  #        31 bytes,     1 line   -> rc 1, refused          (positive control)
  #    76,848 bytes,     1 line   -> rc 1, refused          (size-matched discriminator)
  #    76,831 bytes, 3,201 lines  -> rc 0, RESOLVES ref 42  <- refusal lost
  # THESE ARE THE COMMITTED PIN'S OWN BYTES (31 + 3200 x 24), re-derived from the rows in
  # test-cmd-detect.sh. An earlier version of this table said 156,831/156,832, carried over
  # from a review probe that padded with a 49-byte string existing nowhere in this tree --
  # under a sentence claiming "measured on this tree". The LINE counts matched exactly, which
  # is what made the row look reconciled and stopped it being checked. Same defect this file
  # keeps recording, in the comment describing the fix for it.
  # with the two no-retarget rows resolving 42 at both sizes as negative controls. The
  # consequence reaches the same end state this function's ACCEPTED RESIDUALS block records
  # for the clause-cut -- by a NEW route (SIGPIPE) that entry does not cover, and which is
  # not fail-closed the way that entry is. Naming the property rather than an ordinal: this
  # file carries several numbered lists and more than one has a '2.', so an ordinal does not
  # locate anything. NO COUNT HERE ON PURPOSE -- an earlier version said "four", which is
  # wrong under every counting method: 3 by `^ *# +2\.`, 5 if parenthesised enumerations
  # count. The first version of THIS line cited `^#  2.`, which matches 0 -- every real item
  # is indented before the `#` or carries three spaces after it. A disclosed method exists so
  # the claim can be re-run; one that returns a different number than the sentence is worse
  # than no method, and that is the third time this paragraph's own lesson has caught it.
  # An asserted figure under prose claiming derivation, in
  # the paragraph fixing exactly that. A corrected number would only re-arm the same drift.
  # The gate classifies the LOCAL pr 42 while the
  # command targets other/org -- a cross-repository merge authorised by a local review
  # record, which is the P0 this branch closed by another route.
  # NOT A REGRESSION: origin/main carries a byte-identical construction and an A/B of both
  # libraries on the same three inputs gives identical results. A herestring preserves the
  # multi-line clause byte-for-byte, so this can only ADD refusals lost to SIGPIPE and cannot
  # subtract one -- the "crossing extends the clause" argument above is untouched.
  if grep -qE '(^|[[:space:]])(--repo([=[:space:]]|$)|-R)' <<< "$repo_clause"; then
    return 1
  fi
  ref=$(printf '%s' "$full_match" | awk '{print $NF}')
  # If the token immediately before the extracted ref is ITSELF a known
  # value-flag name, the match above only succeeded by reinterpreting that
  # flag as boolean (see comment above) — the "ref" is really the flag's own
  # value. Reject it rather than report a wrong PR.
  prev=$(printf '%s' "$full_match" | awk '{print $(NF-1)}')
  case "$prev" in
    --author-email|--body-file|--body|--match-head-commit|--subject|--comment|--add-assignee|--add-label|--add-project|--add-reviewer|--base|--milestone|--remove-assignee|--remove-label|--remove-project|--remove-reviewer|--title|--repo)
      return 1 ;;
    -A|-b|-F|-t|-c|-B)
      return 1 ;;
  esac
  ref=${ref#\#}
  # The `#` strip can expose a dash-leading token the regex's first-char class
  # was written to exclude (`gh pr merge #-w` → `-w`), which would reach
  # `gh pr view` as a FLAG rather than a ref. Reject it.
  case "$ref" in
    -*) return 1 ;;
  esac
  # A QUOTE GLUED TO THE REF (rows QG, 2026-12-06). cmd_bare blanks a quoted span to spaces, so
  # a quoted piece glued to the ref split the word: `gh pr merge "1"42` read as 42 while bash
  # passes 142, `4'2'` read as 4, and `"="42` / `$'='42` read as 42 while gh gets the branch
  # name `=42`. merge-review-guard.sh then checked ANOTHER PR's review record. cmd_words_deep
  # keeps such a word whole, the way bash passes it, so the same match is read from it too and
  # a disagreement refuses: the safe direction, as everywhere in this function. The word
  # rendering is never returned, only compared (its quoted spans are placeholder letters).
  local words words_match words_ref words_prev words_tail
  words=$(cmd_words_deep "$1")
  words_match=$(printf '%s' "$words" \
    | grep -oE "(^|[[:space:]])gh${_CMD_GH_GLOBALS}[[:space:]]+pr${_CMD_GH_PR_SEP}(merge|close|edit)([[:space:]]+(${value_flags})[[:space:]]+[^[:space:];&|]*|[[:space:]]+-[^[:space:];&|]*)*[[:space:]]+[^[:space:];&|-][^[:space:];&|]*" \
    | head -1)
  words_ref=$(printf '%s' "$words_match" | awk '{print $NF}')
  [ "${words_ref#\#}" = "$ref" ] || return 1
  # Its security review (rows QG2) found three more ways the ref gh receives is not this one,
  # each read here from the word rendering, where a quoted piece is not blank:
  #   - an UNQUOTED `#42` is a shell comment: gh gets no ref and merges the current branch's PR.
  #     A quoted or escaped `#` is already refused above (the renderings disagree).
  #   - the word before the ref is a value flag, even quoted (`"-t" 42`), or a short-flag cluster
  #     ending in a value-taking letter (`-dt 42`, gh gives the last letter the next word).
  #   - a quoted `"-R" o/r` / `"--repo=o/r"` anywhere in the clause retargets another repository.
  case "$words_ref" in \#*) return 1 ;; esac
  words_prev=$(printf '%s' "$words_match" | awk '{print $(NF-1)}')
  for prev in "$prev" "$words_prev"; do
    case "$prev" in
      --author-email|--body-file|--body|--match-head-commit|--subject|--comment|--add-assignee|--add-label|--add-project|--add-reviewer|--base|--milestone|--remove-assignee|--remove-label|--remove-project|--remove-reviewer|--title|--repo)
        return 1 ;;
      --*) ;;
      -*[AbFtcB]) return 1 ;;
    esac
  done
  _cmd_after_first "$words" "$words_match"; words_tail=$_CMD_AFTER
  if grep -qE '(^|[[:space:]])(--repo([=[:space:]]|$)|-R)' <<< "$words_match${words_tail%%[;&|]*}"; then
    return 1
  fi
  # A FLAG NEITHER RENDERING SHOWS (rows AC/AC2, 2026-12-07). Both renderings showed these as
  # something other than what bash passes, so the checks above never saw the flag and the ref
  # resolved 42 while gh got `-R o/r` (another repository) or `-t 42` (the ref as a value):
  #   - an ANSI-C or locale string: `42 $'\x2dR' o/r`, `-$'\x74' 42` (cmd_bare blanks it,
  #     cmd_words turns it into letters);
  #   - a parameter expansion, even a word of its own: `-$X 42`, `42 $R o/r`;
  #   - a substitution that builds the flag: `42 -$(echo R) o/r`, `42 $(echo x-Rx|tr -d x) o/r`
  #     (its body is rendered on its own line, but holds no `-R` word to find);
  #   - a brace list or a glob: `42 {-R,o/r}`, `42 -? o/r` with a file named `-R` present;
  #   - a backslash in a flag: `42 \-R o/r`, `42 -\R o/r`, `-d\t 42`.
  # None of these can be decoded reliably here, so the RAW text from the first `gh` on is asked
  # whether it holds any of them, and if so this refuses. It is never read for a value, and the
  # first `gh` is at or before the resolved clause, so this can only add refusals. Two
  # exceptions keep a merge INSIDE a substitution resolvable (the substitution closes after
  # `gh`, it does not open there): a `$(` is matched but a lone `)` is not, and backticks refuse
  # only when two follow the first `gh` (one is the closing one). A backslash refuses only in a
  # word that starts (after any quote characters) with `\-`, or with a dash and holds a
  # backslash: inside double quotes a backslash cannot make a flag (`"it's \"q\""` stays a
  # value), and one before a newline is a line continuation. Braces and globs are read from
  # cmd_bare's rendering of the clause, where a quoted one (inert in bash) is already blank.
  # Over-refuses the safe way: a `$` in a quoted --body, or anywhere later in the command
  # (`gh pr merge 42 && echo $HOME`), and a quoted value word such as `"-\R"`, refuse too.
  local raw_tail ticks
  _cmd_after_first "$1" gh; raw_tail="gh$_CMD_AFTER"
  local bs_flag_re='(^|[[:space:]])["'"'"']*(\\-|-[^[:space:]]*\\.)'
  if grep -qE "[\$]([('\"{@*#?!\$_0-9A-Za-z-])" <<< "$raw_tail" \
    || grep -qE "$bs_flag_re" <<< "$raw_tail"; then
    return 1
  fi
  ticks=${raw_tail//[!\`]/}
  [ "${#ticks}" -lt 2 ] || return 1
  # Extglob operators (rows EV, 2026-12-09) are globs too once an earlier line runs
  # `shopt -s extglob`: `42 -@(R) o/r`, `42 +(-R) o/r`.
  if grep -qE '[][{?*]|[@+!]\(' <<< "$repo_clause"; then
    return 1
  fi
  # EVAL RE-PARSES THE WORDS AFTER IT (rows EV, 2026-12-09). `eval gh pr merge 42 "{-R,o/r}"`:
  # both renderings see a quoted value, the check above sees a blank, and eval then expands the
  # unquoted brace list so gh gets `-R o/r`. The same holds for a quoted `"\\-R"` or `"-?"`. So
  # any `eval` word before the clause refuses. So does an argument appender (`xargs`, `parallel`):
  # `echo -R o/r | xargs gh pr merge 42` hands gh `-R o/r` from stdin, which no rendering sees.
  # And because bash builds the word eval after expansion (rows EV2: `${E:-eval}`, `$'\x65val'`,
  # `e{v,v}al`, `ev${X}al`, `e?al`, `ev\<newline>al`), matching its spelling is not enough: ANY
  # expansion, glob, brace or extglob character, or a line continuation, before the clause
  # refuses too. The text read is everything before the LAST `gh` (a superset of the text before
  # the resolved clause, so this only adds refusals), less trailing blanks and one `$(` or
  # backtick that opens the substitution holding the merge (`x=$(gh pr merge 42)`,
  # `` echo "`gh pr close 7`" `` still resolve). For the word check every backslash, quote and
  # `$` is removed, so `"eval"`, `e\val` and `ev''al` read as eval too. Over-refuses the safe
  # way: `echo eval; gh pr merge 42`, `cd "$D" && gh pr merge 42`, `[ -f x ] && gh pr merge 42`,
  # or a later value that mentions gh. An alias, and a tool outside the list below, are handled
  # by rows WR further down.
  local raw_head="${1%gh*}"
  while [[ "$raw_head" == *[[:space:]] ]]; do raw_head=${raw_head%?}; done
  case "$raw_head" in
    *'$(') raw_head=${raw_head%'$('} ;;
    *'`') raw_head=${raw_head%'`'} ;;
  esac
  # Rows WR2 add a process substitution (`mywrap >(cat) gh ...`: its `)` would end the segment
  # the known-words check reads below) and an empty `()`, a function definition that can
  # redefine gh or an allowed word (`gh() ( mywrap ); gh pr merge 42`).
  # Rows WR3: a here-doc opener (`<<` or `<<-`, not the `<<<` here-string). Its body lines read as
  # commands of their own, so `tr 4 9 <<EOF | sh` + `gh pr merge 42` looked like a merge of 42
  # while sh ran `gh pr merge 92`. Over-refuses a here-doc on any earlier line.
  if grep -qE '[$`{?*[]|[@+!<>]\(|\([[:space:]]*\)|(^|[^<])<<-?[^<]' <<< "$raw_head" \
    || [[ "$raw_head" == *$'\\\n'* ]]; then
    return 1
  fi
  # The word list (rows EV3) also holds commands that join their words and re-parse them in a
  # shell (`watch`, `ssh HOST`) or append found paths (`fd -X`), and matches the LAST path
  # component of any word that ENDS in a listed name, with an optional dotted suffix, so
  # `/usr/bin/xargs`, `./xargs`, `gxargs` and `xargs.real` refuse too.
  # `alias` (rows WR, 2026-12-12) joins the list: the Bash tool runs with expand_aliases on, so
  # `alias w=mywrap` on an earlier line makes a later `w gh ...` run mywrap.
  raw_head=${raw_head//[\\\'\"]/}
  if grep -qE '(^|[^A-Za-z0-9_.-])[A-Za-z0-9_.-]*(eval|xargs|parallel|watch|ssh|fd|fdfind|alias)(\.[A-Za-z0-9_-]*)?([^A-Za-z0-9_./-]|$)' <<< "$raw_head"; then
    return 1
  fi
  # So does anything that rebinds what a later name runs (rows WR2/WR3): `hash -p`, `source` or `.`
  # of a file, a `function` definition, `enable -f` (a loaded builtin named gh), a `trap` (a DEBUG
  # trap runs first), as exact words, and the word PATH in any form (`PATH=`, but also `read PATH`,
  # `printf -v PATH`, `for PATH in`).
  if grep -qE '(^|[^A-Za-z0-9_./-])(hash|source|function|enable|trap|\.)([^A-Za-z0-9_./-]|$)|(^|[^A-Za-z0-9_])PATH([^A-Za-z0-9_]|$)' <<< "$raw_head"; then
    return 1
  fi
  # ONLY KNOWN WORDS BEFORE THE GH (rows WR, 2026-12-12). The list above names the re-parsers and
  # appenders known so far; a tool outside it (`mywrap gh pr merge 42 "{-R,o/r}"`) still resolved.
  # So the simple command holding the resolved gh may start only with assignments and words that
  # hand gh its argv unchanged; any other word refuses. It is read from the word rendering, where a
  # quoted word keeps its letters (`"mywrap"` reads mywrap; cmd_bare would blank it), and cut after
  # the last separator before the clause (substitution bodies are on their own lines there). The
  # cut is `%%` up to the match (linear; see the quadratic-cut solution) plus `tail`/`grep`, not a
  # `##*` cut. Allowed besides the listed words: a redirect glued to its target (`2>c`), and after
  # `timeout` or `nice` their options and numbers (`timeout 30 gh ...`, `nice -n 5 gh ...`).
  # Over-refuses the safe way: `sudo -u bob gh ...`, `timeout -s KILL 5 gh ...`, `2> c gh ...`.
  # Rows WR2: the `&` of `&>`/`>&`/`<&` and the `|` of `>|` belong to a redirect, not a separator,
  # so they are folded away before the cut (`mywrap &>/dev/null gh ...` must still see mywrap);
  # `!` is a separator only as the segment's first word (`mywrap ! gh` passes `!` to mywrap); a
  # redirect must be an all-digit fd (or none) and an operator glued to its target, and a number
  # after timeout/nice must be a number (`9w>x`, `timeout 5 9` run a command named 9w / 9).
  local words_pre words_seg w opts_ok=0 nw=0
  local -a seg_words
  words_pre=${words%%"$words_match"*}
  words_seg=$(printf '%s\n' "$words_pre" | tail -n 1)
  # Folded to the bare operator (rows WR3), not to a placeholder letter: a letter could pass a
  # command named R as a redirect, and a dangling `>& gh` now leaves `>` with no target.
  words_seg=${words_seg//'&>'/>}
  words_seg=${words_seg//'>&'/>}
  words_seg=${words_seg//'<&'/<}
  words_seg=${words_seg//'>|'/>}
  words_seg=$(grep -oE '[^;&|(){}`]*$' <<< "$words_seg")
  read -ra seg_words <<< "$words_seg"
  for w in "${seg_words[@]}"; do
    nw=$((nw + 1))
    if [ "$opts_ok" = 1 ]; then
      case "$w" in -[A-Za-z]|--[a-z]*) continue ;; esac
      # One number only (timeout's duration, nice -n's value): the next word is the command.
      [[ "$w" =~ ^[0-9]+(\.[0-9]+)?[smhd]?$ ]] && { opts_ok=0; continue; }
    fi
    opts_ok=0
    case "$w" in
      timeout|nice) opts_ok=1 ;;
      if|then|else|elif|do|while|until|time|command|builtin|exec|nohup|sudo|env) ;;
      !) [ "$nw" -eq 1 ] || return 1 ;;
      [A-Za-z_]*=*)
        [[ "${w%%=*}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || return 1
        [ "${w%%=*}" != PATH ] || return 1 ;;
      *) [[ "$w" =~ ^[0-9]*(\<\<?\<?|\>\>?|\<\>)[^\<\>]+$ ]] || return 1 ;;
    esac
  done
  printf '%s' "$ref"
}
