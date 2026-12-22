# Harness Residuals — known gaps, frozen

**Ruling (user, 2026-09-22):** guard/hook hardening is **frozen**. The command guards in
`.claude/hooks/` exist to stop an agent from _accidentally_ running an outward-facing command
(the 2026-08-16 OTA incident). They are not, and cannot be, a complete parser of adversarial
shell. Each fix closed one family and review found the next one, so the backlog kept growing.
In September, 35 of 45 archived todos were harness work, and 15 of the 18 open harness todos
had come out of reviewing an earlier harness PR.

So a **constructible** bypass or over-denial in a guard is recorded here, **not** filed as a
todo. Reopen an entry only when it has actually been hit in real use (an accidental command got
through, or real work was blocked). Promote it then by moving its archived todo back into
`todos/`.

Review findings against `.claude/hooks/**` go to this list (see `docs/AI_WORKFLOW.md` →
Review Policy → One review pass per PR).

## Kept open at the freeze (both since shipped)

- Corpus latency: SHIPPED in #1016 (sharded + relevance-gated, 7m48s measured on a hook PR; skipped on others).

- Executor committing after its review (every `/todo` PR reached the merge gate unstamped):
  SHIPPED in #1005 (the executor binds a review record to the PR head) and closed by #1061
  (accepts an advisory record). Todo archived as
  `todos/archive/P2-2026-09-20-todo-executor-commits-after-review-…`.

## Frozen (archived 2026-09-22, full analysis in `todos/archive/<file>`)

### Bypass shapes (constructed, not seen in real use)

| Todo                                                                                      | Gap                                                                                                                      |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| P1-2026-09-12-merge-review-guard-extractor-miss-is-a-silent-allow                         | Unparseable `gh pr merge` spellings are silently allowed by the merge gate                                               |
| P1-2026-09-15-a-root-flag-whose-value-is-a-bare-dash-hides-the-namespace-from-both-guards | A root flag with a bare-dash value hides the namespace from both merge guards                                            |
| P1-2026-09-16-redirect-in-arg-taking-global-value-slot-defeats-both-git-safety-layers     | A parameter expansion in the fd slot defeats the git-safety matcher (shape 2)                                            |
| P2-2026-09-16-brace-list-at-flag-position-reconstructs-a-gated-flag                       | A brace list at flag position rebuilds a gated flag on PR merge                                                          |
| P2-2026-09-13-post-verb-flag-walker-still-enumerates-and-keeps-two-copies-of-the-list     | Post-verb flag walker hand-enumerates gh flags, twice; one real flag missing                                             |
| P3-2026-09-15-brace-range-third-word-verb-unreachable                                     | Brace-range denial never reaches a third-word verb                                                                       |
| P3-2026-09-18-gh-api-endpoint-check-should-key-on-argv-position                           | Endpoint check keys on path shape, not argv position                                                                     |
| P3-2026-09-22-a-later-objection-cannot-retract-an-earlier-clean-record-at-the-same-head   | A later objection from one reviewer cannot retract its earlier clean record                                              |
| P3-2026-09-22-guard-c-passes-the-delivered-text-as-one-argv-string-so-a-1mib-delivery-…   | A delivery above 1 MiB makes guard (c) write no record (fail-closed)                                                     |
| _(no todo — #1436 confirmation review, 2026-10-13)_                                       | PR guard head pick scans the whole command: `echo --head X; gh pr create …` uses X's stamp                               |
| _(no todo — outward-CLI false-alarm work, 2026-10-23)_                                    | FIXED 2026-10-24: a quote inside one heredoc's body threw off the quote scan, hiding a later command                     |
| _(no todo — worktree-contract false-alarm work, 2026-10-24)_                              | After an honored leading `cd <worktree> &&`, a shell function that changes folder hides it                               |
| _(no todo — found 2026-10-24, pre-existing)_                                              | `cp --target-directory=<main>/d x` is not read as a write into main                                                      |
| _(no todo — found 2026-10-24 by the #1552 review, pre-existing)_                          | `git log --output <main>/x` writes into main from any folder; neither layer reads it                                     |
| _(no todo — found 2026-11-01 by verdict-diff (N7), pre-existing)_                         | git-safety's contract check is silent on wrapped or quoted git: `sudo`/`env`/`command` prefix, `{ …; }`, `\git`, `'git'` |

The 2026-10-23 heredoc row, measured: `cmd_bare` (and the renderings built like it) scan a heredoc body
as shell text, so a lone `'` in a body flips its quote state for the rest of the command. Five lines are
enough: `cat <<'X'`, `'`, `X`, `echo 'abc`, `' ; eas update --branch production`. `guard-outward-cli.sh`
allows it (on `HEAD` before that day's change and after it), and bash runs the last line (checked with
`echo` in place of `eas`). Pinned as a KNOWN-WRONG row in `test-guard-outward-cli.sh`. The 2026-10-23
pre-pass declines whenever a command holds any other heredoc, so it neither causes nor widens this.

**Fixed 2026-10-24** (owner ruling: fix it, keep heredoc text visible). A new pass in
`guard-outward-cli.sh`, HEREDOC QUOTE CLOSE, finds each heredoc using `cmd_bare`'s own flat quote model.
When a body leaves a quote open, the pass inserts the matching closing quote just before the terminator.
Body text is unchanged, so cat, data and bash heredoc bodies stay as visible as before. The fix lives
in the guard, not in the four lib scanners, so every rendering reads the same text. Measured against main:

- **Heredoc corpus**, 6,480 rows (3 arithmetic prefixes [none, `echo $((1))`, `: $[1]`] × 8 starts ×
  9 bodies × 3 terminators × 5 after-lines × 0 or 1 extra heredoc): no row went from deny to allow. All
  1,028 rows that went from allow to deny are the bypass shape: a real heredoc whose body leaves a quote
  open, followed by a real command. That is 336 per prefix, plus 20 python heredoc rows under
  `echo $((1))`, where the inert pre-pass declines on `$(` and leaves the body visible.
- **Phantom-`<<` corpus**, 756 rows (14 `<<` contexts × 3 delimiters × 3 quote kinds × 3 finals ×
  2 joins): every row unchanged. The draft failed it. An arithmetic `$((1<<3))` was read as a heredoc,
  and a quoted line that only looked like its terminator caused a false close, so a later command went
  from deny to allow. The pass now skips a `<<` inside `((`…`))` or `$[`…`]` and a `<<` written after a
  word-start `#`. A second draft declined the whole pass on any `((`, and then one unrelated
  `echo $((1))` brought the bypass back. Pre-push review found it, and a test row now pins it.
- **The security review of #1555** found 3 more contexts that corpus lacked: `${x:-<<X}`, `${x/<<X/y}`
  and `a[1<<X]=1`. Each went from deny on main to allow on the PR, and bash ran the last line. The pass
  now also skips a `<<` inside `${…}` or inside an unclosed `[` of the current word. To stop relying on
  a hand-picked context list, a **self-grading corpus** of 1,984 rows (31 `<<` contexts × 2 delimiters ×
  2 quote kinds × 8 terminator shapes × 2 commands) checks each flip against real bash, with the
  outward command swapped for `echo RAN`. Result: 0 rows where main denied, this change allows, and bash
  runs the command. A positive control (the review's row) runs under both bash and zsh. 96 rows did go
  from deny to allow, and in every one neither bash nor zsh 5.9 runs the command. They are real
  heredocs followed by a line whose own quotes close (`' ; eas update … #'`), so the outward text is one
  quoted word, not a command. Main denied them only because of the desync.

The pass keeps its result only when every quote ends up closed. When a close would leave a quote open
to the end, the command stops at that syntax error and nothing after it runs. Main's reading of such a
command (a deny) is kept rather than flipped to allow.

Still not covered: other hooks that use `lib/cmd-detect.sh` (git-safety, merge-review-guard and others)
do not run this pass. The owner's ruling covered the outward-CLI guard only. Also still open, and present
before this change: `cmd_bare` has no comment model, so one `'` inside a `#` comment flips its quote
state. The pass follows `cmd_bare` here on purpose, because its inserted quote must match what
`cmd_bare` thinks is open, so it then misses the heredoc on the next line. Measured: `echo # '`, then
`cat <<'X'` with two `'` lines in its body, `X`, `echo 'abc`, `' ; eas update …` is ALLOW on both main
and this change. Closing it needs a comment model that all the scanners share. The outward-CLI guard
now denies this command (rows `CB`, 2026-11-29) through a comment-blind rendering of its own; `cmd_bare`
and the other hooks still have no comment model.

The 2026-10-24 rows, measured with `git-safety.sh` before and after that day's change. **Leading cd:**
`git-safety.sh` now judges a command's git segments from the folder of one leading `cd <abs> &&`. It
does so only when the text after it holds no cd/pushd/popd/eval/source/exec/builtin/command word,
no `$`, no backtick and no dot command. A 6,500-row generated corpus (cwd × folder spelling × joiner ×
13 second stages × 5 git commands) showed no other DENY→ALLOW. What the text cannot show is a
function from the shell profile that changes folder, such as zoxide's `z`: `cd <wt> && z main &&
git commit` from a main session was DENY and is now ALLOW. From a worktree session it was already
ALLOW. **`--target-directory=`:** `cp --target-directory=<main>/d a` is ALLOW before and after; only
the separate `-t <dir>` spelling is read. Over-denial left in place: the file-tool guard
(`guard-worktree-isolation.sh`) does not share the new `.superpowers/` exemption, so a Write-tool
write there is still denied. All 5 real blocks were shell appends.

**Review fixes for #1552, same day.** The security review measured two DENY→ALLOW cases, both now closed
with test rows. (1) After `cd <missing folder> && …`, anything following `;`, a lone `&`, `||` or a
newline runs in the ORIGINAL folder. A leading cd with any of those separators is now honored only when
its folder exists. A 672-row corpus (7 cd targets × 4 middles × 6 separators × 4 finals, against the
guard before #1552) shows that missing folders now flip only in pure `&&`/`|` chains. (2) `git stash
list --output <main>/x` writes a file, so stash options now come from a closed read-only list. **`git log
--output`:** git writes the file itself, and neither the mutating-git check nor the write-target reader
sees it. `git log --output <main>/p` is ALLOW from a main or worktree cwd, both before and after #1552.
So a `stash list --output` run in a worktree after an honored cd is this same pre-existing class.

**Review fixes for #1553, same day.** The #1553 review measured two cases the list above did not cover.
(1) The Bash tool's shell is zsh, and zsh brace-expands `{-..-}-output` to `--output`. That plain-looking
argument got past the closed list, so a brace in a stash argument is now allowed only as a closing `{N}`
(`stash@{0}`, `@{1}`). This was not a regression: main allowed `--output` outright. (2) A folder that exists but
cannot be entered (`chmod 000`) also fails the cd, so the separator rule now requires `-d` and `-x`. In
a 612-row stash-argument corpus (2 verbs × 17 tokens × 18 second slots, against main), no row went from deny to allow. Every row that went from allow to deny
holds a non-`{N}` brace.

### Over-denial and friction (the guard blocks legitimate work)

| Todo                                                             | Gap                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| P2-2026-09-10-outward-cli-guard-denies-prose-naming-two-pr-verbs | Prose naming two PR verbs is denied                                |
| P2-2026-09-17-out-flag-run-value-slot-swallows-the-command-word  | An incidentally-named gated script denies                          |
| P3-2026-08-16-command-guards-fire-on-heredoc-prose               | Writing _about_ a guarded command in a commit/PR body trips guards |

Workaround for all three: commit messages and PR bodies go through the Write tool + `-F`.

Narrowed 2026-10-23 (owner ruling, `guard-outward-cli.sh` only): help-only clauses
(`railway|eas|gh <subcommand words> --help|-h`) and the body of a quoted heredoc fed to python/node
no longer deny. Of the 10 false alarms from 2026-10-12 to 2026-10-23, those two shapes were 6. The
other 4 were heredoc text written with `cat` or fed to a script as data. They stay denied under the
2026-09-22 ruling, because a heredoc written to a file and run later is an invocation.

Review-stamp writer, recorded from the #1019 review (no todo filed):

- The top severity word as the FIRST word of a prose line, followed by a space or period, still
  records `findings` (`_CRIT_TAG` accepts any non-alphanumeric after the word). The
  NARROWED comment in `review-stamp-writer.sh` lists only `[TAG]`, `**TAG**` and `TAG:`, so it
  describes less than the code counts. The error is deny-only. Workaround: don't open a prose
  line with the word (the dispatch prompt already says not to use it in prose).

### Structural / hygiene

| Todo                                                                 | Gap                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------- |
| P1-2026-09-07-outward-cli-path-wrapper                               | PATH-wrapper defence in depth (design ruled #952; proof only) |
| P3-2026-09-14-site-upd-cb-verbs-still-hand-listed-not-extracted      | Two verb lists hand-listed rather than extracted              |
| P3-2026-09-15-corpus-row-count-prose-drifted-from-an-earlier-pin     | Corpus prose quotes stale row counts                          |
| P3-2026-09-15-git-safety-outcome-clauses-still-hardcode-branch-nouns | Six outcome clauses still hardcode branch nouns               |
| P3-2026-09-20-scope-contract-forbade-the-only-workable-fix           | Scope contracts name files too narrowly                       |

`test-preflight-output.sh`, found 2026-09-23 (no todo filed):

- Its "quiet mode" assertions (`assert_not ... "NPM_NOISE_LINE" ...` and the `✗` marker check)
  never `unset PREFLIGHT_VERBOSE` before invoking the real `scripts/preflight.sh` under test. If
  the _calling_ shell already exports `PREFLIGHT_VERBOSE=1` (e.g. a human or agent streaming
  `preflight.sh --fast --uncommitted` for its own debugging visibility) AND the diff also touches
  `scripts/*.sh`/`.claude/hooks/**`/`.husky/**` (so `run-hook-tests.sh` actually runs), the leaked
  env var flips the nested preflight.sh into verbose mode mid-self-test, producing 2 false FAILs
  ("quiet: npm noise suppressed on success", "fail: shows a failure marker"). Reproduced 3x: fails
  every time under `PREFLIGHT_VERBOSE=1 scripts/preflight.sh --fast --uncommitted` when
  `scripts/preflight.sh` itself is the changed file; passes every time (`bash
.claude/hooks/test-preflight-output.sh` standalone, `bash scripts/run-hook-tests.sh` standalone,
  and `scripts/preflight.sh --fast --uncommitted` with no env override — the documented Step 5a
  invocation and what CI/the real gate always uses). Non-blocking: CI and the documented executor
  invocation never set `PREFLIGHT_VERBOSE`, so this never fires in practice — only when someone
  passes the env var by hand into a diff that also touches hook/script files. Workaround: don't
  pass `PREFLIGHT_VERBOSE=1` to an outer preflight run whose diff also triggers
  `run-hook-tests.sh`; run the hook suite standalone instead (`bash scripts/run-hook-tests.sh`).

`test-inject-patterns.sh`, found 2026-09-24, source PR #1039 review (no todo filed):

- Its routing assertion at ~lines 225-226 (`check "vitest.config.ts → testing rules" ...`)
  asserts pattern-injection routing against the literal fixture `"vitest.config.ts"` and never
  exercises `"vitest.config.mts"`, though the real config file was renamed to `.mts` in #1039
  (Vite native-config-loader migration). `scripts/lib/path-domains.ts`'s `config-file` matcher
  currently matches ANY extension on the basename, so nothing is broken today — but the self-test
  gives no regression coverage if that matcher were ever narrowed to `.ts`-only. Frozen harness →
  residual only, no fix.

`.claude/hooks/checkpoint.sh`, found 2026-09-27 (no todo filed): the Bash trigger uses
`cmd_git_work_discarder_verb`, which inherits the shared `_CMD_POS_PREFIX` grammar and so only
matches a literal `git` in command position. `/usr/bin/git checkout -- .` (the spelling agents
use inside worktrees to bypass RTK) takes **no** checkpoint. The Agent/Task trigger still fires
before any subagent dispatch, which covers the #956 reviewer case. Reopen if a work loss is
traced to an absolute-path git discard.

`.claude/hooks/lib/write-targets.sh --relative`, found 2026-09-27 (no todo filed): known
fail-open / spurious shapes. `cp -t DIR`/`--target-directory` reports the wrong destination,
same as default mode. `rm -- -weird` is missed (no `--` end-of-options handling). `sed -i
--expression=… f.ts` consumes `f.ts` as the script (target missed; only the two-token
`-e`/`--expression VALUE` form is skipped). `xargs rm` is missed (targets come on stdin, not
argv). An unquoted `cd`/`pushd` word anywhere suppresses ALL relative output; a quoted `"cd"`
does not. `npm rm pkg` is a spurious match. `~` and `$VAR` are never expanded — joined to `cwd`
exactly as spelled.

lint-staged stash vs. the shared stash stack, found 2026-09-29 (#1172, no todo filed): an
executor's archive commit recorded its todo at `status: in-progress` although the working tree
held `status: done` at commit time; the code files in the same commit were byte-identical to the
tree. Not root-caused. Suspected mechanism: lint-staged's own stash/restore runs against the git
stash stack that every worktree shares, while other sessions had live entries on it (one was
`wip-quicklogdrawer-red-check-…`). The next commit on that branch corrected the file. Reopen if a
commit is again seen recording content different from the staged tree.

`guard-outward-cli.sh` `gh api` inside a quoted command substitution, found 2026-10-11 (PR #1385
security review, no todo filed): a lone call whose method comes from backticks, a nested `$(`,
or a split verb with an unreadable method -- e.g. ``echo "$(gh api r -X `echo POST`)"`` --
allows; the cut clause loses the marker the unreadable-method check keys on. Before #1385 a
SECOND `gh api` in the same command hid this behind the group refusal; #1385 checks each call
on its own, so 16 two-call rows of a 2380-row generated probe (all in the
`echo "$(<read>) $(<mutation>)"` shape) moved DENY -> ALLOW. No new route: each is beaten by
the single-call spelling main already allowed. Fix shapes if reopened: keep the marker in the
cut clause, or keep the group refusal when an occurrence sits inside a command substitution.

`.claude/hooks/lib/write-targets.sh` unexpanded `$VAR/<file>` write target, found 2026-10-17 (a
`/todo` run, no todo filed -- hook-lib finding): a redirect, `rm`, or `cat >` whose target is a
shell variable spelled in the command text (`rm -f "${TODO_TMP:?}/open-prs.txt"`,
`cat > "$TODO_TMP/scheduler-state.json"`) is emitted as the literal, unexpanded token. The header
already notes `${…}` is unmodeled and that over-split is a false POSITIVE, not a bypass; this
records the cost. `scripts/pg-lab/session-coord.sh` (record/consult) stores and matches that
token as a file path, so two sessions whose commands carry the same `$TODO_TMP/<name>` text are
read as editing ONE file -- even though `/todo` keys `TODO_TMP` by session id precisely so the
real paths differ (#1485). Observed twice in one autonomous run: "Blocked once: another Claude
session is working on this file. Session d8c6c4af … edited $TODO_TMP/open-prs.txt 8 min ago" and
the same for `$TODO_TMP/scheduler-state.json`, each an "ask the user" stop with no user present;
the other session had no `/tmp/todo-d8c6c4af\*`directory, so the retry was taken. Writing the
expanded path literally avoids it. Fix shapes if reopened: drop a target whose first segment
starts with`$` (git-safety.sh already does this for branch names -- "could not resolve a literal
branch name … looks like an unexpanded shell variable"), or expand `$CLAUDE_CODE_SESSION_ID`-keyed
spellings before storing. No new route: the real files were never shared.

`guard-outward-cli.sh` latency on `gh pr merge`, measured 2026-10-25 (#1558, no todo filed):
about 183 ms (median of 5), the slowest Bash PreToolUse hook on that payload. Claude Code runs
matching hooks in parallel, so this one hook sets that call's wall time; the other hooks finish
inside it. On `ls` and `git commit` the slowest hook is 25 ms and 50 ms. Merging the hooks into
one dispatcher would be slower (closed no-go, full table in
`todos/archive/P3-2026-10-23-single-dispatcher-for-bash-hooks.md`). Reopen only if merge calls
feel slow in real use; the lever is this guard's own work on `gh` commands, not the hook count.

### HIT IN REAL USE 2026-10-22 — merge gate allowed an unstamped MCP merge (#1535)

Observed, not constructed; root cause not investigated (harness frozen). Context: the laptop rebooted
mid-session, which cleared `/tmp` (and with it any earlier review record for #1535's head), and Claude Code
resumed under a new session id. A `code-reviewer` confirmation pass was then dispatched at head
`29cfb753b47fbc2abe3cea6a0dbeb0758136fd54` with the AI_WORKFLOW dispatch prompt verbatim and the file list from
`gh pr diff 1535 --name-only` (12 files); it handed back a well-formed report ending `No findings.`. Two hooks
then misbehaved:

- `review-stamp-writer.sh` (SubagentStop, `code-reviewer` matcher) wrote nothing:
  `/tmp/ocrecipes-review-stamps-07d4e12e42b1/29cfb753…/` did not exist afterwards, checked both inside and
  outside the command sandbox, and no `ocrecipes-review-stamps-*` directory existed at all.
- `merge-review-guard.sh` (PreToolUse, `mcp__github__merge_pull_request` matcher) then ALLOWED
  `merge_pull_request` for #1535 (owner/repo given, `expectedHeadSha` = that head); it merged as `400e6762`.

The merge itself was sound (a full review before the reboot and a clean confirmation at the exact head), so
nothing unreviewed landed. Unknown: whether either hook ran at all in the resumed session, and whether the
reboot (missing stamp root) or the hand-back delivery path is the trigger. First check if reopened: dispatch a
reviewer, then `ls` the stamp dir; then pipe a `merge_pull_request` payload for an open, unreviewed PR into the
guard by hand and read its decision.

**Resolved 2026-11-01 (harness diagnosis §2.3, item 8 + N8):** the allow was correct. All of #1535's files
are on the safe-path allowlist (`todo-automerge-guard.sh --paths-only 1535` returns 0), so no record was
needed. The guard said nothing when it exempted the PR, and that silence was misread as a miss. An exempt merge
now prints `merge-review-guard: PR #N needs no review record — …` to both the owner and the agent. The missing
record itself was the SubagentStop race, fixed separately on 10-29.

### HIT IN REAL USE 2026-10-23 — `code-reviewer` hand-backs write no review record; `mobile-reviewer` does (#1541)

Observed, not constructed; root cause not investigated (harness frozen). Three background reviewers were
dispatched at head `c00524a4db3caf5f0f86a16ba15719216b7cbbb2`, each with the AI_WORKFLOW dispatch prompt
verbatim: `mobile-reviewer` over 18 files, and `code-reviewer` over all 27 changed files, twice (the second a
fresh dispatch). All three handed back a well-formed report ending `No findings.`. Only
`/tmp/ocrecipes-review-stamps-07d4e12e42b1/c00524a4…/mobile-reviewer.json` was written (verdict clean,
digest `a310edc52ff5da85`); neither `code-reviewer` run left a file. `merge-review-guard.sh` then correctly
denied `merge_pull_request`: the one record's digest did not cover the PR's 27-file digest `94b7daa172c8abe0`.
The owner merged #1541 on GitHub.

Checked and ruled out, using `jq` on the three transcripts: each has exactly one `SubagentHandback`, none
contains any of the three severity tags, and none has a trailing text wrapper. `.claude/settings.json`'s
SubagentStop matcher includes `code-reviewer`. Differences between the passing and failing reports: the
`code-reviewer` lists include `.github/workflows/ci.yml`, `eslint.config.js` and `test/mocks/…` paths, and
their bodies quote shell commands containing `|` and `2>&1`. Together with the #1535 entry above (also
`code-reviewer`, also no record), this is the second session in a row where the baseline reviewer cannot
produce a merge record. First check if reopened: replay one of these hand-back payloads into
`review-stamp-writer.sh` with tracing on (`bash -x`) against a throwaway stamp root, and see which `exit 0`
it takes.

### HIT IN REAL USE 2026-10-28 — a hand-back with no closing text wrote no review record (#1592)

A `code-reviewer` dispatched in the background against `6993a2fd789ef004bf29ad364d8272dfa3527bfe` delivered a
well-formed report (full REVIEWED-SHA, all 9 changed files, last line `No findings.`) in ONE `SubagentHandback`
and then stopped with NO final text message. `review-stamp-writer.sh` wrote nothing: the stamp dir
`/tmp/ocrecipes-review-stamps-07d4e12e42b1/6993a2fd…/` did not exist after the task-completion notification,
and `merge-review-guard.sh` correctly DENIED the merge. A re-dispatch told to end with the plain text line
`Review complete and handed back; no blocking issues.` after the hand-back stamped `code-reviewer.json`, and
the merge went through (`9bbd3d7c`).

Not measured: why the no-wrapper shape fails. Reading the writer, an empty `last_assistant_message` should
fall to the transcript's last text (none, so empty), then the `NHB == 1` branch should substitute the
hand-back. A replay of that transcript through the writer with `REVIEW_STAMP_ROOT` in the scratchpad was
denied by auto mode, so whether the hook ran, saw a non-empty `last_assistant_message`, or read a transcript
flushed before the hand-back is open. Workaround: every reviewer dispatch asks for that closing text line.

### HIT IN REAL USE 2026-10-29 — three background reviewers in a desktop session wrote no review record (#1614)

The 2026-10-28 shape again, now with the replay that entry could not run. In a Claude desktop (Code tab)
session, `code-reviewer`, `mobile-reviewer` and `server-reviewer` were dispatched in parallel (the app runs
every subagent in the background) against `ad7babedb4fc2c4c99277b4092ab6779cbd867b4`, with the AI_WORKFLOW
prompt verbatim and the 19 files from `gh pr diff 1614 --name-only`. Each delivered one well-formed
`SubagentHandback` (full REVIEWED-SHA, all 19 files, last line `No findings.`) and stopped with no closing
text. No record was written: `/tmp/ocrecipes-review-stamps-07d4e12e42b1/ad7babed…/` did not exist, and
`merge-review-guard.sh` correctly DENIED the merge.

Measured by replaying the server reviewer's real transcript (it ends `TOOL: SubagentHandback`, no text)
through `review-stamp-writer.sh` with `REVIEW_STAMP_ROOT` in the scratchpad, run under bash:

| `last_assistant_message` in the payload                 | records | verdict |
| ------------------------------------------------------- | ------- | ------- |
| `""`                                                    | 1       | clean   |
| key absent                                              | 1       | clean   |
| `Review complete and handed back; no blocking issues.`  | 1       | clean   |
| control: same transcript, `agent_type: general-purpose` | 0       | —       |

So the writer's logic handles the no-closing-text hand-back; the 2026-10-28 "why" is not in its parsing.
What remains is outside the script: the `SubagentStop` hook did not run for these background subagents, or
ran before the transcript held the hand-back. Not measured which. Note the 10-28 workaround (ask for a
closing text line) was not in this dispatch, so it is untested here.

Landed by owner instruction ("Write the records"): the writer was run by hand on each of the three real
transcripts into the real stamp dir; all three came out `verdict: clean`, digest `87e21253048aae4f`, and the
gate then allowed the merge (`471a2e9`). First check if reopened: dispatch one background reviewer in a
desktop session with a hook that only logs (`date >> <scratchpad>/subagentstop.log`) on the same matcher, and
see whether it fires at all.

**Cause found and fixed 2026-10-30 (#1618) for the 10-28 and 10-29 shape; the 10-23 entry is likely the same race but was not re-measured.**
The hook ran EARLY. A temporary logging line in the writer caught a real background `mobile-reviewer` (Claude
Code 2.1.312) with a readable transcript holding 0 hand-backs and `last_assistant_message` null at hook time,
and the hand-back was present 3 s later. The writer now polls for the hand-back for up to 5 s
(`REVIEW_STAMP_HANDBACK_WAIT_SECS`, capped at 8 inside the 10 s hook timeout); cases 78-80 in
`test-review-stamp-writer.sh` pin it.

**REOPENED 2026-11-30, a different shape: reviewers dispatched by a `/todo` executor (a subagent) wrote no
record (#2170, #2173, #2174).** In three of four executor runs that session, every reviewer the executor
dispatched (code-reviewer, mobile-, server-, security-, plus confirmation passes; all ended `No findings.`
with the right REVIEWED-SHA and file list) left `scripts/review-record-status.sh <pr>` at an empty `match=`,
re-checked up to three times. Each executor reported that its Agent calls came back as async background
launches although it passed `run_in_background: false`. The fourth executor's PR (#2169, #2171) was
guard-eligible and needed no record, so it is not a counter-example. In the same session, the same
`code-reviewer` dispatched by the top-level session against the same heads wrote a clean record every
time (#2170 `1f828743…`, #2173 `08286f4f…`, #2174 `18da16b8…`). Not measured: whether the `SubagentStop` hook
fires at all for a subagent's own subagents, or fires with a transcript path the writer cannot read.
Workaround used: the orchestrator re-dispatches one `code-reviewer` on the final head. First check if
picked up: a logging-only `SubagentStop` hook, then one executor that dispatches one reviewer.

**HIT IN REAL USE 2026-12-21, a third shape, cause found and fixed: every ADVISORY review wrote no record
under Claude Code 2.1.354 (#2431 blocked; todo `P1-2026-12-21-review-records-silently-not-written`).** Six
top-level `code-reviewer` runs in a row (four on #2431, two on the todo PR #2432) ended `No blocking
findings.` and wrote nothing, while a clean
review at 14:51 the same day (same version) stamped. All 9 earlier code-reviewer advisory records were written under
versions before 2.1.354 (8 under 2.1.347, 1 under 2.1.353). Measured: a watcher outside the sandbox saw the writer run for under 0.2 s with the hand-back
already in the transcript, so the hook fired and took an early exit. Replays settled it: with
`last_assistant_message` null or a plain wrapper the failing transcript stamps `advisory`; with that field
holding the hand-back body verbatim it writes nothing. 2.1.354 fills the field with the hand-back body,
so `$MSG` carries the contract and guard (c) runs. (An indented body also writes nothing, but through a
different path: with no `REVIEWED-SHA:` at column 0, guard (a)'s objection scan on `$MSG` refuses it.) Guard (c) read EVERY hand-back body as a
possible prior objection, the delivered one included, so the report's own `[WARNING]`/`[SUGGESTION]` lines
vetoed its own record. A clean report has no severity word, which is why clean reviews were unaffected.
Fix: `HB_BODIES` now leaves out the delivered body by normalised value, as `PRIOR_REPORTS` already did;
cases 81-85 in `test-review-stamp-writer.sh` pin it, two of them controls proving an earlier objection
hand-back still refuses. Open, both fail-closed (no record): a later release that rewrites the delivered body while
keeping `REVIEWED-SHA:` at column 0 (a prefix, say) no longer equals the transcript body, so the guard
(c) veto returns; one that indents it is refused by guard (a) instead, and normalising indentation in
the `HB_BODIES` comparison would not help. Not observed: which exact form 2.1.354 sends (verbatim is the
form the fix assumes); a real advisory dispatch on 2.1.354 then wrote its record (#2434, 2026-12-22). First check if reopened: re-run the
replay above against the new shape. Since the follow-up PR, every no-record exit also appends a reason line (except the two that cannot resolve the stamp root) to
`<stamp root>/skipped.log` (time, agent, sha, reason code, transcript name), so start with `tail` on it.

### Constructed 2026-11-01 — the real-platform scope check misreads a git-quoted path (#1678, review)

`scripts/harness/platform-scope.sh` (read by `merge-review-guard.sh`'s platform check and by
`todo-automerge-guard.sh`) takes the file path from `diff --git a/<old> b/<new>` by field. Git quotes
a path with spaces or non-ASCII bytes (`diff --git "a/client/a b.ts" "b/client/a b.ts"`), the fields
split inside the quotes, and an upload change in such a file reads as not in scope (reviewer measured
rc 1). No such path exists under `client/`, `patches/`, `plugins/` or `modules/` today. First check if
reopened: read the path from the `+++ b/…` line (or `git diff --no-prefix -z`) instead of the header.

### HIT IN REAL USE 2026-11-04 — auto mode gives "no verdict" on every hook-rewritten call, so each short-form review dispatch costs two calls and one executor stopped (#1738–#1746)

Observed in one auto-mode session (`/todo` run plus PR review). The review-dispatch mod
(`.claude/mods/review-dispatch/hooks/register.ts`, ~line 298) expands a one-line `REVIEW-DISPATCH …`
prompt into the full AI_WORKFLOW contract. It does this by returning a changed input
(`{ ...e, prompt: decision.prompt }`). The auto-mode classifier then refuses the call with "a hook changed
this call's input after auto mode reviewed it, so the review does not cover what would run". The refusal
quotes the expanded input and asks for it to be reissued, exactly, in a response of its own. A reissue of
the full prompt passes, because the mod returns an unchanged input (`e`) when the prompt already equals its
expansion.

What it hit:

- All 10 short-form reviewer dispatches in the session were refused, then accepted on the exact reissue
  (10/10): #1738 ×2, the storage split, #1743's confirmation, 4 parallel domain reviewers (#1741, #1743,
  #1744, #1745), #1746 ×2. Each refusal carries the ~8 KB expanded prompt, so every dispatch costs two
  calls and the prompt twice.
- "Put nothing else in that response" turns a parallel batch into a second all-reissue turn. The 4 domain
  reviewers needed two turns.
- **One `/todo` executor stopped** (storage split, #1744). Its `code-reviewer` dispatch was refused. It
  retried with its own short form, not the quoted expansion, was refused again, and stopped before pushing,
  as the error tells it to. The orchestrator then ran the review and resumed it. A later executor, told in
  its dispatch prompt to reissue the quoted input, got through (#1743).
- The same family hit Bash calls that the RTK hook rewrites (a plain read or filter rewritten to its `rtk`
  form): "no verdict", and once a second, untouched call in the same response was voided with "another call
  in this response was changed by a hook". The exact reissue passed each time.
- Prose in a Bash heredoc also tripped `guard-outward-cli` ("verb is not literal text") while this entry was
  being written. The text was appended with the Edit tool instead.

Not the cause: the classifier never judged a call unsafe. Every refusal was the "no verdict" kind, and no
review was skipped.

**Option 1 SHIPPED 2026-11-04 (owner: "Option 1").** `todo-executor.md` Step 6 item 3 (the review dispatch)
and Step 10 item 7b (the confirmation dispatch) now say to reissue the quoted input and never stop on this
refusal. Not yet verified in a fresh `/todo` run: agent files load on
session start. Options 2 and 3 stay open.

**Option 2 SHIPPED 2026-11-04 (owner: "option 2").** The mod no longer changes the call. A
`REVIEW-DISPATCH` line is refused with the filled contract between `----- BEGIN PROMPT -----` and
`----- END PROMPT -----` lines, and the caller reissues that text as the whole prompt. The reissue goes on
as it came (`next(e)`), so auto mode has nothing to refuse, and Option 1's executor wording was replaced by
the reissue rule. A refused line records no baseline; the reissued full prompt does. A full prompt carrying
the uncommitted sentence keeps the `mode=uncommitted` baseline exemption. Measured: 13/13 mod tests; a
headless `claude -p` probe with only this mod loaded received the 9,911-character expansion and wrote it
back byte-identical. Cost: every short-form dispatch now takes two calls in every session, auto mode or not,
because the mod cannot see the permission mode. Before, that was only in auto mode. Not yet seen in a fresh
`/todo` run: mods and agent files load at session start. Option 3 stays open.

First check if reopened (pick one):

1. One line in `.claude/agents/todo-executor.md` Step 6: "If the dispatch is refused with 'a hook changed
   this call's input', reissue the Agent call with exactly the quoted input." No CI time; fixes the stopped
   executor.
2. Have the mod DENY with the expanded prompt in the reason instead of rewriting. The agent sends the full
   prompt once, so the classifier reviews what actually runs. Still one wasted call, but no "no verdict" and
   no executor stop.
3. An auto-mode allow rule for `Agent` calls to the roster reviewers (read-only agents). This needs the
   owner's settings change, not a repo edit.

### Constructed 2026-11-10 — the pg-lab distill gate's email allowlist names the developer's address (privacy audit 2026-11-10, L9)

`scripts/pg-lab/distill-gate.py` (`EMAIL_ALLOWLIST`) and its test `.claude/hooks/test-pg-lab-distill.sh`
carry the developer's personal address in a tracked file of a public repo. It is a working allowlist
entry, not a fixture: the gate lets that address through in distilled transcripts, and the test asserts
it. The three test fixtures that used the address now use `example.com`; these two were left alone
because changing the entry changes gate verdicts.

If reopened: read the address from git config (`user.email`) at run time instead of pinning it, and have
the test set it. The address also stays in git history either way.

### HIT IN REAL USE 2026-11-16 — one new solution title broke the inject hook's first-touch byte budget for `server/routes/**` (#1896)

`.claude/hooks/test-inject-patterns.sh` requires a first touch of `server/routes/recipes.ts` to fit
inline under the hook's `THRESHOLD` (9000 B) with no `TRUNCATED` marker. A new solution with
`applies_to: ["server/routes/**/*.ts"]` and a 150-character title made that injection truncate, and the
"Lint · Types · Patterns" job failed on a docs-only PR. Shortening the title to 88 characters passed
at 8984 B, so the headroom on that path is under 20 bytes: the next solution that routes to
`security`, `api` or `architecture` and applies to `server/routes/**` can fail the same test with any
title of ordinary length. `client/components/**` has about 200 bytes left (8795 B).

The local gates do not catch it: `preflight:fast` does not run the hook self-tests for a `docs/`
change, and `check-solution-frontmatter` does not look at title length.

If reopened: cap the title length the hook prints per solution line (or the number of solution lines
per domain), so the payload size no longer depends on how long a new title is; and run
`test-inject-patterns.sh` in the pre-push gate when `docs/solutions/**` changes.

Hit again 2026-11-19 (#1933): a 184-character title put the same path at 9032 B; shortened to 129
characters it passes at 8976 B (24 bytes of headroom).

### Constructed 2026-11-17 — the todo-verifier record is enforced at the auto-merge guard, not at the merge hook (verifier Phase 2)

`scripts/todo-automerge-guard.sh` now HOLDs a low todo PR without a passing `todo-verifier` record
(written by `.claude/hooks/todo-verifier-record-writer.sh` from the verifier's own reply). Three gaps
are left open on purpose:

1. **The arming is still the executor's.** `merge-review-guard.sh` stage 1 runs the full guard on a
   `todo/*` branch, but when that HOLDs, stage 2 (`--paths-only`) still exempts a PR whose files are
   all on the allowlist. So an executor that ignores the guard's exit code and runs
   `gh pr merge --auto` gets through. The same is true today of a priority or keyword HOLD. What
   Phase 2 changed is where the verdict comes from (the hook's record, not the executor's relay),
   not who arms the merge. If reopened: in stage 1, deny an `--auto` merge of a `todo/*` branch
   whose full guard returns 1.
2. **Commits after the verified one are not re-verified.** The verifier runs at executor Step 6;
   Steps 7–9 can commit review fixes, the archive ticks and codify docs. The newest commit with a
   record governs, and `verifier-record-status.sh` prints how many commits came after it
   (`later_commits=`). Of the last 20 merged `todo/*` PRs, 9 had more than one commit and at least 5
   had a code fix after the first, so holding on any later commit would have held about a quarter
   or more of them.
3. **The record is an unprotected file** under the review-stamp directory, like the reviewers'
   records (review-stamp-writer.sh header): a fabricated record passes. It closes the honest
   failure (a verifier that never ran, or a misread verdict), not a deliberate forgery.

### HIT IN REAL USE 2026-11-16 — the advisory Mutation-on-diff check cannot mutate a module whose co-located test needs Postgres, and a green run can leave a module out (#1892, #1895, #1897)

Found 2026-11-19 while reading the runs for the coach grocery and pantry card PRs. The check is
advisory, so nothing was blocked; what it cost is that `server/services/write-cards/grocery.ts` and
`pantry.ts` were never mutated in CI across three PRs that changed them.

1. **A module whose co-located test opens a real database transaction gets no score.**
   `mutation-on-diff.yml` has no Postgres service on purpose (its own comment: a set `DATABASE_URL`
   is enough to import `server/db.ts`, and a test that does query "fails fast with ECONNREFUSED").
   For such a module Stryker's initial test run fails (`connect ECONNREFUSED ::1:5432`), the row
   reads `⚠️ explore exited 1`, and the job goes red as a harness failure. Runs `43960275874`
   (#1892, `grocery.ts`) and `43978622572` (#1897, `grocery.ts` and `pantry.ts`). The red job reads
   like "mutants survived" unless the summary table is opened.
2. **A green run does not mean every changed module ran.** Selection is alphabetical and stops at
   `MAX_FILES = 6`. On #1895 (run `43974398073`) six `client/lib` and `server/services/*.ts` modules
   filled the cap; `write-cards/grocery.ts`, `index.ts`, `pantry.ts`, `tool-args.ts` and
   `shared/lib/coach-write-card-math.ts` are listed under "Over the cap, not run", and the job was
   green.

Not changed here. The two files were mutated locally instead, where Postgres exists
(`npm run mutation:explore -- <module> <test>`, about a minute each). If reopened: give the job a
Postgres service, or select DB-backed tests out with their own summary note instead of a red row;
and order the cap by something other than path so one directory is not always the one left out.

### HIT IN REAL USE 2026-11-22 — merge-review-guard cannot merge a PR over 20,000 diff lines, from any session (#1974)

`.claude/hooks/merge-review-guard.sh` reads the whole PR diff with `gh pr diff <n>` for the
real-platform check, before either stage can allow. GitHub refuses a diff over 20,000 lines
(`HTTP 406: Sorry, the diff exceeded the maximum number of lines (20000)`, `PullRequest.diff
too_large`), so the guard denies fail-closed. #1974 (tracking ~150k lines of plan docs) was
reviewed and green on all 16 checks and still could not be merged by the agent. The only bypass,
`SKIP_MERGE_REVIEW=1`, has to be set in the shell that launched Claude Code, so the owner merged
it in the browser. `gh pr diff --name-only` fails the same way, so the review-stamp digest path
may hit it too.

Not changed here. If reopened: feed `platform-scope.sh` a diff assembled locally
(`git diff origin/<base>...<head sha>` after a fetch) or a per-file list from
`GET /pulls/<n>/files` (paginated, 3,000-file cap) when `gh pr diff` returns `too_large`, and keep
denying on any other gh error.

**FIXED 2026-11-22 (branch `fix/merge-guard-large-diff`).** `pr_diff` in the guard falls back to a
local `git diff base...head` on `PullRequest.diff too_large` only, for both the platform check and
the digest. It fetches `refs/pull/<n>/head` plus the base branch into `refs/merge-review-guard/`
(deleted after use), refuses unless the fetched head is the PR's head sha, and pins diff
prefixes/colour/ext-diff/textconv against user config, plus `--text` so a `-diff`/`binary`
attribute cannot collapse a file to "Binary files … differ" and hide its upload lines (security
review, row L6). The per-file API was not used: its `patch`
fields are truncated on large files, which would let an upload line slip past platform-scope.sh.
Rows L1-L6 in `test-merge-review-guard.sh`; checked live against #1974 (allow, no refs left).

**FIXED 2026-11-24, reviewer side.** The review-dispatch mod's `pr=<n>` form and
`scripts/review-record-status.sh` read the file list with `gh pr diff --name-only`, which failed
the same way on a too-large PR. On the `too_large` answer only:

- the mod lists the worktree's files against `base=` (`git diff --name-only <base>...HEAD`), which
  every `pr=` directive also carries;
- the script reads the names from `GET /pulls/<n>/files` (paged). Names have no line cap and the
  truncated `patch` fields do not matter for a name list. A list of 3,000 files (GitHub's cap) is
  not trusted and exits 3.

Any other `gh` failure still refuses the dispatch or exits 3. Checked live: for #1974 the
script's digest equals the one from the guard's local diff (`2f3371bd5006d6cb`, 123 files).
If the REST list and the guard's local diff ever name a rename differently, the digests differ and
`match=` is empty, which sends the caller to a fresh review.

### Review-record digest sorts the file list in the caller's locale (constructed 2026-11-23, not hit by the guard)

`.claude/hooks/review-stamp-writer.sh` and `.claude/hooks/merge-review-guard.sh` both hash the
changed-file list after a bare `sort -u`, so the digest depends on `LC_COLLATE`. Measured on this
machine: `printf 'b\nB\na\n_x\n' | sort -u` gives `_x a b B` under `en_CA.UTF-8` and
`B _x a b` under `LC_ALL=C`. A list with mixed-case names or names starting with `_` or `.`
therefore hashes to two different values.

The writer and the guard have so far run in the same shell environment, so their digests agree and
no merge was denied. Where it did bite: a by-hand recompute of the digest with `LC_ALL=C sort`
while checking the records for #1988–#1990 did not match the stored value, and looked like a
scope mismatch. If the two hooks ever ran under different locales (a remote session, a CI
shell), every gated merge would deny. That is fail-closed: it cannot let an unreviewed file
through.

**FIXED 2026-11-24.** `LC_ALL=C` is on the `sort` in the writer, the guard and
`scripts/review-record-status.sh`, changed together. To recompute by hand:
`… | sed '/^$/d' | LC_ALL=C sort -u | shasum | cut -c1-16`. Each suite has a row that runs the hook
with a stand-in `sort` that reverses its output unless `LC_ALL=C` is set, because CI and the cloud
container have only C locales installed and cannot reproduce a real collation difference.

One-time cost: a record written before this change, under a non-C locale, for a file list that
sorts differently in byte order (mixed case, or a name starting with `_` or `.` beside lower-case
ones), no longer matches. The guard then denies and asks for a re-review of that head.

### HIT IN REAL USE 2026-11-23 — merge-review-guard cannot read any PR from a Claude Code cloud session (#1985)

`.claude/hooks/merge-review-guard.sh` read the PR's head and base with `gh pr view <n> --json …`.
`gh pr view` goes through GraphQL, and a cloud session is refused it
(`HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API`), so the
guard denied every merge fail-closed as "could not read PR". #1985 was reviewed on its final head
and green on all checks, the owner had said "merge them", and the agent still could not merge it;
the owner merged in the browser. REST (`gh api repos/{owner}/{repo}/…`) and `gh pr diff` both
answer from a cloud session (measured the same day).

**FIXED 2026-11-23 (branch `claude/kind-babbage-8av10x`).** The three `gh pr view` reads on the
merge path retry once over the REST PR resource (`gh api repos/{owner}/{repo}/pulls/<n>`): head
ref, head sha and base ref, and the PR body for the platform check, in the guard; the declared
changed-file count (`.changed_files`) in `scripts/todo-automerge-guard.sh`. Same PR, same
repository (the placeholders resolve from cwd as `gh pr view` does); both routes failing still
denies. Rows G1-G7 in `test-merge-review-guard.sh` and three cases in
`scripts/__tests__/todo-automerge-guard.test.ts`; checked live from a cloud session against #1986
(the guard reads the PR and reaches a verdict).

FIXED 2026-11-24, the four other callers, none of them on the merge path: `pr-verify.sh` (its
"could not verify PR state" warning fired after every PR creation and merge in a cloud session),
`git-safety.sh`'s merged-PR lookup before a branch deletion (every deletion read as "FAILED (gh
unavailable/network)"), `scripts/review-record-status.sh` and `scripts/verify-branch-merged.sh`.
Each still tries `gh pr view --json` first and, when that fails, retries through one shared helper,
`.claude/hooks/lib/gh-pr-rest.sh`, which reads the REST API and answers in `gh pr view`'s field
names and states. The helper keeps "no PR" (rc 1) apart from "could not look" (rc 2), so no caller's
fail-closed path changed. Tests: `test-gh-pr-rest.sh` and new cloud rows in each caller's suite.

FIXED 2026-11-24: the helper read only the first 100 PRs GitHub lists for a branch name, so a
branch with more PRs than that could miss its open PR and answer with a closed one. It now reads
every page (`gh api --paginate`) when the first page is full, after the head-filter check has passed on
that first page.

FIXED 2026-11-24: a PR whose head lives in a fork was never matched by branch name (the lookup
asked for this repository's owner and rejected a row from another repository), so it read as "no
PR" or "could not look". The helper now treats forks as `gh pr view` does. `<owner>:<branch>` asks
for that owner's branch and accepts only a row whose head is theirs. With no ref (the current
branch), a "no PR" answer from this repository is followed by one more lookup under the owner of
the branch's push remote (`branch.<name>.pushRemote`, `remote.pushDefault`, `branch.<name>.remote`),
only when that remote is on gh's host, and only a PR whose head is that remote's repository
counts. Narrower than gh: no fallback to `origin`, and a remote given as a bare URL is not followed.
A bare branch name stays this repository's branch, so a fork's PR under the same name is still
never an answer to it. Rows 7e and 7f in `test-gh-pr-rest.sh`.

Still open, by design: callers that pass a bare branch name (`git-safety.sh` before a branch
deletion, `scripts/verify-branch-merged.sh`) do not find a fork's PR, the same as `gh pr view
<branch>`. Guessing the fork from local config there could report another branch's merged PR as
this one's. This repository takes no fork PRs.

FIXED 2026-11-24: `merge-review-guard.sh` and `scripts/todo-automerge-guard.sh` kept their own
inline REST retry from #1987. Both now retry through the helper, which also returns
`headRefName`, `baseRefName`, `body` and `changedFiles` (the count is null for a branch ref, since
GitHub's PR list omits it; both callers ask by number). No verdict changes: a helper that cannot
be sourced is the same deny as both routes failing (row G8 in `test-merge-review-guard.sh`).
FIXED 2026-11-24 (found by that review, older than the change): the hook sourced its `lib/` files
at top level, so a lib file that is present but calls `exit 0` ended the hook with no decision,
which is an allow. All four sourcing sites shared this (`fastpath-filter.sh`, `cmd-detect.sh`,
`review-stamp-path.sh`, `gh-pr-rest.sh`). `merge-review-guard.sh` now tries each lib in a
subshell first (`lib_loads`). A lib that exits, prints to stdout while being sourced (a stray line
in front of the decision JSON) or leaves a shell option changed (`set -e` ends the hook at the
first non-zero command, rc 1) is treated like a missing one, which each site already turned into
a deny (or, for the fast-path filter, into "no filter, read the command"). Rows H1-H7 in
`test-merge-review-guard.sh`; all but the H1 control were allows, or unreadable output, before.
Cost: about 1 ms per Bash call (one fork).
Open, same shape, not fixed here:
(1) FIXED 2026-11-24: a lib FUNCTION that calls `exit` when it is called directly in the hook's
shell ended the hook (one called inside `$(...)` cannot). The two direct calls
(`cmd_fastpath_has`, `cmd_gh_pr_has_merge`) now run inside `$(...)` and report their rc as text,
so "did not return" reads as "could not tell". Under that, an EXIT/TERM/INT/HUP trap
(`no_decision`) denies whenever the hook's shell ends without `deny()`, `exempt()` or `allow()`
having run; this also covers a lib that exits only outside a subshell, a lib that shadows a
builtin with an exiting function, and errexit deaths. Rows I1-I4 in
`test-merge-review-guard.sh`. Cost: one more fork per Bash call (about 1 ms).
Found by the security review of that change and fixed with it: `deny()` marked the decision before
`jq` had printed anything, so a `jq` failure inside `deny()` was a silent allow (measured: a
140 KB findings entry makes `jq --arg` fail with E2BIG; a lib that shadows `jq`). `deny()` now
builds the JSON first, cuts the reason at 8000 characters, and leaves the net to answer when the
build fails. The trap also takes PIPE, ALRM, USR1, USR2, QUIT and ABRT. Rows I5-I7.
Still open here: a lib that replaces the trap (`trap ... EXIT`), sets `DECIDED` itself, or closes
fd 9 (the saved stdout the trap writes to); a lib function that PRINTS to stdout when called
directly (none is called directly today); SIGKILL, which nothing can handle; and the exit BEFORE
the trap when `jq` is on PATH but cannot read `tool_name` (line 70: an environment fault, and it
could fall through to the raw-envelope grep the no-`jq` arm uses). `review-stamp-writer.sh` does
not cap the length of an `unresolved` entry. Not tested on bash 3.2 (macOS).
(2) CLOSED 2026-11-25 for the four hooks it named: `git-safety.sh`, `guard-outward-cli.sh`,
`branch-preflight.sh` and `pr-preflight-guard.sh` each probe their libs and answer when their
shell ends undecided. What each one still leaves open is listed under its name below.
`pr-preflight-guard.sh` FIXED 2026-11-25 (rows ND0-ND4 in `test-pr-preflight-guard.sh`).
Measured before the change, a PR was created with NO pass-stamp, by `gh pr create` and by the
MCP tool, when: `lib/fastpath-filter.sh`, `lib/cmd-detect.sh` or
`scripts/lib/preflight-stamp-path.sh` exits when sourced, or prints when sourced (its text
landed ahead of the deny JSON); `cmd_fastpath_has`, `cmd_is_gh_pr_create` or
`preflight_stamp_has` exits when called (all three ran in the hook's own shell, and a
`preflight_stamp_has` that exits 0 read as "stamped"); a lib shadows `jq`, `declare` or `git`;
a signal arrives mid-run; the deny's `jq` cannot print. Now: the fast-path lib is sourced and
called inside one `$(...)`; the other three libs are probed before they are sourced and
sourced with stdout discarded; the three functions answer by rc as text from inside `$(...)`
(empty is "could not tell": a PR-create is assumed, a stamp is not); a stamp lib that cannot
be loaded leaves no stamp, so the PR is denied even with a fresh one; the deny builds first
and prints a static deny when `jq` fails; and an EXIT/signal trap denies when the shell ends
undecided on the MCP create or on a Bash command that holds `gh`, `pr`, `create` in that
order once quotes are removed. Cost: about 1 ms more per Bash call.
Found by the security review of that change, on `main` too, fixed with it (rows ND1b): the
PR-create matcher renders the command through `cmd_words_deep`, and with that helper broken
it answered a clean "not a PR-create" for everything, so an unstamped `gh pr create` was
allowed; its "no" is now believed only after it has said yes to a known PR-create in the same
subshell. That known call is shaped like a real one (second line, a global flag, flags after
the verb), which also catches three partly broken matchers that were measured; a matcher
broken in a way that string does not exercise still answers a wrong "no". A lib that changes the working directory (`cd /`) made the hook's "not a git
repository" exit an allow; the probes compare `$PWD` too. A command that cannot be read is
decided by the trap's text test over the raw envelope, not allowed outright.
Still open in `pr-preflight-guard.sh`: the same list as for `git-safety.sh` below (a lib that replaces the
trap, sets `DECIDED`, assigns a variable the hook reads, redefines a `_pp_` function, defines
`builtin`, or closes fd 9; SIGKILL and the stop and real-time signals); the two exits before
the trap (`SKIP_PR_PREFLIGHT`, and `jq` unable to read the envelope: with `jq` missing from
PATH the hook allows everything, on `main` too); a call made outside a git repository is
allowed (as before); the verdict-diff registry and drift checks keep their own fail-open arms
(no `origin/main`, a failed fetch); a PR-create spelled so that the text test misses it
(`gh` reached through a variable or a wrapper) is not denied by the trap; a signal during the
`tool_name` read, before the trap is installed; and a command that keeps the matcher past the
10 s hook timeout (measured, on `main` too: 45 KB with two `$(...)` per line 11.8 s, a 1 MB
body 33.5 s; a SIGTERM to the hook alone is answered only when the matcher returns). Also on
`main`, outside this change: the head pick falls back to the cwd HEAD for a quoted
`--head "other"`, a glued `-Hother`, an unresolvable name or two `--head` flags, so a stamp
for the cwd branch then allows a PR for another head; and on a healthy install the matcher
does not see `gh` reached through a path or a wrapper (`/usr/bin/gh pr create`,
`sudo`/`time`/`xargs gh pr create`, `bash -c "gh pr create"`, `eval`), nor a flag between `pr`
and `create`, nor a create after `if ...; then`. Not tested on bash 3.2 (macOS).
`branch-preflight.sh` FIXED 2026-11-24 (rows ND0-ND5 in `test-branch-preflight.sh`). Measured
before the change, a `git commit` on a detached HEAD was allowed in silence when:
`lib/fastpath-filter.sh` or `lib/cmd-detect.sh` exits when sourced; `cmd_fastpath_has` or
`cmd_is_git_commit` exits when called (both ran in the hook's own shell); a lib shadows `jq`,
`declare`, `git` or `printf`; a signal arrives mid-run; the final `jq` cannot print. Now: the
fast-path lib is sourced and called inside one `$(...)` and only a clean "1" leaves early;
`cmd-detect.sh` is probed before it is sourced; `cmd_is_git_commit` and
`cmd_is_git_branch_create` are called inside `$(...)`, and an answer that is neither 0 nor 1
takes the same fail-closed regex fallback as a missing lib (for the commit check) or skips the
check (for the branch-behind-upstream check, which is hygiene and always failed open without
the lib); the deny builds first; and an EXIT/signal trap denies when the shell ends undecided
on a command the fallback commit regexes match. Its one `printf | cmd_words | grep -q`
condition now reads a here-string (under `pipefail` a 141 there read as "no repo redirect",
which only added denies). Cost: about 2 ms more per Bash call, about 7 ms more on a commit,
checkout or switch.
Found by the security review of that change and fixed with it (rows ND6-ND9): the degraded
paths decide by TEXT, and the two fallback regexes model only the `-c k=v` global, so with the
lib broken or a signal mid-run a detached-HEAD commit spelled `git --no-pager commit`,
`git -p commit`, `2>/dev/null git commit`, `"git" commit`, `git comm""it` or
`A="b c" git commit` was still allowed. The fallback and the trap now share one wider test
(quotes removed; `git`, option words, `commit`). A deny whose reason `jq` cannot render is
printed as a static deny by the deny function itself, never handed back to the text test. A
broken `cmd_git_repo_dir` (rc 127) allowed a plain detached-HEAD commit, on `main` too: only a
clean rc 1 now means "cannot place". The real source of `cmd-detect.sh` discards stdout, since
a lib that prints when sourced put its text ahead of the deny JSON. The hook's deny and allow
functions carry a `_bp_` prefix, so a lib that defines `deny` or `allow` does not replace them.
Still open in `branch-preflight.sh`: the same list as for `git-safety.sh` below (a lib that
replaces the trap, sets `DECIDED`, assigns a variable the hook reads, redefines a `_bp_`
function, defines `builtin`, or closes fd 9; SIGKILL and the real-time and stop signals); the
four exits before the trap (`SKIP_BRANCH_PREFLIGHT`, and `jq` unable to read the envelope:
with `jq` missing from PATH the hook allows everything, on `main` too); a
`cmd_git_repo_dir` that fails with exactly rc 1, or prints a wrong folder, still reads as
"cannot place" and the commit is not judged; on the degraded paths the wide text test still
misses a global whose value holds a space (`git -c "a=b c" commit`), and it matches `-C <dir>`
without FOLLOWING it: those paths read the HEAD of the hook's own folder, so with the lib
unusable `git -C <detached repo> commit` from a folder on a named branch is allowed, and the
mirror case is a false deny (on `main` too); the same test over-matches, which costs false
denies on a detached HEAD while the lib is broken (`echo "git commit"`,
`git --no-pager log -1 commit`); the trap speaks only for the commit check; and a command that keeps the matcher past the 10 s hook timeout (measured,
on `main` too: 45 KB with two `$(...)` per line takes 13.7 s, 200 KB of command lines before
the commit 14.6 s, a 1 MB single line 39 s; a SIGTERM then gets the trap's deny, a SIGKILL
nothing). Also on `main`, outside this change: on a healthy install the precise matcher does
not see `git` reached through a path or a wrapper (`/usr/bin/git commit`, `sudo`/`time`/
`timeout 5`/`xargs git commit`, `command -p git commit`, `bash -c "git commit"`,
`eval "git commit"`), nor a commit after `if ...; then` or `do`. Not tested on bash 3.2
(macOS).
`guard-outward-cli.sh` FIXED 2026-11-24 (rows ND1-ND6 in `test-guard-outward-cli.sh`).
Measured before the change, `eas update --branch production` was allowed in silence when:
`lib/fastpath-filter.sh` or `lib/cmd-detect.sh` exits when sourced (both were sourced in the
hook's shell with no probe); `cmd_fastpath_has` exits when called; a lib shadows `jq`,
`declare` or `shopt` with a function that exits; a signal arrives mid-run (rc 143, no output);
`deny()` cannot print. Now: `fastpath-filter.sh` is sourced and `cmd_fastpath_has` called
inside one `$(...)`, and only a clean "1" takes the fast way out; `cmd-detect.sh` is probed
before it is sourced (exit, changed shell options, a shadowing function: the existing
"unsourceable" fallback); `deny()` builds first and cuts the reason at 8000 characters; and
an EXIT/signal trap answers when the shell ends undecided. The trap denies only when the
command passes the crude smell test the hook already uses on its degraded paths, so a broken
hook does not block ordinary commands. Cost: one fork, about 1-2 ms per Bash call.
Found by the security review of that change, both on `main` too, both fixed with it (rows
ND3b, ND5b): (a) a lib function named `wc` made the occurrence counters read an empty count
as 0, and a PR merge and a REST merge reached the final allow; `wc` and `tail` joined the
names a lib may not shadow. Only that route is closed: with `wc` MISSING from the hook's
`PATH`, or printing nothing, both merges are still allowed (`_out_max_count` reads the broken
count as `${n:-0}`, so the occurrence count is 0 and the family's block is skipped).
(b) LARGE commands: the piped-grep bypass of `git-safety.sh` does not exist here (100 KB
tails after an OTA update, a PR merge and a REST merge all denied on `main`; the conditions
already read here-strings, and the nine `printf | grep -q` conditions left were converted),
but the quote-aware renderings are quadratic: 200 KB takes 3.7 s, 400 KB 13.7 s, 480 KB
19.9 s, against the hook's timeout, so above about 450 KB the hook was killed before it
answered. A command over 200000 characters that holds a fast-path needle now denies at once
(300000 until 2026-11-25, chosen against a 15 s timeout; `guard-outward-cli.sh` has had 10 s
in `.claude/settings.json` since it was registered, and 294 KB took 6.9 s).
Still open in `guard-outward-cli.sh`: the same list as for `git-safety.sh` below (a lib that
replaces the trap, sets `DECIDED`, assigns a variable the hook reads such as `CMD` or `PATH`,
redefines a function defined before the libs are sourced, defines `builtin`, or closes fd 9;
SIGKILL, the fault signals, which print the deny but leave rc 132-139, the real-time and stop
signals); the ambient `ALLOW_OUTWARD_CLI` exit, the no-`jq` arm and the read of stdin run
before the trap. FIXED 2026-11-25 (rows `ND5c` in `test-guard-outward-cli.sh`): a command
dense in `$(...)` or backtick substitutions outran the timeout well under the size cap,
because `cmd_words_deep` and `cmd_bare_deep` in `lib/cmd-detect.sh` started one awk per
substitution body (about 2.6 ms each): an outward command followed by 2000 lines of two
substitutions (79 KB) took 10.7 s, 4000 lines about 20 s. Each now renders every body in one
awk run (`_cmd_words_awk 1`, `_cmd_bare_awk 1`), byte-identical to the per-body loop over 3000
random commands: 0.6 s and 1.8 s, and 5.8 s just under the cap, the same as plain text of that
size. The same functions serve `branch-preflight.sh` and `pr-preflight-guard.sh` (10 s each):
2000 such lines after `git commit` took 8.9 s in the first and now 0.4 s, after `gh pr create`
9.0 s in the second and now 0.3 s. Found by the security review of that change and fixed with it (rows `ND5d`), on `main` too: a
command of many short lines. Every awk that reads the whole command appends to its buffer once
per line, so the cost grows with the square of the line count: 199000 newlines before a hidden
OTA update took 13.6 s under the character cap. Above 20000 lines the hook now denies at once
(just under both caps, 19990 lines of 9 characters took 5.3 s; 50000 lines would have
taken 8.0 s). Still open: the renderings stay quadratic, so a command just under both caps takes up to
about 7 s on a quiet machine (the slowest shape measured is a heredoc of 19990 lines of
`$a$a$a$a$`: 7.2 s, and 8.4 s with four busy loops on a 4-core machine) and could still pass
the timeout on a very busy one; most of that is the character term, so a lower line cap would
save at most about 2 s; reading each command in one
awk record instead of a line at a time would remove the line term, but POSIX leaves a
multi-character `RS` unspecified (not tried on BSD awk). LOCALE: the timings above were taken
under the C locale with mawk. CI's runner (and a macOS session) uses a UTF-8 locale, where
`cmd_fastpath_has` in `lib/fastpath-filter.sh`, which every gated hook calls first, took 6.7 s
on 150000 newlines (bash's `${var//pat/}` slows sharply with many matches in a multibyte
locale); row `ND5d` took 8 s in CI. Fixed with the same change: the function matches under
`local LC_ALL=C` (0.31 s), and the timed `ND5` rows now run the hook in a UTF-8 locale. Under
gawk in a UTF-8 locale, 190 KB of plain text took 0.7 s, against 3.3-3.7 s with mawk. `branch-preflight.sh` (10 s) takes 12.8 s on `main` for 5000
newlines before a `git commit` and 52 s for 20000, about 2.5 ms a line, from its own per-line
work, not the shared lib; it has no line cap. `pr-preflight-guard.sh` takes 5.1 s at 199000
newlines. ALSO OPEN, found by the same review, on `main` too (measured ALLOW): a command built
from a substitution's OUTPUT, `echo "$($(echo eas update --branch preview))"`. The inner
`$(...)` prints `eas update ...` and the outer one runs it; the deep renderings see the inner body only as the arguments of `echo`. Also still open: the
trap and the "unsourceable" fallback are only as wide as
`crude_smells_outward`, which misses families the precise matcher denies: `npx eas-cli
update`, `yarn dlx`/`pnpm dlx`/`bunx eas-cli update`, `node node_modules/eas-cli/bin/run
update`, `node --run`/`deno task`/`bun run update:production`, and any `gh` with a global
flag before the subcommand (`gh -R o/r pr merge 1 --squash`, `gh -R o/r api -X PUT x`,
`gh -R o/r release create v1`), and `npx @railway/cli up`. With `cmd-detect.sh` broken, or
a signal mid-run, those are allowed (measured). Not tested on bash 3.2 (macOS).
SEPARATE, found by the same review, on `main`: FIXED 2026-11-25 (rows `DD` in
`test-guard-outward-cli.sh`). The PRECISE path of a healthy install allowed an OTA update
spelled `npm exec eas-cli -- update --branch preview`: silent, rc 0. npm removes that `--`
and runs `eas-cli update …` (measured again with `npm exec node -- -e …`), so the spelling is
a real publish. Measured before the fix, the gap was wider than first recorded: a `--`
between the binary and its verb was allowed for every eas and railway verb check, through
every launcher (`npx`, `npm exec|x`, `pnpm dlx|exec`, `yarn`, `bunx`, `bun x`) and bare
(`npm exec railway -- up`, `npm exec eas-cli -- submit`, `eas -- update`). Now every check
where a gated verb follows a gated binary accepts any number of `--` words in between
(`_OUT_DD`), and flag-shaped words in front of a `--` with it (`npm exec eas-cli --yes --
update`). Found by the security review of that change, allowed on `main` too, fixed with it
(rows `DD2`): a `--` between the two words of the railway checks (`npm exec railway variable
-- set A=b`: npm removes the first `--` wherever it sits), `npm exec npm -- publish` and
`npm -- publish` (`npm -- prefix` runs `prefix`), the package-directory paths
(`npm exec node node_modules/eas-cli/bin/run -- update`), and an expansion in the verb slot
(`eas -- $V`). `npx`, `bunx` and `node` pass the `--` on to the binary (measured); what eas or
railway do with a leading `--` was not measured, so those spellings are denied without
knowing that they publish. Still open, on `main` too, all measured ALLOW:

- FIXED 2026-11-26 (rows `NF` in `test-guard-outward-cli.sh`): npm's own flags after the
  package word, with or without a `--` and with a separate value
  (`npm exec eas-cli --yes update`, `-y`, `--silent`, `-s`, `--loglevel=error`,
  `--loglevel error -- update`,
  `npm exec railway --silent up`), and bare `npm` flags before `publish` (`npm -s publish`,
  `npm --registry=x publish`, `npm --prefix . -- publish`). `npm exec`/`npm x` consume every
  dash-word after the package and a known flag's value (measured with a local stub, npm
  11.19.1). Each flag may take one following word as its value, so an unknown boolean flag
  is over-read: `npm exec eas-cli --branch production update` (npm hands eas
  `production update`) now denies. Still open: `npx`, `bunx`, `pnpm dlx` and `yarn dlx`
  pass such flags ON to the bin (`npx <stub> --yes x` gave `["--yes","x"]`), so
  `npx eas-cli --yes update` depends on what eas does with a leading flag, not measured, and
  is allowed (listed with the next item).
  Found by the security review of that change, on `main` too, fixed with it (rows `NF2`): npm
  11's command abbreviations (`npm pu`, `pub`, `publ`, `publi`, `publis` all run publish,
  measured with npm's own deref and a dry-run publish) and an unquoted variable in npm's flag
  slot (`npm exec eas-cli $F update`). The same review measured a false deny the first
  version added (`npm -s run publish`, `npm -s view publish`, `npm -D i publish`): bare `npm`
  now takes a value word only after npm's value-taking flags: npm 11.19.1's own list, the 107
  config definitions whose type is not (nullable) Boolean plus the 7 shorthands that expand to
  one, from `@npmcli/config/lib/definitions` (a hand-picked 12 first left 96 spellings such as
  `npm --fetch-retries 3 publish` allowed; the confirmation review ran one as a real dry-run
  publish). The same flags now apply when npm itself is run through a launcher
  (`npx npm -s publish`, `bunx npm --tag latest pub`; allowed on `main`). Still open: a
  value-taking flag a later npm adds, with a separate value before `publish`, is read as a
  boolean and allowed. Also open, on `main` too and outside this change
  (measured ALLOW by the same review): `bash -c`/`sh -c`/`eval` wrappers, `node .../npm-cli.js exec`, and glued `-yc "eas update"`/`-c'eas update'`.
- any other flag in that slot (`eas --json update`, `npx eas-cli --non-interactive update`,
  `railway --verbose up`; whether the real CLIs accept a flag there was not measured; the
  hook's header lists "a global flag before the verb" as a known gap), and `npx eas-cli --yes update`.
- a flag whose value is a SEPARATE word in front of the `--`: FIXED 2026-11-26 for `npm exec`,
  `npm x` and bare `npm` (above); under the other launchers the same over-reading rule is not
  applied.
- a backslash inside the `--` (`npm exec eas-cli -\- update`: the shell delivers `--`), the
  same blindness as `eas up\date`.
- a brace or an expansion in place of the `--` or after it under a launcher
  (`npm exec eas-cli {--,} update`, `npm exec eas-cli $DD update`), and the brace form after
  a bare `--` (`eas -- {update,}`, `railway -- {up,}`): the brace counters were not changed.
- `npm exec gh pr -- merge 1 --squash` (`npm exec gh` resolves a registry package, not the
  real gh).

`git-safety.sh` FIXED 2026-11-24 (rows ND1-ND7 in `test-git-safety.sh`). Its two unprobed libs
(`cmd-detect.sh`, `gh-pr-rest.sh`) sit in the advisor branch, after the contract check has
finished, so a lib that exits there lost a warning and was never a bypass; both are now probed.
The bypasses were inside the contract branch, measured before the change with a worktree
contract active: a lib that shadows `read` with a function that exits (silent, rc 0); a lib
that leaves errexit on (`check_repo_target` answers by return code, so "unresolvable" ended
the shell with rc 2 and no deny); `deny()` when `jq` cannot print (a shadowed `jq`, or a
140 KB registry entry in the reason: E2BIG); a signal (rc 129-143, no output). Now: the two
existing probes reject a lib that changes the shell options or leaves a function named like a
builtin or a command the hook calls (`printf`, `ls`, `grep`, `jq`, `read` and the rest of
`_GS_NO_SHADOW`; a `read` wrapper that forgot `builtin` recursed until bash segfaulted, rc 139,
and no trap runs then); `deny()` builds first and cuts the reason at 8000 characters; and an
EXIT/signal trap (TERM INT HUP PIPE ALRM USR1 USR2 QUIT ABRT XCPU XFSZ VTALRM PROF SYS IO)
denies when the shell ends undecided before the contract branch has finished. The trap denies ONLY while a contract is in force (registry
non-empty, no `SKIP_WORKTREE_CONTRACT`); with no contract the hook only advises, and it stays
silent. Found by the security review of that change and fixed with it (rows ND8-ND11): a
LARGE command skipped the whole write-shaped check, on `main` too. `printf "$CMD" | grep -q`
under `pipefail` reads 141 as "no match" once the command outgrows the pipe buffer, because
grep leaves at its first match and the printf dies of SIGPIPE. A 200 KB heredoc write into the
main checkout, or an `rm -rf <main>/server` followed by 200 KB of comment lines, was allowed
every time; 60-100 KB some of the time. Every such grep in the hook now reads a here-string
(`_gs_grep`), the no-`jq` arm included. Also: `git` and `gh` run with fd 9 closed, so a child
that outlives the hook cannot hold its stdout open.
CHECKED 2026-11-25, the last three hooks under `pipefail`: `guard-worktree-isolation.sh` and
`core-bare-guard.sh` have no `grep -q` at all (`guard-outward-cli.sh` and `branch-preflight.sh`
were converted 2026-11-24; `pr-preflight-guard.sh` has only `grep -o` captures with `|| true`).
`merge-review-guard.sh` had eight. Six read one `gh api` clause each: measured DENY 3 of 3 for
seven 300 KB spellings of an api merge (one long line, quoted multi-line values, a heredoc,
12000 continuation words), because a clause is a single line and grep reads a line to its end,
so the printf is never cut off. Nothing failed open. The other two read the PR body's
`## Platform check` section and failed CLOSED: a section over the pipe buffer that named the
run near its top was denied as "does not name E2E run" (rows P11-P13, 300 KB). Those two now
read here-strings. The six clause greps stay pipes: a here-string over 64 KB needs a temp
file, and a failed one reads as "no match", which at `|| continue` is an allow (security
review, measured with a temp dir holding one copy of the clause but not two).
Still open, found by that review, on `main` too:

- a FULL temp dir allows any merge command over about 64 KB (measured ALLOW 3 of 3 with 0 KB
  free, a 37-byte command still denies): `done <<< "$MRG_API_CLAUSES"` fails so the clause loop
  never runs, and `cmd_gh_pr_has_merge`'s `grep -qE … <<< "$words"` in `lib/cmd-detect.sh`
  fails with rc 1, read as "no merge here". Needs a three-way answer (match / no match / could
  not run) in the lib and a deny when the loop ran zero times over a non-empty list.
- run time grows roughly with the square of the command size (`cmd_words_deep`): 300 KB takes
  3.3 s, 1.17 MB takes 56 s, past the hook timeout. What the harness does with a timed-out
  hook was not measured. A size cap that denies before any parsing would close it.

The known pattern is
`docs/solutions/logic-errors/pipefail-echo-grep-condition-fails-open-via-sigpipe-*.md`.
Still open in `git-safety.sh`: a lib that replaces the trap, sets `DECIDED` or
`CONTRACT_DONE`, redefines a function the hook defines before the libs are sourced (`deny`,
`registry_active`, `no_decision`, `_gs_grep`, `_gs_no_shadow`), shadows a name that is not in
`_GS_NO_SHADOW`, or closes fd 9; SIGKILL, the fault signals (SEGV, BUS, FPE, ILL, TRAP: the
deny is printed but the rc stays 132-139), the
real-time signals, and PWR/STKFLT (left out because macOS bash has no such names); a signal
between `deny()` marking the decision and printing it; a lib that defines a function
called `builtin` defeats the shadow check, which runs through `builtin` (measured:
`builtin() { "$@"; }; printf() { :; }` allows); a lib that ASSIGNS a variable the hook reads
(`REG_DIR=""`, `SKIP_WORKTREE_CONTRACT=1`, `CMD=ls`, `PATH=/nonexistent`, `CWD=/tmp`: each
allows, on `main` too) or redefines another lib's function (`emit_write_targets() { :; }` in
`own-agent-worktree.sh`); the 15 s hook timeout (a one-line 400 KB command takes about 7 s in
`split_segments` and `git_c_target`, both quadratic; past the timeout a SIGTERM gets the trap's
deny, a SIGKILL gets nothing); the stop signals (STOP, TTIN, TTOU), which hang the hook until
that timeout; the three exits before the trap when `jq` is on PATH
but cannot read the envelope (lines 46-48); a shell that ends before the inline
`SKIP_WORKTREE_CONTRACT=1` prefix is read is denied even with that prefix (the safe direction);
an advisory lost to a signal or to a `jq` that cannot print. Not tested on bash 3.2 (macOS).
All of these need a change to a reviewed file under `.claude/hooks/lib/` or `scripts/lib/` to
reach.

Found alongside, also fixed on that branch: `test-git-safety.sh`'s "unenterable folder (chmod 000)"
row asserted a deny that cannot happen for root, and cloud sessions run as root, so
`scripts/run-hook-tests.sh` failed there and `preflight:fast` could not stamp any hook change. The
row now asserts the verdict that is true for the running user (allow for root, deny otherwise).

`guard-outward-cli.sh` ARGUMENT-TAKING WRAPPERS, FIXED 2026-11-26 (rows `WR` in
`test-guard-outward-cli.sh`): a wrapper that runs its operands as a command hid the outward
command from every check, on `main` since the hook was written (the header listed
`timeout 30 eas update`). Measured ALLOW before: `nice eas update`, `timeout 60 npm publish`,
`caffeinate -i npm run update:production`, `xargs eas update`, `flock /tmp/x.lock eas update`,
`watch -n 60 railway up`, `nice gh pr merge 42 --squash` and 21 more. `_OUT_PRIV_WORD` now also
takes `nice`, `ionice`, `stdbuf`, `unbuffer`, `caffeinate`, `chronic`, `xargs`, `watch`,
`nocorrect` and `noglob` with their flags, and `timeout`/`gtimeout`, `chrt`, `taskset` and
`flock` with their flags and one positional word. They share the privilege words' flag run and
its over-read: a flag's optional value word can swallow a command that is not gated
(`xargs -n1 echo eas update` and `op run -- echo eas update` deny, as
`sudo -E echo eas update` already did). Found by the review of that change and fixed with it
(rows `WR2`): an expansion as the positional word (`timeout ${T:-60} eas update`,
`timeout $((30*2))`), `arch -arm64 eas update` (an everyday Apple Silicon idiom), BSD
`script -q /dev/null eas update`, Homebrew's `gnice`/`gstdbuf`, and the environment and secret
runners `op run`, `dotenvx run`, `volta run`, `fnm exec`, `asdf exec`, `mise exec`/`mise x`
(with `tool@version` specs) and `direnv exec DIR`. Still open after that change: a backslash
in the wrapper name (`n\ice eas update`, the documented backslash class; FIXED 2026-12-06, rows
`BS`, see the backslash entry below); and the string
wrappers (`bash -c`, `sh -c`, `eval`, `su user -c`, `script -c`, `expect -c`, `env -S`,
`watch "eas update"`, `flock FILE -c "..."`).

`guard-outward-cli.sh` OTHER COMMAND RUNNERS AND UNLISTED WRAPPERS, FIXED 2026-11-26 (rows `RN`
in `test-guard-outward-cli.sh`, 41 deny rows, all measured ALLOW on `main`): `_OUT_PRIV_WORD`
now also reads `find`/`gfind` words up to `-exec`, `-execdir`, `-ok` or `-okdir`
(`find . -exec eas update \;`), `fd`/`fdfind` up to `-x`, `--exec`, `-X` or `--exec-batch`,
`ssh [flags] HOST CMD`, `nvm exec [VERSION] CMD`, `faketime TIME CMD` (a quoted time string
counts as one word), `chroot DIR CMD`, and the flag-only runners `strace`, `ltrace`,
`valgrind`, `proxychains`/`proxychains4`, `torsocks`, `numactl`, `cpulimit`, `unshare`,
`nsenter`, `pkexec`, `rlwrap`, `dbus-run-session`, `firejail`, `systemd-run`, `xvfb-run` and
`parallel` (its command template first: `parallel eas update ::: a`). The `find` words stop at
`;`, `&` and `|`, so `find . -name x; echo -exec eas update` stays allowed. Same over-read as
the other wrappers, the safe direction: `ssh -t host echo eas update` denies. `ssh host 'eas update'` (the quoted remote command), `parallel ::: 'eas update'` and
`echo eas update | parallel` were left open here and closed by the string-wrapper change below.
Still open: a `gh pr merge {} --auto` behind `find -exec` or `parallel` denies (the safe direction: a `{}` argument already denied bare and behind `xargs -I{}`). Found by the review of that change and fixed with it (rows `RN2`): a `faketime` time word that starts with `-` (`faketime -1d eas update`, `faketime -- eas update`: faketime takes the first word it does not know as the time), and the relatives `cross-env A=1`, `dotenv -e .env --`, `env-cmd -f .env`, `doppler run`, `infisical run`, `nodemon --exec`, `sshpass -p pw ssh HOST`, `autossh`, `slogin` and `sem`. Also found and fixed (row `ND5e`): under a UTF-8 locale the wider regex took 13.8 s on a 199 KB command of `ssh 'h'` words, past the 10 s timeout (7.7 s on `main`); the hook now pins `LC_ALL=C`, 1.4 s. RUNNERS NOT ON THE LIST FIXED 2026-11-27 (rows `RN3`). The runners this entry named as open, all measured ALLOW on `main`, now deny in their unquoted form: prefix runners (`rsh`, `mosh`, `ssh-agent`, `busybox`, `niceload`, `env_parallel`, `fakeroot`, `fakechroot`, `proot`, `schroot`, `bwrap`, `run0`, `runuser`, `setpriv`, `screen`, `dbus-launch`, `systemd-inhibit`, `torify`, `tsocks`, `heaptrack`, `prlimit`, `trickle`, `sandbox-exec`, `ifne`, `chpst`, `cgexec`, `watchexec`, `entr`), subcommands, global flags first included (`uv`/`poetry`/`pipenv`/`conda`/`pixi`/`devbox`/`hatch`/`pdm`/`rye run`, `uv --directory d run`, `nodenv exec`, `perf stat`/`record`/`trace`, `nix develop -c`, `nix shell PKG -c`, `git submodule foreach`, `git bisect run`, `tmux new-session`/`new-window`/`split-window`/`respawn-pane`), a word before the command (`docker`/`podman [container] exec CONTAINER`, `docker`/`podman run IMAGE`, `docker compose`/`docker-compose exec|run SERVICE`, `kubectl exec POD --`, `aws-vault exec PROFILE --`, `n exec VERSION`, `setarch ARCH`, `lckdo LOCKFILE`), and `chamber exec SERVICE... --`. The quoted string of the runners that hand it to a shell is read too (`git submodule foreach '...'`, `watchexec '...'`, `entr -s '...'`, `nix-shell --run '...'`). A security review of the change found the global-flag, `chamber`, `docker run`/`compose`, `hatch`/`pdm`/`rye` and `nix-shell` forms, and they are fixed with it. Two on that list are not runners and stay out: `nvm run 20 x` runs `node x`, and `nix run PKG -- x` passes `x` to PKG. Over-reads, the safe direction: any words after `bwrap` (its options take two values), `gdb --args` or `lldb --` deny a program they would only load, and `busybox eas update` denies though busybox would look for an applet named `eas`; the words after `chamber exec` run to the last `--`, past a `&&` (`chamber exec svc -- ls && echo -- ...` denies). Cost: a 195 KB command of flags after one of them takes about as long as after `sudo` (2.5 s under load). CONTAINER ENTRY POINT FIXED 2026-11-27 (rows `CE`): an outward CLI given as a container's entry point (`docker`/`podman` [`container`] `run --entrypoint eas IMAGE update`, `--entrypoint=eas`, a path before the binary, `docker compose`/`docker-compose`/`podman-compose run --entrypoint eas SERVICE update`, and `gh pr merge`/`create`, `npm`/`pnpm publish`, `npm run update:production` and `railway up`/`deploy` the same way) now denies. The verbs are listed per binary and copy the literal checks (gh's from `GH_MUTATING_RE`, and `eas build --auto-submit`), so read-only verbs stay allowed; an expansion as the verb (`--entrypoint eas IMAGE $V`) denies as it does bare. A security review of the change found, and the change fixes (rows `CE2`): a shell as the entry point with its `-c` string (`--entrypoint sh IMAGE -c '...'`), compose's `--entrypoint 'CMD'` and `--entrypoint="CMD"`, which compose splits into a command, and the gh and `eas build --auto-submit` verbs the first list missed. Over-reads, accepted: the words between the binary and the verb are not parsed, so an image named after a gated verb denies, `--entrypoint gh IMAGE api` denies a GET too, `--entrypoint npm IMAGE install $PKG` denies, the railway list takes the bare `service`/`environment`/`variables` words, and a quoted compose argument that starts with `--entrypoint=` reads as the entry point (`docker compose run web echo "--entrypoint=eas update"` denies). `docker create` is left out because it starts nothing. A shell and its `-c` inside compose's entry-point string, with the command string after the service (`docker compose run --entrypoint 'sh -c' web 'eas update'`, `'bash -lc'`, `'sh -e -c'`, `/bin/sh`; compose appends the words after the service), found by the confirmation review, now denies (rows `CE3`); a `-c` string inside the entry point itself (`--entrypoint 'sh -c ls' web 'eas update'`, where the later word is only `$0`) denies too, an accepted over-read. Its review found that compose splits the entry point shell-style, and the change takes that: runs of spaces, option values before or after `-c` (`sh -x -c`, `bash -o pipefail -c`, `sh -c -x`) and inner quotes (`'"sh" -c'`) deny (rows `CE4`); over-reads, accepted (they deny only when the words after the service hold a gated command): a binary whose name is `sh` plus `x` (`'shx -c'`) or `x` plus `sh` (`'xsh -c'`) reads as `sh`, a script's own `-c` argument reads as the shell's (`'sh run.sh -c 3'`), and an `x` inside a word reads as a word break (`'sh fix-config'`, `'bash box-cli'`). A shell option inside compose's entry point with the `-c` after the service (`--entrypoint 'sh -x' web -c '...'`, `'bash -o pipefail' web -c '...'`, `'/bin/sh -x'`, `--entrypoint='sh -x'`), found by the confirmation review, now denies (rows `CE5`). Its review accepted these over-reads (each denies only when the string names a gated command): a script operand between the service and the `-c` (`--entrypoint 'sh -x' web ./count.sh -c '...'`, `'sh /entrypoint.sh' web -c '...'`), plain `docker run --entrypoint 'sh -x' img -c '...'` (docker does not split the entry point, so it would fail to start), and a path whose last part is `sh` read across words (`'/usr/bin/python3 /app/sh -v'`). A runner before the shell inside compose's entry point (`--entrypoint 'env sh -c' web '...'`, `'env sh -x' web -c '...'`, `'busybox sh -x'`, `'nice -n 5 sh'`, `'tini -- sh -x'`, `'/usr/bin/env bash -e'`, and a quoted shell word after the runner, `'env "sh" -x'`, found by its review) now denies (rows `CE6`): both shell entry-point arms take any words before the shell, so runners not on any list are covered too. Over-read: a binary whose name ends in `xsh` reads as `sh` (denies only when the string names a gated command). A shell entry point that reads its commands from stdin (`docker compose run -T --entrypoint sh web <<< '...'`, `echo '...' | docker run -i --entrypoint sh img`, `--entrypoint 'sh -x' web <<< '...'`; found by the CE5 review) now denies (rows `CE7`): a here-string after the service or image in the command-position regex, and a pipe into the run in the pipe regex. Over-read: neither checks `-i`/`-T` or a script argument after the image (`img run.sh <<< '...'` denies too; only when the string names a gated command). A numbered redirect or `&>` among a wrapper's words before the quoted string it runs (`sh 2>&1 -c '...'`, `sh &>/dev/null -c '...'`, `sh 0<<< '...'`, `eval 2>&1 '...'`, `docker 2>&1 run -i --entrypoint sh img <<< '...'`, `echo '...' | docker 2>/dev/null run ...`; found by the CE7 review) now denies (rows `RD`): the string-wrapper scan glues an unquoted fd number to its operator, reads `&>` as a redirect rather than a command end, and the shell here-string pattern takes a redirect and an fd number before `<<<`. A redirect among the arguments of an `echo`/`printf` piped into a shell (`echo 2>&1 '...' | sh`, `printf '%s' 2>/dev/null '...' | sh`, `2>&1 echo '...' | sh`) and a redirect whose target is a substitution (`sh 2>$(echo x) -c '...'`, `` 2>`...` ``, `eval 2>$(mktemp) '...'`), both found by the RD review, now deny (rows `RT`): the scan marks the word after a redirect operator as its target, which stays in the context (a placeholder when it renders empty) but is never the command or an argument. A substitution as a redirect target before or inside a top-level gated command (`2>$(echo x) eas update`, `eas >$(mktemp) update`, `&>$(echo x) gh pr merge 1`; found by the RT confirmation review, allowed on `main` too) now denies (rows `ST`), and so does a backslash-newline between the operator and the substitution (found by the ST review): the vanished rendering deleted the substitution, so the redirect pattern took the tool word as its file; it now leaves a placeholder word there (bash never runs a redirect whose target expands to nothing). A gated command on the line after a shell comment (`echo hi # a\` newline `eas update`, `echo hi # it's` newline `eas update`, the same with `$(true)` before the tool; found by the ST confirmation review, allowed on `main` too) now denies (rows `CB`): the renderings keep no comment state, so a backslash-newline at the end of a comment joined the next line onto it, and a quote in a comment opened a span that swallowed it. `cmd_strip_comments` deletes each comment (an unquoted `#` at the start of a word, up to the newline), and the guard unions the deep and vanished renderings of that text as two more renderings. It also closes, on the precise path, the case arm composed with a comment that hides a decoy `esac` (`#x;esac`; corpus rows `*vcasecomment-*`, 16 rows; the 7 tool rows still allow on the three degraded paths). Measured as denying already, so not rows of their own: the same comment inside a double-quoted substitution body or a backtick body, and a shell wrapper (`sh -c '...'`) on the line after the comment. Its review added a backslash-newline right before the comment (`echo a \` newline `# it's`, allowed on `main` too), and closed a grant forgery found by the same review, allowed on `main`: the `--auto` carve-out read comment text, so `gh pr merge 5 # --auto` was allowed while bash ran an immediate merge; the clause cut from the comment-stripped text must now hold the `--auto` too. Opened by this change, the safe direction: a real `gh pr merge 5 --auto` on the line after a comment that holds a quote or ends in a backslash (`# it's fine` newline the merge) now denies. Only the comment-stripped text shows that merge, and the carve-out is never granted from it, because a wrong guess about a comment could then grant. The bypass covers it. Its confirmation review found the forgery check failing open: a heredoc body line starting `#` (`cat <<X`, `# '`, `X`, then `gh pr merge 5 # --auto`) was deleted as a comment, and the quote left behind hid the merge clause from the stripped text, so the check was skipped (allowed on `main` too). An empty stripped clause now denies, which also denies a real `--auto` merge after such a heredoc (safe direction, pinned). Found by the same review and allowed on `main` too, and fixed (rows `HQ`, 2026-11-30): a quote in a heredoc body and a quote in a later comment hid the gated command from every rendering (`cat <<X`, `it's`, `X`, then `eas update # '`). The heredoc quote pass closed the body's quote at its terminator, then found the comment's quote open at the end and discarded its result as a syntax error. When a quote is left open at the end, the pass now hands its output back (exit 2), and the guard adds two more renderings of it (comments deleted) beside the comment-blind ones. It is never a replacement for the command or for another rendering, so it can only add denies. Its security review found the first version reading it INSTEAD of the command in the comment-blind renderings: a heredoc body line `# '` was then stripped as a comment and the gated line vanished (DENY on `main` to ALLOW, and an `--auto` grant forgery); that never reached `main`. The same review found the pass also discarding its result on a REAL unclosed quote after the heredoc, though `bash -c` runs every complete line before it (`cat <<X`, `it's`, `X`, the gated command, then `echo '`; allowed on `main` too); exit 2 covers that as well. Like the rows `CB` case, a real `--auto` merge in that position now denies (safe direction, pinned). Found by the HQ confirmation review and allowed on `main` too (288 generated rows), and fixed (rows `HB`, 2026-11-30): a comment holding one kind of quote BEFORE the heredoc, a body holding the other kind, then the gated command (`# "`, `cat <<X`, `it's`, `X`, `eas update`; also `cat <<X # "` on the heredoc line, `<<-`, quoted delimiters and two heredocs on one line). The comment's quote stopped the heredoc pass from queuing the `<<` at all, and `cmd_strip_comments` had no model of heredoc bodies, so the body's quote hid the next line. `cmd_strip_comments` now queues each unquoted `<<` outside a comment (not inside `((`, `$[`, `${` or an unclosed `[`, where it is a shift), reads each body as written up to its terminator line, deleting no `#` in it, and inserts the closing quote before the terminator when the body left one open, as the heredoc pass does; a body whose terminator is never found is read as plain text, as before. A first draft dropped the bodies instead, which hid a `bash <<X` body bash runs and a line misread as the body of a shift (`echo $((1<<X)) # it's`, the gated line, `X`): DENY on `main` to ALLOW, caught by a main-versus-head comparison before commit review and pinned as rows. Its security review found the terminator lookup scanning the rest of the command once per `<<`: 8000 unterminated `cat <<Z` lines before a comment took the hook past its 10 s timeout, where it fails open (0.54 s on `main`). The lines are now read into a table once and each lookup is constant time (0.59 s; row `ND5i`). Like the rows `CB` case, a real `--auto` merge in that position now denies (safe direction, pinned). The same target nested inside a substitution body (`echo $(2>$(echo x) eas update)`, `` x=`2>$(echo x) eas update` ``, `"$(...)"`, two levels deep; found by the ST review, allowed on `main` as well) now denies (rows `ST2`, 2026-12-06): `cmd_extract_substitutions` deleted the inner substitution the same way (body `2> eas update`) and now leaves the placeholder too, after an unquoted, unescaped `<` or `>` and blanks only. Not across a backslash-newline: the body prints on two lines and the hole already leaves the tool at the start of the second, which denied before. Not after `>&` or `<&`: the hole there leaves `>& eas update`, which the readers split at the `&` and already flag, and a placeholder made `x` the command for `nudge-dependency-add.sh` (`echo "$(>& $(echo x) npm install left-pad)"` stopped nudging; found by a main-versus-head comparison, pinned in its tests). Not after an operator glued to a word (`a=> $(echo x) npm install x`, `a=2<`), for the same reason (found by the confirmation review, pinned): the flag is set only by an operator that starts a word, alone or after an fd number. Its security review found the first version matching a regex over the enclosing body: an escaped `\>` (a plain character; `echo $(a=\> $(true) eas update)` runs the tool) took the placeholder as the command (DENY on `main` to ALLOW), and rescanning the body at every nested substitution took a 199 KB body past the 10 s hook timeout (fail-open; about 1 s on `main`). A per-level flag set once per byte replaced it (rows `ST2`, `ND5o`). The extractor is shared with `git-safety.sh`, `merge-review-guard.sh` and `nudge-dependency-add.sh`; their tests pass, and a sampled main-versus-head comparison (400 changed commands out of 1600 drawn from a generated set, escaped operators included) found nothing lost in git-safety; the nudge cases above were found that way and by the confirmation review, and a run over the redirect shapes after the last fix (336 commands) found none left. In the outward-CLI guard it found commands that `main` denied and head allows, all with the substitution glued to the tool word (`echo $(2>> $(true)eas update)`): that is one target word (the file `eas`), bash runs `update` and never the tool (checked with a PATH stub), and the top level already read it this way; one such shape is pinned as a control, beside a glued shape `main` already allowed. NUDGE REDIRECTS FIXED 2026-12-07 (rows `NR` in `test-nudge-dependency-add.sh`): `nudge-dependency-add.sh` did not nudge on a redirect before the install, at the top level as well as inside a substitution (`2> x npm install left-pad`, `2>&1 npm install left-pad`, `&> x ...`, `< in ...`, `sudo 2> x ...`, `A=1 2> x ...`, `npm 2>x install left-pad`, `echo "$(2> $(echo x) npm install left-pad)"`; allowed on `main`), and it nudged falsely on a lockfile install with a trailing redirect (`npm install 2> x` read `x` as a package). One sed pass over the rendered words now drops each redirect and its target wherever it sits: an operator at a word start, alone or after an fd number, with any blanks before its target; a dup (`>&`, `<&`) takes its target only when that starts with a digit or `-`, so the pinned `>&` rows from `ST2` (a deleted substitution as the target) still nudge; a target never starts with `(`, so `>(cmd)` stays, but it may hold one level of `$(...)`, `$((...))` or `${...}` (its security review found the first version cutting `npm install 2>$(mktemp) lodash` at the `(`, which put the package in another segment and stopped the nudge `main` gave by accident); `&>` also counts mid-word, so its rule has no word-start anchor. Its code review found most operator arms unpinned (nine mutants stayed green); each arm now has a row, and every mutant fails at least one. A main-versus-head comparison (1500 of 29520 generated commands) lost only the lockfile false nudges. It also takes a 195 KB command of `2>&1` words from over 60 s on `main` (the split at each `&` made one segment per word) to 0.4 s. GLUED ASSIGNMENT REDIRECT AND READER COST FIXED 2026-12-07 (rows `GA` in `test-nudge-dependency-add.sh` and `test-cmd-detect.sh`, `GA2` in `test-cmd-detect.sh` and `test-pr-preflight-guard.sh`, `GD` in `test-nudge-dependency-add.sh` and `test-cmd-detect.sh`). A redirect glued to an assignment word (`a=> x npm install left-pad`, `a=b> x ...`, `a=2> x ...`, `a=>&2 ...`, `sudo a=> x ...`, `echo $(a=> x ...)`; bash ends the word at the operator, so it assigns `a=` and runs the install) now nudges; it did not on `main`. Two sed rules drop the operator and its target and keep the word: before the verb the wrapper strip absorbs it, and among the arguments it stays a package (`npm install foo=bar>x`, which its code review found the first version dropping). The value may hold only plain characters (letters, digits, `_=./:@%+,-`). The `ST2` pinned `a=>` rows (a substitution deleted after `a=>`) keep nudging because `cmd_extract_substitutions` now leaves its placeholder after an operator glued to an assignment word too. The placeholder is not left after any other glued word (`foo> $(echo x) tool`, where the tool is an argument), after an escaped operator, or after a word that is not a name (`1a=>`). The guards already denied every such shape (`a=> x eas update`, `echo "$(a=> $(echo x) eas update)"`, the same with `gh pr merge 5`); the extra placeholder only gives the redirect a file other than the tool. The extractor's look-back stops at a quote, a backslash, `$` or an earlier operator, so it crosses each byte once per word. Its security review found the placeholder opening a deny gap the comparison could not see, because the comparison ran only the nudge and the three guards named in the brief (rows `GA2`). `_CMD_POS_PREFIX` read `a=>` as one assignment word, so in the new body `a=> x gh pr create` the placeholder took the command position, and `pr-preflight-guard.sh` allowed `echo "$(a=> $(echo x) gh pr create --title t)"`, which `main` denied and bash runs (checked with a stub `gh` on PATH). `cmd_is_git commit`, `cmd_is_git`, `cmd_is_git_head_mover` and `cmd_git_work_discarder_verb` lost the same shapes (378 of 3528 generated commands whose extractor output changed). The top-level form (`a=> x gh pr create`, and `a=> x git commit` on a detached HEAD in `branch-preflight.sh`) was allowed on `main` too. The prefix now also takes an assignment with a redirect glued to it and that redirect's target, beside the plain assignment alternative, so it can only add matches. All of these shapes deny, and `echo a=> x gh pr create` (an argument of `echo`) still does not match. A main-versus-head comparison after that fix (1600 of 188700 generated commands, assignment-shaped arguments included) found 124 commands gained, all glued-assignment installs bash runs, and 20 lost, all `a=>  npm ...` with no target word, where the file is `npm` and bash runs no install (`main` nudged falsely). The reader also no longer spawns subshells per line and per segment. One `tr` splits the whole command, each segment is read into an array, and the first install found ends the scan. Before, 2000 lines took 10 s, and a 156 KB command of `; 2>x` or `| y` segments ran past the 10 s hook timeout. Now every measured shape with the install last or absent takes 1.3 s or less, the slowest being 40000 `| y` segments. EXPANSION IN THE VALUE FIXED 2026-12-09 (rows `GD`): a `$name`, `${...}` or `$(...)` in the value before the glued operator (`a=$b> x npm install left-pad`, allowed on `main`) now nudges, and `a=$b>  npm install left-pad` (the file is `npm`; `main` nudged falsely) does not. The nudge's value class takes the three expansions, and the extractor's look-back takes `$`, `{` and `}`, so `echo "$(a=$b> $(echo x) npm install left-pad)"` and the `${...}` form get the placeholder too. A quote or a backslash in the value already worked at the top level, where the rendering turns them into plain letters (`a="b c"> x npm install left-pad`, pinned). The guards deny every such shape where bash runs the tool: `pr-preflight-guard.sh`, `guard-outward-cli.sh` and `merge-review-guard.sh`, at the top level, in `"$(...)"` and in backticks. A main-versus-head comparison (1600 of 262140 generated commands) gained 109, all expansion-value installs bash runs, and lost 17, all `a=$b>  npm ...`. Still open (advisory only, allowed on `main` too): inside a substitution body, a quote or a backslash in the value before the operator, with a substitution as the target (`echo "$(a="b c"> $(echo x) npm install left-pad)"`), does not nudge. A `$(...)` value there (`a=$(b)> $(echo x) ...`) gets no placeholder either, since the look-back stops at the paren, but it still nudges through the split at `(` and `)`. Its security review found the first version keeping the whole value, so a value's braces or parens reached the segment split and its tail started the segment (`a=${b}2> x npm install left-pad`, `a=$(c)2> x npm install left-pad`; nudged on `main`, silent on that version; rows `GD2`). The rules now keep only `NAME=`. The same review found the look-back crossing a bare `{`, which starts the word (`echo "$(x="q"{a=b> $(echo x) npm install left-pad)"`); it now crosses `{` only as part of `${`. The confirmation review found the two readers' value classes disagreeing: the extractor's look-back crosses any `$`, so `a=$1>`, `a=$@>`, `a=$>` and `a=b$>` were read as glued but the nudge's class did not match them; it now takes a special parameter and a lone `$` too (rows `GD3`). Accepted, as losses against `main`, both inside a body with a substitution target: a `$(...)` followed by more value (`echo "$(a=$(c)$d> $(echo x) npm install left-pad)"`), where the look-back stops at the paren; and a quote or backslash beside a `$` in the value (`a="q"$b>`, `a=$b"q">`, `a=$b'q'>`, `a=$b\c>`), where the rendered words cannot tell the quote from the value. Both extend a gap `main` already has (`echo "$(a="q"b> $(echo x) npm install left-pad)"` is silent there too); `main` nudged on these only because it never read the glued redirect at all. A re-run of the comparison (1600 of 326400, the review's shapes included) lost 16: 14 are `a=$b>  npm` and 2 are this shape. The look-back stops at a quote and a backslash on purpose, since crossing them is where the `ST2` security review found an escaped `\>` read as an operator. Still open: a redirect target with text glued around a substitution in a pipe source (`echo 2>a$(true)b '...' | sh`, `2>$(true)b echo '...' | sh`, the backtick form; bash reads one target `ab`, the scan ends the target at the substitution and takes the glued `b` for the command or an argument) and a process substitution as the target (`sh 2> >(cat) -c '...'`, `eval 2> >(cat) '...'`, `echo 2> >(cat) '...' | sh`: the `(` frame drops the words before it); both found by the RT review, allowed on `main` as well. `< <(echo '...')` and `cat <<< '...' |` into a shell (plain `sh` as well), a relative path to the shell (`--entrypoint 'bin/sh -x'`, `./sh`; low priority), `docker container create --entrypoint eas ... IMAGE update` then `docker start` (start runs the stored command), podman's JSON entry point (`--entrypoint '["eas","update"]'`), an expansion as the entry point (`--entrypoint $B IMAGE update`), the runtimes not on the list (`nerdctl`, `finch`, which also miss the plain `nerdctl run IMAGE eas update`), `screen -X stuff` with the keys of a gated command and a trailing `^M` (the body then reads as the word `update^M`), and runners still not on the list, an open class.

`guard-outward-cli.sh` STRING WRAPPERS, FIXED 2026-11-27 (rows `SW`, `SW2` and `ND5f` in
`test-guard-outward-cli.sh`): a quoted string that a wrapper runs as code was one word to every
rendering (`cmd_bare` blanks it, `cmd_words` turns its spaces into `x`), so the outward command
inside was invisible. Measured ALLOW on `main`: `bash -c 'eas update'`, `sh -c "npm publish"`,
`eval 'eas update'`, `ssh host 'eas update'`, `su ci -c 'eas update'`, `script -q -c '...'`,
`env -S '...'`, `watch -n 60 'railway up'`, `flock F -c '...'`, `nodemon --exec '...'`,
`find . -exec sh -c '...' \;`, `parallel ::: '...'`, `trap '...' EXIT`, `bash <<< '...'`,
`echo 'eas update' | bash`, `echo eas update | sh`, `docker exec app sh -c '...'`,
`tmux send-keys '...' Enter` and nesting (`bash -c "ssh host 'eas update'"`). The hook now lists,
in one awk pass over the command as written, each quoted word whose value holds a space or an
operator and names a fast-path needle as a word, decides in bash whether a wrapper runs it, and
judges the bodies with itself in a child, two levels deep. The child can only add a deny, its
reason leads with the inner check's own text, and it does not honour the inline bypass.

Found by the review of that change and fixed with it (rows `SW2`): `$'...'` escapes
(`$'eas\x20update'`, `\145`), printf formats (`printf %s '...' | sh`,
`printf 'eas %s\n' update | bash`), pipes through filters and groups (`| tee x | sh`, `| (sh)`,
`| { sh; }`, `| source /dev/stdin`, `yes '...' | head -1 | bash`), an unbalanced body that
swallowed the bodies after it (each body must now parse on its own, `bash -n`), an inline
`ALLOW_OUTWARD_CLI=1` inside a body, `#` glued after `)` or a backtick (`echo $(true)#; ...`),
quotes inside a double-quoted `$( )`, an empty heredoc and `<<` inside `$(( ))`, a quoted
heredoc delimiter holding a space or `;`, ssh joining its trailing words
(`ssh host true '&&' '...'`) and `-o ProxyCommand=...`/`LocalCommand`, quoted or escaped wrapper
names (`'bash' -c`, `ev''al`), `bash +e -c` and `rbash`; and two false positives: needles match
as words, so `chicken breast` and `peas` no longer count, and heredoc text (a commit message, a
file written with `cat`) is not read as code. The confirmation review of that found the first
heredoc rule (read a body only when its own command named a shell) failing open, and fixed with
it (rows `SW3`): bodies are now read as code whenever the command names a shell or runner
anywhere (`cat <<EOF | sh`, `<<EOF bash`, `sudo -s <<EOF`, a script written then run) or a
heredoc never closes; `<<` inside `${ }`, `$[ ]` or arithmetic, a `$'EOF'` delimiter and a
continued `<<` line no longer open a heredoc bash never opens; `$((echo a); ...)` is lexed as
the commands bash runs; a word glued after `)` or a backtick (`$(true)bash -c`, `case x in x)eval`)
is judged both ways; the needle test drops `${...}`, `$(...)`, backticks and backslash-newlines
(`e${U}as update`); and the printf format filler is capped (a 3 KB format with 1000 arguments ran
past the timeout with mawk, row `ND5g`). A third review, which the owner asked for, found more
and they are fixed with it (rows `SW4`, `ND5h`): the needle test dropped a substitution inside
a body (`bash -c 'echo $(eas update)'`; it now matches the text as written or stripped); `$${`
and `$$[` stuck the brace counters; `#` after a subshell or case `)`, `a[1<<2]=5`, an ANSI-C
delimiter (`<<$'E\x4fF'`) and a heredoc line ending inside a quote or `$(` opened heredocs bash
never opens; an empty expansion between a wrapper and its body (`bash -c $(true) '...'`,
`bash -c $NOPE '...'`); `$( )` in the body of an unquoted-delimiter heredoc, which runs whatever
the quotes; a script run as `./x.sh`, through `$SHELL` or `$BASH`; an unclosed `${` repeated
40000 times (16 s with mawk) and 10000 heredocs on a continued line (11 s); and an over-denial:
a 1700-line script written to a file tripped the record cap, which now counts only strings in a
wrapper context (and is 5000). Still open from it: a run-time shell name
(`| "$(command -v bash)"`). The review also measured a child and a grandchild on 190 KB at 12.9 s with mawk; bodies
are now capped at 64 KB and 100 per command. Fails closed: a third nesting level, more than
5000 listed bodies, more than 400 wrapper-context evaluations, more than 100 bodies or 64 KB of
them, a body that does not parse, and the scan's `\001`/`\002` separators in the command. Cost:
a 55 KB `bash -c` body takes 1.4 s with gawk and 1.7 s with mawk. Over-reads, the safe
direction: a shell `-c` is read after any words of its simple command (`echo bash -c '...'`
denies), a pipe into a shell whatever its flags (`| bash -n`), and an ssh body after any words
(`ssh host echo '...'`). Still open: an option glued to its value (`su --command='...'`,
`bash -c'...'`), a body built at run time (`bash -c "$CMD"`, `eval "$(cat f)"`,
`sh -c '"$@"' _ eas update`), a wrapper inside a double-quoted substitution
(`echo "$(bash -c '...')"`), process substitution (`bash <(echo ...)`), an encoding the fast path
cannot see (`echo -e '\x65as update' | bash`, base64), `git -c core.sshCommand=...`,
`GIT_SSH_COMMAND`, `rsync -e`, Tcl bodies (`expect -c 'spawn ...'`), and runners not on the list.

### HIT IN REAL USE 2026-11-27 — the ND5 "under 5 s" timing rows in `test-guard-outward-cli.sh` flake on CI (#2114)

The first CI run of #2114 failed on two of the ND5 timing rows ("… in under 5 s") in
`.claude/hooks/test-guard-outward-cli.sh`. #2114 did not touch the hook, main was green, and a
re-run of the same head passed. The rows time with `date +%s` (whole seconds), so a run of about
4.1 s can read as 5 s; and a busy shared runner adds wall-clock time that the hook's own work does
not. The ND5e comment records 1.3 s under `LC_ALL=C` on a laptop, so the bound has room locally
but not on a slow runner. Not fixed. Options, none taken yet: time with a finer clock, or loosen the
bound to sit just under the hook's 10 s timeout, which is the limit the rows actually protect.

Hit again on 2026-11-29, four times in one day: the `Lint · Types · Patterns` job of #2134, #2140,
#2141 and #2147 failed on the same two rows ("ND5e 24850 ssh words before a merge without --auto:
the deny in under 5 s" and its `--auto` control). None of the four touched `.claude/hooks/`, and a
re-run of the failed job passed each time. Each cost a re-run and about 10 minutes before the
merge. FIXED 2026-11-30 (owner chose the looser bound): main itself failed the same two rows at
bbcc644, so all the ND5 timing rows (twelve, with the two ND5i rows from #2162) now pass at 9 whole seconds or less (`-le 9`), just under the
hook's 10 s timeout. Not caused by #2156: timed on this laptop (Homebrew bash 5.3.15, load 3), the
ND5e deny took 62.3 s on the hook before #2156 (ea080ca) and 63.2 s after it (bbcc644), and the
`--auto` control 124.4 s and 124.0 s. Still open: on that bash the ND5e/ND5f rows take far longer than
the 1.3 s the ND5e comment records, so the whole hook test file fails those rows locally at any bound
near the timeout; CI's runner is the reference. Not the bash version: the ND5e deny took 62.3 s under
`/bin/bash` 3.2.57 and 62.1 s under Homebrew 5.3.15 on the same laptop, and the full file there took
556 s on the ND5c control. Cause on that machine not found.

CAUSE FOUND 2026-12-02, laptop and CI separately (draft probe PR #2182, closed unmerged).

- **Laptop: macOS's text tools.** The hook ran on BSD `grep`, BWK `awk` 20200816 and BSD `sed`. CI
  runs GNU grep, gawk and GNU sed. On this laptop the hook alone (payload built in advance,
  `LC_ALL` irrelevant) took 7.0 s at 3000 words and 70.7 s at 24850. Under BSD grep the cost was
  dozens of `grep -oE` passes with large alternations over the whole command. With GNU grep it took
  11.6 s, the rest being the awk scanners (`cmd_bare`, `cmd_words`, the inert pre-pass), which grow
  quadratically under BWK awk. With all three GNU tools it took 1.6 s. A real command that size
  would have hit the live 10 s timeout, where the hook FAILS OPEN. FIXED: the hook now puts
  Homebrew's GNU `grep`/`gawk`/`gnu-sed` gnubin directories first on its PATH when they are
  installed, and they are installed on this laptop (`brew install grep gawk gnu-sed`). Without them
  it still runs on the system tools, at the old speed. The hook as of 6a6a95791 (2026-11-26) was
  already 3.5 s at 3000 words under BSD tools, so ND5e never had a margin on this laptop. Its "1.3 s
  under C" was a Linux figure.
- **CI: AWS-hosted runners.** `ubuntu-latest` now lands some jobs on AWS (`Cloud: AWS`,
  `us-east-1`, Intel Xeon 6975P-C) as well as Azure. On AWS the hook alone took 9.5 s on the
  ND5e deny and 9.9 s on its control in 20 of 20 runs, at a load of about 1.3. On Azure (AMD EPYC
  9V74 or 7763, Intel 8370C) it took 1.9–2.7 s in 100 of 100. Not `awk`/`jq` (the full test
  pipeline cost the same as the hook alone), not the `checks` job's earlier steps, not the image
  version. The `checks` jobs of the slow runs 46788484282 (attempt 1), 46795213449 and 46799129638
  all ran on AWS. Why that CPU is 4–5× slower on this input is not known. A probe matrix with
  `time` (user/sys) and a line profile there would settle it. Still open: ND5e can still flake on an
  AWS runner. A CI pass only shows the 9 s bound holds there if the job's `Cloud:` line says AWS.
  Settled 2026-12-03: see "CAUSE FOUND AND FIXED 2026-12-03" below.
- **Also found: on BSD tools the hook FAILS OPEN at random under parallel load.** With 8
  workers each running `nohup gh pr merge 12 --squash` 25 times, `main`'s hook (69eb6a811, BSD
  tools) returned a plain ALLOW 36 times out of 200, with nothing on stderr. The fixed hook
  (GNU tools) returned DENY 200 of 200. Run one at a time, both deny every time (the SW row 200 of
  200). This is the cause of the non-timing rows that flipped in the laptop's push gate on
  2026-12-02, different rows each run, and of verdict-diff reporting ALLOW→DENY on 6 `gh pr merge`
  rows here (it runs rows 8 at a time). Mechanism not found. Claude Code can run hooks and tool
  calls side by side, so a live fail-open was possible. Still open: a Mac without the Homebrew GNU
  tools keeps this behaviour.
- **Open: only this hook prefers GNU tools.** The gnubin PATH block sits in
  `guard-outward-cli.sh` alone. The other 12 hooks that source `lib/cmd-detect.sh` still run its
  awk/grep/sed on the BSD tools on macOS: `checkpoint`, `commit-verify`, `core-bare-guard`,
  `branch-preflight`, `drift-detect`, `drift-detect-update`, `nudge-dependency-add`,
  `merge-review-guard`, `git-safety`, `pr-verify`, `repro-outward-cli-corpus` and
  `pr-preflight-guard`. That is an engine CI never tests. Their inputs are small, so speed is not
  the issue; parity is. Fix: move the block into a shared lib (or the top of `lib/cmd-detect.sh`,
  before anything runs) so every hook picks it up. Each guard's verdict-diff must then run on the
  laptop with and without the GNU tools.

Hit again at the 9 s bound on 2026-12-02 (UTC): the `Lint · Types · Patterns` job of #2178 (todos
only, head ed7d74b06, run 46788484282 attempt 1) failed "ND5e control: the same words before an
--auto merge: allowed within 9 s". The answer was right (rc 0, no output), and the re-run passed.
That job ran on AWS (see above), as did #2180's failed run 46795213449.

Hit three more times later on 2026-12-02 (UTC), during one `/todo` run, all in the
`Lint · Types · Patterns` job and all on PRs that touch no hook: #2193 (head 991b77f96, run
47019499182 attempt 1) failed the `--auto` control row alone; #2197 (head cd31db148, run 47022542626) failed both ND5e rows on attempt 1 and again on attempt 2, and passed on attempt 3.
Every re-run that passed did so with no change to the PR. The runner provider was not read for
these runs. Still open, and now measured as costing a `--auto` PR two re-runs (about 20 minutes of
CI each) before it could merge.

Hit four more times on 2026-12-02 and 2026-12-03 (UTC), all in the `Lint · Types · Patterns` job,
none on a change to a hook, each read from the failed attempt's log: #2207 (head feabff2c6, run 47037773098) failed both ND5e rows on attempt 1 and again on attempt 2, and passed on attempt 3;
`main` at 1084ca4c5 (run 47098543206 attempt 1) failed both rows and passed on the re-run; `main`
at fc59cc685 (run 47119991841 attempt 1) failed the `--auto` control row alone, and its re-run was
cancelled; a draft probe branch (head 29e63334e, run 47138832071 attempt 1) failed the control row
alone and passed on the re-run. The runner provider was not read for these runs. Still open: the
flake now also turns `main` red, not only PRs.

CAUSE FOUND AND FIXED 2026-12-03 for the AWS runners (draft probe PR #2239, which became the fix).
A probe matrix with user/sys times and a per-line trace landed one job in 24 on AWS before the
fix and 8 in 40 after it.

- **Where the time went.** On AWS (Xeon 6975P-C, EC2 m8id.xlarge) the hook took 9.49 s on the
  ND5e deny and 9.92 s on its control, all of it user CPU at a load of 0.16. 8.57 s of the 9.5 s
  was three `grep -oiE` calls with the merge pattern (16 KB) over the one-line word renderings
  (150 KB): two in `_out_max_count` and the clause cut, 2.85 s each. The same three calls took
  0.2 s each on Azure and in a cloud session. `awk` was not the cause (with `mawk` the hook was
  slower on both), and the same tool versions ran on both providers (grep 3.12, gawk 5.3.2,
  glibc 2.43).
- **Why.** `-i` on a line that matches. grep finds the matching line with its DFA, then asks
  the regex matcher for the match's bounds. With `-i` the matcher works on its own case-folded
  copy of the line and moves what is left of that copy for every position a match could start
  at, so one long line costs time that grows with the square of its length: 14 ms at 25 KB,
  87 ms at 100 KB, 210 ms at 150 KB here, against 16 ms at 150 KB without `-i`. Why the AWS CPU
  pays 14 times more for those moves than the others was not measured (glibc's `memmove`
  tunables did not reproduce it elsewhere). The quadratic step is read from the timings and
  from glibc's regex source, not from a profile of grep itself.
- **Fix.** For a text over 4096 bytes the hook lower-cases the text and the pattern and
  searches without `-i` (`_out_grep_oi`, `_out_grep_oi_first`, `_out_grep_oi_own`, next to the
  GNU-tools block). Under the hook's `LC_ALL=C`, `-i` means "fold both sides", so the result
  is the same when lower-casing the pattern's text keeps its meaning; `_out_re_foldable`
  vouches for that (no backslash-letter, no `[:upper:]`/`[:lower:]`, no range other than
  `A-Z`, `a-z` or digits) and anything else takes the old `-i` search. Callers that read flags
  get each match cut from the original text by byte offset, so `--AUTO` does not become
  `--auto`; if a cut does not lower-case to what grep printed, the old search answers.
  Every `grep -o` with `-i` in the hook now goes through these helpers. After the fix the hook
  took 0.98 s (deny) and 1.45 s (control) on AWS in 8 of 8 jobs, and 0.86 to 1.58 s on the deny
  across all 40 (run 47209284990).
- **Rows.** ND5j in `test-guard-outward-cli.sh`: a `grep` shim on PATH counts `-o -i` calls on
  an input over 100 KB (none allowed), which reads the same on every runner, plus four rows on
  the case of the verb and of the flags behind 24850 words, and one timed row on many matches.
- **Caught in review, fixed before merge.** The first draft cut each match from the text in a
  bash loop, which copies the text once per match: a merge followed by 14000 `:gh pr merge;`
  words (182 KB) took the hook 22 s against 1.0 s on `main`, past the timeout. The cut is now
  one awk pass over the text (19000 matches in 0.06 s). The lesson is the usual one for this
  hook: a fix for one quadratic step was itself timed only on the input that showed the first.
- **Still open.** Texts of 4096 bytes or less keep the `-i` search, so nearly every row of the
  hook's suite and of verdict-diff exercises the old path; the new path is covered by the ND5
  rows only. The 12 other hooks that source `lib/cmd-detect.sh` were not checked for the same
  shape. `grep -qiE` and `grep -ciE` were not changed: they stop at the DFA and were measured
  at 8 ms on the same line. On a Mac with Homebrew's GNU grep the hook puts that grep ahead
  of the ND5j shim, so the count row sees no calls there and proves nothing. BSD grep's `-b`
  was not checked; a wrong offset falls back to the old search unless it lands on the same
  text in another case. That the helpers print what `grep -oiE` prints was checked by hand
  and by the reviewer (4000 random patterns, 96 padded commands on `main` and on the fix) and
  is not pinned by a row.
- **Found in the same review, on `main` too, FIXED 2026-12-04: many `gh api` calls passed the
  timeout at a small size.** 700 `gh api x;` clauses before `gh api -X DELETE repos/o/r`
  (6326 bytes) took 12.1 s on `main`; 700 reads and nothing else were ALLOWED after 10.4 s;
  3000 took over two minutes. A timeout fails open, so the DELETE would have run. The cost is
  the per-clause checks in every rendering and `_gh_api_minus`, which compares each clause
  with each other one; grep is not involved. Other verbs repeated 700 times stayed under 1 s
  (`gh pr view`, `npm run`, `eas whoami`, `railway status`).
  - **First cap, count only (above 50), was not enough; both reviewers broke it.** The cost
    follows calls times size. 50 calls of 3.8 KB in four renderings (189 KB) before a
    launcher-reached `eas update` took 10.9 s on the capped hook and on `main`: checks that
    come after the `gh api` block never ran. 50 reads with 3.9 KB arithmetic-expansion paths
    (195 KB) took 9.6 to 10.2 s and were allowed.
  - **Cap as merged: more than 20 calls, or calls times characters above 500000**, denied
    before the per-clause checks start. Both of those inputs now deny in under 2 s. The
    slowest inputs without a wrapper that the cap still lets through took 4.8 s here (2
    calls in 197 KB of substitutions; 4.1 s for that text with no call in it) and 2.7 to
    3.3 s (20 calls in 24 KB). 700 calls deny
    in 0.5 s in eight spellings (`&&`, newlines, `$(...)`, quoted substitutions, split quotes
    in either word, an `env` wrapper, a global flag).
  - **Those limits held per run of the hook, not per command; the confirmation review broke
    that.** A `bash -c '...'` body is judged by a second run and a `bash -c "..."` inside it
    by a third, each with fresh limits, and each finishes before the run above reaches its
    own. 2 calls in 196 KB at the top, 20 in the body and 20 in the body's body took 10.1 to
    10.4 s and were allowed (14.1 s with the machine busy). Now a run that reads wrapper
    bodies has a quarter of each limit (5 calls, 125000) and multiplies by the length of the
    whole command, handed down as `_OUT_SW_TOP_LEN`. That shape denies in about 1 s. The
    slowest three-level input still let through took 7.0 to 7.7 s (4 calls in 124 KB at the
    top, 1 in a 31 KB body, 1 in a 31 KB body's body: every level filled, not the top alone);
    that text takes 5.1 s with no counted call in it. Reviewed at the final head before the
    merge (#2239).
  - **FIXED 2026-12-06 by a longer timeout: the 2.3 s of margin on that shape.** The two
    limit changes recorded here first (a lower body limit, charging the child for top plus
    body length) were measured and do not help: a body limit of 32 KB in place of 64 KB took
    the slowest allowed shapes from 6.0 to 6.7 s down to 5.4 to 6.3 s, and shapes of 31 KB
    and 63 KB in all still took 5.1 to 6.5 s. The cost is per run of the hook, not per byte:
    `gh api x` (9 bytes) takes 0.9 s, the same call in a `bash -c` body 1.7 s, and one in
    each of three levels (47 bytes) 3.2 s, spread over some hundreds of `grep` calls with
    long patterns. So this hook's timeout in `.claude/settings.json` is 30 s in place of
    10 s; the slowest allowed input found (7.7 s) is a quarter of it. No verdict changes,
    and the timed rows keep their 9 s bounds. The 0.9 s per run itself, CUT 2026-12-06 to
    0.65 s: 19 of the launcher greps (`eas`, `railway`, `npm publish`, `update:` reached
    through npx and friends or a path) each compiled a regex of several KB, 0.4 s in all, on
    every command that reached them. Each group needs its binary name as one run of letters in
    the text, so a bash substring test now skips the groups whose name is absent (verdict-diff:
    no row changed). Still open: the remaining 0.65 s, spread over about a hundred smaller
    `grep`/`awk` calls, none above 50 ms.
  - **Fixed in the follow-up: the first run handed down a `_OUT_SW_TOP_LEN` already in its
    environment** in place of its own length. With the value 1 there, 2 calls in 172 KB over
    5 and 5 were allowed after 7.8 to 8.0 s. A command's own text cannot set the variable and
    nothing in the harness does. The first run now always hands down its own length.
  - **Fixed with it, on `main` too: a depth already in the environment.** `_OUT_SW_DEPTH` is
    the hook's own count of wrapper levels, and each reader took an outside value its own
    way. With 0999999999999999999999 there, `bash -c 'gh api -X DELETE repos/o/r'` was
    ALLOWED: the value passed a digits-only check, the arithmetic for the next level failed,
    the run that reads the body never started, and its empty output was read as nothing to
    deny. With 00 and a small `_OUT_SW_TOP_LEN`, the run counted as "not the first" and
    handed the small length down (1 call in 100 KB over 5 and 5: allowed, 7.8 s). Now any
    value but 0, 1 or 2 reads as 2, where a wrapper is refused, settled once before the
    first reader; and a body run that exits non-zero (it did not start, it crashed, it was
    killed, jq failed in front of it) is a deny. As with the length, only the hook's
    environment can set it, not a command's text. Rows ND5l (twelve).
  - **FIXED 2026-12-06, on `main` too (security check of that fix): a body run that ended
    early but exited 0 was read as "nothing to deny".** The first run looked for
    `"permissionDecision": "deny"` with a space, which is what `deny()` prints through jq.
    The body run's two fallback denies (the "hook ended before it reached a decision" trap,
    and the no-jq branch) print compact JSON without the space and exit 0. Measured: TERM,
    HUP, PIPE, USR1 or ALRM sent to the body run alone, and a wrapped DELETE was allowed;
    the same with a jq that fails only inside the body run's `deny()`, and with a body run
    that prints nothing. Now a body run prints one fixed line (`guard-outward-cli: judged`)
    when it has read its command and found nothing to deny, and the run above takes only
    that exact line as an allow: a deny in either spacing is carried up with its reason, and
    silence or any other text is the "did not finish" deny. Rows ND5m (nine, one of them on
    the timeout). Still open
    and accepted: with `_OUT_SW_DEPTH` 1 or 2 already in the hook's environment, the first
    run itself prints that line on an allow (plain text on stdout with exit 0, which the
    harness does not read as a decision); and a `bash` or `jq` first on PATH that prints
    that line for the body run is still believed, as any replaced tool is.
  - **FIXED 2026-12-06, on `main` too (security review of that fix): a replaced `awk` or
    `sed` allowed a mutating call with no wrapper at all.** With an `awk` first on PATH that
    exits 0 and prints nothing, or a `sed` that exits 1, `gh api -X DELETE repos/o/r` was
    allowed in silence: the awk blanked the command in the inert-line pass, so the
    empty-rendering check saw an empty command; the sed emptied the list of `gh api` clauses.
    Now, once a command is past the fast path, one fork checks `awk`, `sed` (`-E` and `-n`),
    `grep -oE` and `tr` on a known input; a tool that answers wrong (or a missing sed, grep or
    tr) sends the command to the crude smell test the other degraded paths use, and to a deny
    when that test cannot smell a known `eas update` either (it is grep too). A missing awk
    keeps its own path (the no-awk rows). Its security review found, on `main` too, and the
    change fixes: a grep that answers the small check and fails (exit 2, read as "no match")
    on a long pattern or on `-i`, so grep is checked again with `-i` on the hook's largest
    pattern (56 KB, one grep, about 25 ms); and an awk that prints junk for the inert-line
    pass alone, so that pass is skipped on a command with no `<<` and no `-h` (where it
    changes nothing) and its result must keep the command's line count. Rows ND5n (eleven).
    Still open, the replaced-tool class: a tool that answers the known inputs right and
    other inputs wrong (for example a sed that fails only on the clause-list program, or an
    awk that forges the inert-line pass on any command holding `<<` or `-h` with the same
    line count: `-h` is a plain substring, so a one-line `gh api ... --hostname github.com`
    with an awk that prints `x` for that pass alone is allowed, measured by the confirmation
    review) is believed, as a replaced `bash` or `jq` is. A closer check was proposed and
    not done: each changed line may only lose a heredoc body or a help-only clause turned
    into `true`. No command text replaces a tool on the hook's
    PATH.
  - Rows ND5k (seventeen), corpus row `lp-site-apicount` (21 reads).
  - Still open: none of this was timed on the slow AWS CPU. The count is the largest any
    rendering holds and a call inside a substitution can count twice, so the 20 can fire
    from 11 real calls. A text loop (`for e in ...; do gh api "$e"; done`) is one occurrence
    and is not capped, which is right for the hook's cost. The limits are tuned to the two
    shapes the reviewers found; a third shape with a higher cost per call was looked for
    (long `-f` and `--jq` values, heredocs, comments, wrappers: all 2 to 4 s at 50 calls
    before the cap) and not found.
- **Open: the offset cut assumes bash indexes `${1:off:len}` by byte.** True under the hook's
  `LC_ALL=C` on bash 5.2 (checked with multibyte text before the match). macOS `/bin/bash` 3.2
  was not checked.

### HIT IN REAL USE 2026-11-26 — the codify skill's routing command runs the tsx CLI, which fails with listen EPERM in a sandbox (todo archive `P3-2026-11-26-reviewer-agents-cannot-load-rules-tsx-eperm.md`)

`npx tsx <file>` starts the tsx CLI, which opens an IPC pipe at
`/tmp/claude-501/tsx-501/<pid>.pipe`; a sandboxed Bash call is refused:
`Error: listen EPERM: operation not permitted /tmp/claude-501/tsx-501/54847.pipe` (reproduced
2026-11-29 with the sandbox on). Plain `node` runs `scripts/lib/path-domains.ts` with Node 24's
built-in type stripping and needs no pipe (the file has no imports): `node --no-warnings
scripts/lib/path-domains.ts --typescript-crosscut server/lib/ai-safety.ts` printed `api,
architecture, security, typescript` in the same sandbox. The review dispatch template
(`docs/AI_WORKFLOW.md`), the five reviewer agents and `todo-executor.md` Step 3b now use that
form. Not fixed: `.claude/skills/codify/SKILL.md` Step 1 (line 62) is write-protected and still
says `git diff <resolved-range> --name-only | xargs npx tsx scripts/lib/path-domains.ts --routing
--typescript-crosscut`. Replacement: `git diff <resolved-range> --name-only | xargs node
--no-warnings scripts/lib/path-domains.ts --routing --typescript-crosscut`. (`--no-warnings` only
hides the MODULE_TYPELESS_PACKAGE_JSON notice on stderr; stdout is the same without it.)

### Constructed 2026-12-02 — a backslash before or inside a gated tool word gets past `guard-outward-cli` (surfaced by #2184's verdict-diff)

`\gh pr merge 12 --squash` is ALLOWED. To bash that is a plain `gh pr merge` without `--auto`: a
leading backslash only stops alias expansion, the "alias-bypass idiom". The same holds for a
backslash inside the word (`g\h pr merge 12`) and for other gated tools (`\eas update`). All three
were measured ALLOWED on `main` at 9eaa80cc5 (GNU tools), while the unescaped `gh pr merge 12
--squash` denies. `\gh pr merge 12 --squash` was also ALLOWED on the hook before #2184 (BSD tools),
so the tool set is not the cause. #2184's verdict-diff listed the leading-backslash row under
STILL OPEN for seed #4, at both base and head.

Already known in the hook itself. The header's QUOTED COMMAND WORDS note
(`.claude/hooks/guard-outward-cli.sh`, "Residual, BACKSLASH forms only") says a verb split by a
backslash (`e\as update`) or prefixed by one (`\gh pr merge`) is still missed, because the
renderings hide an escaped character rather than unescaping it. The wrapper-name form
(`n\ice eas update`) is listed with the string-wrapper entry above.

**FIXED 2026-12-06 (rows `BS`).** `lib/cmd-detect.sh` gained `cmd_unescape`, which removes each
backslash bash removes before a word character (`[A-Za-z0-9_./:@%+,=-]`) and keeps every `\\`
pair, so `\\gh` stays the command `\gh` and only the third of `\\\gh` goes. A backslash before a
space, separator, quote, `$`, backtick or newline stays. It is quote-blind, so it also removes one
inside quotes, where bash keeps it: a quoted span is one token in every rendering, and a quoted
body handed to `bash -c` is unescaped by the inner shell the same way.

- `guard-outward-cli.sh` adds `$WORDS_UNESC`, the deep rendering of that text. Every reader of
  the comment-blind renderings reads it too: `$WORDS_SCAN`, `_out_max_count`, `scan_renderings`,
  `gh_pr_clause_has_repo` and the `gh api` cuts. It is never `$WORDS`, so it can only add denies.
  All three forms above now deny, and so do `\npm publish`, `\railway up`, `\gh api -X POST`,
  `gh api -X P\OST`, `--ad\min`, `-\R`, `bash -c` with a `\gh` body in either quote and
  `n\ice eas update`. `\gh pr merge 42 --auto` denies too: the carve-out reads `$WORDS`, where
  the merge is hidden, so it is not granted (the restrictive direction, for a spelling the
  `/todo` pipeline never types). Controls stay allowed: a quoted mention, `\\gh`, `\gh pr view`,
  `printf` escapes, `\ls`.
- `merge-review-guard.sh` was open the same way, and that was worse: `\gh pr merge 42` merged
  with no review record (allowed on `main` at d0a3de30). It now reads the unescaped command in
  place of the raw one. That is sound because the change only removes a backslash before a word
  character, so no separator or quote is added or removed (it can expose a `$` expansion, `$\HOME`,
  and it removes a backslash bash keeps inside quotes; neither moves a command boundary). It also makes the ref the
  number gh gets (`4\2` is 42).
- Cost: 9000 `\gh pr view` clauses take 1.41 s against 1.16 s on `main`; a 140 KB run of `\g`
  takes 0.15 s.
- Not changed: the other guards that source the lib (`git-safety.sh`, `nudge-dependency-add.sh`,
  `pr-verify.sh`) do not call `cmd_unescape`, and their backslash forms were not measured. They
  are the next place to look.
- Its security review found a command whose every character is escaped (`\n\p\m \p\u\b\l\i\s\h`,
  allowed on `main` too): the renderings blank, and the empty-rendering exit allowed before the
  unescaped rendering was computed. It now runs on when the unescaped text does not blank.
- Not covered: ANSI-C quoting (`$'\x67'h pr merge 12`). `guard-outward-cli.sh` denies it, but
  `merge-review-guard.sh` allows it on `main` and here, so under `ALLOW_OUTWARD_CLI=1` it merges
  with no review record (security review of rows `BS`). Decoding `$'…'` in `cmd_unescape`, or
  refusing a merge whose command holds `$'`, would close it.
- FIXED 2026-12-06 (rows `ZE`), found by the same review: in zsh, a leading `=` expands a word to
  the command's path, so `=gh pr merge 12`, `=eas update` and `=npm publish` run the gated tool.
  Both hooks allowed them. `lib/cmd-detect.sh`'s `cmd_norm_words` now drops a leading `=` before a
  name character at a word start (after a space, a separator or a quote): `guard-outward-cli.sh`
  adds it to its unescaped rendering (deny-only), and `merge-review-guard.sh` reads the command
  through it. Under bash `=gh` is a command that does not exist, so this only over-reads there.
  Still not run in zsh (not installed in the cloud container); the rows test the hooks' reading.
  Its security review (rows `ZE2`): the first version read `gh pr merge =42` in
  `merge-review-guard.sh` as PR 42, while bash passes `=42` to gh as a branch name, so a branch
  named `=42` could be merged on #42's review record. That guard now refuses any merge holding a
  word that starts with `=`. A zsh glob qualifier (`=eas(:A) update`) is dropped with the `=`.

### HIT IN REAL USE 2026-12-02 — `test-inject-patterns.sh` `check()` fails a passing row with SIGPIPE on a slow runner (#2190)

The `Lint · Types · Patterns` job of #2190 (head 6021a2280, run 47017718999 attempt 1; the PR
changes `scripts/` only, no hook) failed one row of `.claude/hooks/test-inject-patterns.sh`:
"`.github/workflows → architecture rules`", with `echo: write error: Broken pipe` on stderr. The
hook's output was right. The re-run (attempt 2) passed with no change to the PR.

Cause, read from the file and not reproduced locally: `check()` tests its pattern with
`echo "$combined" | grep -q -- "$pattern"` and the file runs under `set -uo pipefail`. `grep -q`
exits at its first match; when `$combined` is larger than the pipe buffer and `echo` is still
writing, `echo` dies of SIGPIPE, the pipeline's status is 141, and the `if` counts a match as
FAIL. This is the shape in
`docs/solutions/logic-errors/pipefail-echo-grep-condition-fails-open-via-sigpipe-2026-06-27.md`,
here in a test helper, where it fails a passing row instead of opening a guard. Which rows can
hit it depends on the size of the injected rules text, so it grows as `docs/rules/` grows.

Not fixed. The fix is a here-string in `check()` (`grep -q -- "$pattern" <<<"$combined"`), which
has no writer to kill. The same shape is wider than this helper: 18 lines across
`.claude/hooks/test-*.sh` match `echo "$var" | grep -q` (counted with
`grep -rn 'echo "\$[a-z_]*" | grep -q' .claude/hooks/test-*.sh | wc -l` on main at c5b2583fe);
which of them see output large enough to hit it was not measured.

### HIT IN REAL USE 2026-12-03 — a Claude Code cloud session cannot merge any PR: both merge routes are refused (#2211)

#2211 (one line of `CLAUDE.md`) was reviewed on its final head, green on all checks, and the
owner had said "Merge". Neither route worked, and the owner merged in the browser:

- The `gh pr` merge subcommand is GraphQL, which a cloud session is refused (HTTP 403). Both
  guards passed the command; GitHub did not.
- The REST route (`PUT repos/{owner}/{repo}/pulls/<n>/merge` through `gh api`) is denied by
  `merge-review-guard.sh` with "could not resolve a PR number": that guard resolves a PR only
  from the `gh pr` argument shape and deliberately never out of a URL path (its comment at the
  endpoint check records five fail-open shapes from attempts at a path parser).

The 2026-11-23 fix (#1985) made the guard able to READ a PR from a cloud session; it did not
give that session a merge command the guard could resolve.

**FIXED 2026-12-03 (branch `claude/elegant-bohr-alz3bv`).** `scripts/gh-pr-merge-rest.sh
<n> --sha <head sha>` is the cloud merge route. It takes the PR number as an all-digits
argument (nothing is parsed from a path), requires `ALLOW_OUTWARD_CLI=1` like an immediate
merge does under `guard-outward-cli.sh`, refuses a set `GH_REPO`, requires the PR to be open,
not a draft, `mergeable_state: clean` and its head to be the given sha, runs
`merge-review-guard.sh` on the canonical squash-merge payload for that number, and merges over
REST with `sha=` only when the guard's answer is a clean allow (rc 0, and no output or one JSON
object with no decision other than `allow`). The guard runs without `SKIP_MERGE_REVIEW` and
`REVIEW_STAMP_ROOT`. The guard's detectors are unchanged; only its ref-less deny message gained
a pointer to the script. Tests: `scripts/__tests__/gh-pr-merge-rest.test.ts` (stub `gh` and
stub guard; deny, ask, unreadable output, non-zero exit and a missing guard all refuse before
any PUT; one row runs the real hooks tree and pins that the guard reads the script's payload
as a merge of that PR).

Why the mergeable check is in the script: the `gh pr` merge subcommand refuses a blocked PR
client-side, the REST route does not, and the cloud session's token is a repository admin. On
2026-12-03 `main` had `enforce_admins: true`, so GitHub would refuse a red PR anyway; the check
keeps that true if the setting is ever switched off.

Still open:

- **The script is not itself seen by either guard.** A hook reads the Bash command text, and
  `bash scripts/gh-pr-merge-rest.sh 7 --sha …` carries no merge shape, so the gate runs because
  the script calls it, not because a hook fired. Any other script that calls the REST merge
  route is equally unseen: the hooks read command text, not what a script file does (measured
  2026-12-03: both guards allow the script's command line, with and without the prefix).
- **Constructed 2026-12-03 (security review of this change); FIXED 2026-12-06 (rows `GR`), in
  the hooks and not in the script: a `GH_REPO=` prefix on a typed merge.** `ALLOW_OUTWARD_CLI=1 GH_REPO=a/b`
  in front of the `gh pr` merge of number 7 is not denied by `guard-outward-cli.sh` (measured:
  rc 0, no output), and neither hook nor `lib/cmd-detect.sh` reads `GH_REPO` at all. gh fills
  the repository from that variable, so `merge-review-guard.sh` would classify THIS checkout's
  PR 7 while gh merges `a/b`'s. `--repo`/`-R` is refused; the environment spelling is the same
  retarget unrefused. The second half (what the merge guard then answers) was reported by the
  reviewer with a stub gh and not re-measured here. The owner decided to fix it.
  - Fix: both hooks now treat GH_REPO as a retarget when a rendering SETS it (`GH_REPO=…` alone
    or after `export`/`env`/`declare`; `export`, `declare`, `typeset`, `local`, `readonly` or
    `read` followed by the name; `printf -v GH_REPO`), or when `GH_REPO` is already in the hook's
    environment, which the Bash command inherits. A mention does not count: a heredoc PR body,
    a comment, a file name or `--body $GH_REPO`. The first version matched any whole word and
    denied this repo's own heredoc PR-body form; the code review caught it. Over-reads, the safe
    direction: `echo GH_REPO=x` and a heredoc body line holding `GH_REPO=` deny.
  - `merge-review-guard.sh` refuses the merge with its own message, before any classification.
    Measured on `main`: the prefixed merge of 7 was denied only because PR 7 here had no review
    record; with one it would have been allowed.
  - `guard-outward-cli.sh` adds the same test to the two `--repo`/`-R` denies: the merge carve-out
    and `gh pr create/comment`. Those messages now name GH_REPO.
  - A quoted mention is one token in those renderings. Another variable (`MY_GH_REPO`) does
    not count.
  - Its security review found a brace list building the name (`export GH_REP{O=a/b,X=1}`,
    `export GH_REP{O,X}=a/b`, `env G{H,X}_REPO=a/b gh …`; allowed on `main` too). A brace list
    in an argument of a setter, `env` or `printf` now counts as a setter (`echo {a,b}` and
    `mkdir -p d/{a,b}` do not). The `env` form allowed in `guard-outward-cli.sh` for the
    reason in the next bullet, fixed since; `merge-review-guard.sh` refused it.
  - **FIXED 2026-12-06 (rows `EB`) in `guard-outward-cli.sh`: `env` followed by a brace word hid
    the next command from every command-position match.** `env A{,B}=1 eas update`,
    `env {A,B}=1 gh pr merge 7` and `env A{,B}=1 npm publish` all allowed, while
    `env A=1 eas update` denied. bash expands the braces into ordinary `NAME=value` words, which
    `env` sets before running the command, and `_OUT_WRAPPER_WORD` reads an assignment only as
    `[A-Za-z_][A-Za-z0-9_]*=`. Rather than widen that constant (hash-pinned, and read by the
    count and `--auto` clause extractors, where widening is not monotone-safe), `cmd_norm_words`
    rewrites a brace-built assignment to `XB=` in the unescaped rendering, which only adds
    denies; `$WORDS` is untouched, so `env A{,B}=1 gh pr merge 42 --auto` is not granted the
    carve-out. `merge-review-guard.sh` already refused the brace form after `env` through the
    GH_REPO brace check, and now reads the command through `cmd_norm_words` too (its GH_REPO
    check reads the text before the rewrite, which drops the built name).
    Its security review (rows `EB2`) found the brace rule too narrow: `env` takes ANY argument
    holding `=` as an assignment (`env A.=1`, `env A{,-B}=1`, `env 'A{,B}=1'`, `env X{=1,=2}`,
    allowed on `main` too). `cmd_norm_words` now walks `env`'s arguments instead: options
    (`-u NAME`, `-C DIR`) are skipped, and every `=` word with a non-name before the `=` gets
    `XB=` in front until the first word with no `=`. Its confirmation review caught the first
    version re-adding unpaired quotes by counting, which opened a quote in `"a'b"x=1` and let
    `echo env "a'b"x=1; gh pr merge 42 --auto` through `merge-review-guard.sh` with no review
    record (denied on `main`). The word is now prefixed, never cut, and that guard also asks the
    text before the rewrite whether a merge exists.
  - Not covered, found by that confirmation review (all allowed on `main` too):
    - **FIXED 2026-12-06 (rows `QG`): `cmd_gh_pr_ref` dropped a quoted piece glued to the PR
      number (Critical).** `gh pr merge "1"42` resolved to PR 42 while bash passes `142`;
      `'1'42`, `"4"2`, `4"2"` likewise, and `"="42` / `$'='42` resolved to 42 while bash passes
      `=42` (a valid branch name), so a merge could run on another PR's review record. The ref
      is now also read from `cmd_words_deep`, which keeps the word whole as bash passes it, and
      the function refuses when the two disagree (merge-review-guard then denies it as
      unresolvable).
      Its security review (rows `QG2`) found three more shapes in the same function where the
      PR gh merges is not the one classified (all on `main` too), now refused from the same
      word rendering: an unquoted `#42` (a shell comment, so gh merges the current branch); a
      quoted value flag (`"-t" 42`) or a short cluster ending in one (`-dt 42`) before the ref,
      which takes it as its value; and a quoted `"-R" o/r` / `"--repo=o/r"` in the clause,
      which retargets another repository.
    - FIXED 2026-12-07 (rows `AC`/`AC2`; High, found by the confirmation review of `QG2` and
      widened by its own security review): a flag that neither rendering shows. merge-review-guard
      classified PR 42 while gh got `-R o/r` / `--repo o/r` (another repository) or `-t 42` (the
      current branch's PR) for: ANSI-C strings (`42 $'\x2dR' o/r`, `42 --re$'\x70'o o/r`,
      `-$'\x74' 42`); variables (`-$X 42`, even a bare `42 $R o/r`); a substitution that builds
      the flag (`42 -$(echo R) o/r`, `42 $(echo x-Rx|tr -d x) o/r`); a brace list
      (`42 {-R,o/r}`); a glob, given a file named `-R` (`42 -? o/r`, `42 -[R] o/r`); and a
      backslash (`42 \-R o/r`, `-\R`). `cmd_gh_pr_ref` now refuses when the raw text from the
      first `gh` on holds `$` before a quote, brace, name, special parameter or `(`, two
      backticks, or a backslash in a word that starts with `\-` or with a dash; or when cmd_bare's
      rendering of the clause holds an unquoted brace or glob character. A merge inside one
      substitution (`echo "$(gh pr merge 42)"`, backticks too) still resolves. Over-refuses the
      safe way: a `$` in a quoted `--body` or anywhere later in the command
      (`gh pr merge 42 && echo $HOME`), and a quoted value word like `"-\R"`.
    - FIXED 2026-12-09 (rows `EV`/`EV2`; found by the confirmation review of `AC2`, widened by
      its own security review): `eval` re-parses the words, so a quoted brace list, glob or
      escape that is inert in the first parse became active: `eval gh pr merge 42 "{-R,o/r}"`,
      `eval gh pr merge 42 "\\-R" o/r` and `eval gh pr merge 42 "-?" o/r` resolved 42 while
      gh got `-R o/r`. So did an eval that bash builds by expansion (`${E:-eval}`,
      `$'\x65val'`, `e{v,v}al`, `ev${X}al`, `e?al`, a line continuation inside the word), and an
      argument appender (`echo -R o/r | xargs gh pr merge 42`, `xargs -a f`, `parallel`).
      `cmd_gh_pr_ref` now refuses when the text before the last `gh` (less trailing blanks and
      one `$(` or backtick that opens the merge's own substitution) holds any `$`, backtick,
      brace, glob or extglob character or a line continuation, or, with backslashes and quotes
      removed, a word whose last path component ends in `eval`, `xargs`, `parallel`, `watch`,
      `ssh`, `fd` or `fdfind` (optionally with a dotted suffix), so `/usr/bin/xargs`, `gxargs`,
      `xargs.real`, `watch gh pr merge 42 '"-R"' o/r` and `ssh h gh ...` refuse too (rows
      `EV3`, from the confirmation review). Extglob operators after the `gh`
      (`42 -@(R) o/r`, `+(-R) o/r`, `-!(x)`) refuse with the other glob characters.
      Over-refuses the safe way: `echo eval; gh pr merge 42`, `cd "$D" && gh pr merge 42`,
      `[ -f x ] && gh pr merge 42`, and `echo $HOME; gh pr merge 42` (an AC control flipped to
      a refusal). Scanning only the last command would need a cut at a separator, and an
      unquoted `;` can sit inside one word (`e${X#;}val`, `ev$(:;)al`), so the cut would hide
      the eval. The two items it left open are FIXED by rows `WR` below.
    - FIXED 2026-12-12 (rows `WR`; the open items of `EV`): an alias set on an earlier line of the
      same command (the Bash tool runs with `expand_aliases` on) and a re-parsing or appending
      tool outside the `EV` list (`mywrap gh pr merge 42 "{-R,o/r}"`, also quoted) resolved 42.
      `cmd_gh_pr_ref` now refuses when the word `alias` appears before the last `gh`, and reads
      the simple command holding the resolved `gh` from the word rendering: only assignments, a
      glued redirect (`2>c`), `if`/`then`/`else`/`elif`/`do`/`while`/`until`/`time`/`command`/
      `builtin`/`exec`/`nohup`/`sudo`/`env`, and `timeout`/`nice` with their options and numbers
      may stand before it. Any other word refuses. Its security review (rows `WR2`) closed three
      ways round the segment cut (`mywrap &>/dev/null gh ...`, `mywrap ! gh ...`,
      `mywrap >(cat) gh ...`: the `&` of a redirect is folded before the cut, `!` counts only as
      the segment's first word, and `>(`/`<(` refuse), held a redirect to an all-digit fd and a
      timeout/nice value to one real number (`9w>x gh`, `timeout 5 9 gh` ran a command named 9w
      or 9), and refuses what rebinds a later name in the same command: a function definition
      (`gh() ( ... ); gh pr merge 42`), `hash`, `source`, `.`, `function` and a `PATH=`
      assignment. Its confirmation review (rows `WR3`) added a here-doc opener before the gh (a
      body line read as its own merge: `tr 4 9 <<EOF | sh` + `gh pr merge 42` ran
      `gh pr merge 92`), the word PATH in any form (`read PATH`, `printf -v PATH`,
      `for PATH in`), `enable` and `trap`, and folds redirect `&`/`|` away instead of to a
      placeholder letter (a command named `R` passed; `>& gh ...` made gh a redirect target).
      Over-refuses the safe way: `sudo -u bob gh ...`, `timeout -s KILL 5 gh ...`,
      `timeout -k 5 10 gh ...`, a spaced redirect `2> c gh ...`, a harmless sourced file such as
      `cd ./x; . ./env; gh ...`. Not covered: an alias or function from the user's own shell
      profile that redefines one of the allowed words (the profile is the user's, not something a
      command in the session sets), `cd <other> && gh ...` (already recorded as the cwd residual),
      and a second merge inside a quoted string another command runs
      (`sh -c 'gh pr merge 99'; gh pr merge 42`): cmd_bare blanks the
      quoted span, so only the visible merge is counted. Refusing that class means refusing any
      quoted `gh pr merge` mention, which is an owner decision (found by the `WR2` confirmation
      review, on `main` too).
    - Cosmetic, fails closed (found 2026-12-12 while writing rows `WR`): `(cd x; gh pr merge 42)`
      resolves the ref as `42)`. merge-review-guard denies any ref that is not all digits, so the
      merge is refused as unresolvable rather than misclassified.
    - Over-refusal from `QG2` (the safe direction): the `--repo`/`-R` scan reads the word
      rendering, where a quoted value with no space stays one word, so `42 --body "--repo"`,
      `42 --body "-R"` and `42 --subject "-Rx"` now refuse. Skipping the word after a known value
      flag would fix it. Pre-existing and unchanged: a merge whose `--body` is a heredoc
      substitution always refuses (`$(cat <<'EOF' …)` holds quotes), so multi-line merge bodies
      need `--body-file`.
    - env option bundles and BSD options in the arg walk: `env -iu X A.=1 eas update`,
      `-vu X`, and macOS env's `-P DIR`, `-L USER`, `-U`, `-S`, and GNU 9.5's `-a NAME` all take
      a word the walk does not skip. Treating a short-option bundle ending in u, C, P, L, U, S
      or a as taking the next word would close it.
    - A quoted `env` (`"env" A.=1 eas update`, `e"nv"`) does not start the walk
      (`guard-outward-cli.sh` only; `merge-review-guard.sh` still sees the merge).
    - More than one zsh glob qualifier, or one with spaces (`=eas(:A)(:A) update`,
      `=eas(e:'true; true':)`), keeps the command hidden. Not run in zsh.
    - `merge-review-guard.sh` allows a merge built with `${IFS}` or a brace list inside a
      substitution (`gh${IFS}pr${IFS}merge${IFS}42`, `$({gh,pr,merge,42})`).
  - Still not covered: the other guards use `lib/cmd-detect.sh`'s `_CMD_POS_PREFIX`, which has the
    same assignment shape, so `env A{,B}=1 <command>` hides the command from them. Not measured
    guard by guard.
  - Not covered: a name built at run time, so the word never appears in the command
    (`v=GH_; export "${v}REPO=a/b"`, or `eval` of a built string). Not measured.
  - Not covered, found by the same review (allowed on `main` too): git's own retargets.
    `GIT_DIR=<other>/.git`, `GIT_WORK_TREE`, the `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/
    `GIT_CONFIG_VALUE_n` and `GIT_CONFIG_PARAMETERS` forms, `GH_HOST`, and a `cd <other checkout>
&&` in front of the merge all make gh pick another repository, while `merge-review-guard.sh`
    classifies this checkout's PR of that number. The reviewer measured gh calling another
    repository's API under `GIT_DIR` and `GIT_CONFIG_*`. `cd /tmp/o && gh pr merge --auto 12`
    passes `guard-outward-cli.sh` (the carve-out) and reaches the merge guard with this
    checkout's PR. Treating these like GH_REPO, and a `cd`/`pushd` before a merge as a retarget,
    would close it.
  - Not covered, found by the same review (on `main` too): `merge-review-guard.sh` is slow on
    large input, and the cost grows roughly with the square of its size, inside `cmd_gh_pr_ref`.
    Measured: 40,000 backslashes before a merge took 7.3 s, and 30,000 lines ending in `\`
    took 23.5 s, past the hook's 20 s timeout; the hook's TERM handler then writes its
    "ended before a decision" deny, and whether Claude Code reads that after its own timeout was
    not checked. `guard-outward-cli.sh` caps size and lines; this guard does not. A size cap
    before `cmd_gh_pr_ref`, denying above it, would close it.
- **In a linked worktree the script runs that worktree's copy of the guard**, not the project
  directory's copy a hook run uses, so a branch that edits the guard is judged by its own edit.
  One checkout in a cloud session, so no difference there.
- **`SKIP_MERGE_REVIEW` does not apply to this route.** The script removes it from the guard's
  environment so a caller cannot self-authorize by prefixing it. An emergency skip from a cloud
  session means merging on the GitHub page.
- **No `--auto`, no `--delete-branch`.** The script merges now or refuses. Arming auto-merge
  from a cloud session (`PUT …/pulls/<n>/ccr/auto_merge`) is a mutating `gh api` call that
  `guard-outward-cli.sh` denies without `ALLOW_OUTWARD_CLI=1` and that `merge-review-guard.sh`
  does not classify (its endpoint test is `pulls.*merge`, which `auto_merge` matches, so it
  takes the same ref-less deny). `/todo`'s auto-merge step therefore still cannot run there.
- **Opening a PR from a cloud session** is `gh api … /pulls` with an implicit or explicit POST,
  which `guard-outward-cli.sh` denies without `ALLOW_OUTWARD_CLI=1`. With the prefix it works
  (the hook allows it); whether the session's permission classifier also allows it depends on
  the owner having asked for the PR. Not changed here.
- **Exercised against GitHub once, on the allow path only.** #2232 (this change) was merged
  from a cloud session with the script on 2026-12-03: exit 0, squash commit d0768f0f, head
  pinned to bca023cf, the guard answering with its silent allow (not the exempt note). A real
  guard deny, a moved head and a non-clean PR have only been run against the stubs.

### Constructed 2026-12-07 — merge-review-guard takes about 10 s on 48 KB of words before a merge, the hook timeout (security confirmation review of rows `GA2`)

Measured on `main` and on the `GA2` head alike, so not caused by that change: one segment of
ordinary words ahead of the merge grows about threefold per doubling. `ab ` 16000 times then
`gh pr merge 5` took 10.7 s; `2>c ` 12000 times then the merge, 9.0 s; `a=b>c ` repeated took
0.9/2.2/6.8 s at 12/24/48 KB (head 0.9/2.2/6.4 s), and both trees passed 20 s at 200 KB. A
timeout fails open, so the guard's review-record check is skipped. `guard-outward-cli.sh`
still denied the 200 KB merge on both trees, so the merge itself stays gated.

FIXED 2026-12-09 (rows `PR` in `test-cmd-detect.sh`). The cost was three cuts in
`cmd_gh_pr_ref` written as `${TEXT#*"$NEEDLE"}` (the clause tail, the word tail, and
`"gh${1#*gh}"`): bash matches `#*` against each prefix in turn, so a cut whose match lies far
into the command is quadratic. On 46 KB of words before the merge the function took 9.1 s
(the whole hook 12 s), and the third cut alone took 9.8 s on 187 KB of `a=b>c` words. A helper,
`_cmd_after_first`, finds the same first occurrence with `%%` in one pass and keeps the text
whole when the needle is absent, as `#*` does. The function now takes 0.7 s on the 46 KB case
and 1.2 s on the 187 KB one. The whole hook takes 3-4.5 s up to 125 KB and 6.3 s on 187 KB, of
which about 3 s is fixed cost (the `gh` calls and the todo auto-merge guard). The rest grows
linearly, about 0.2 s per rendering pass. A main-versus-head comparison of the function's
answer (1500 of 29469 generated merge, close and edit commands, 301 of them resolving a PR)
found no difference. Each cut has a timing row that fails when it is reverted, and two rows
pin the helper's answer. Not changed: the other `#*` cuts in the hooks cut near the front of
a short string, where the cost is small; the one in `guard-outward-cli.sh`'s vanish loop is
covered by its own `ND5` timing rows.

### HIT IN REAL USE 2026-12-12 — the `PR` timing row for the 187 KB glued case fails on CI since #2302 (#2305)

The row "`cmd_gh_pr_ref answers 5 within 4 s (pr_slow_glued)`" in `test-cmd-detect.sh` (one of
the timing rows the entry above added) failed the required `Lint · Types · Patterns` job with
`got ''` on three CI runs in a row: #2302's merge commit 29adb4627 (run 48975044709), #2304's
merge commit 576c92cae (run 49004983073) and #2305's head 9db6d7989 (run 49008661872, attempt
1). #2304 and #2305 change no hook file. The re-run of #2305's failed job (attempt 2) passed
with no change, so the row sits near its 4 s limit on the runner rather than always failing.
The other two rows in the same loop (`pr_slow_words`, `pr_slow_redirs`) passed on every run.

Not diagnosed. Whether #2302 ("only known words may stand before the gh the merge gate
resolves") made the glued case slower, or the runner was slow that day, was not measured: no
timing on the runner, and the laptop (all three cases together 41.8 s under `/usr/bin/time`,
each returning 5) is too slow to compare with the 1.2 s recorded above. While it stays near
the limit, a PR that changes no hook can fail this required job; re-run the failed job before
looking at the PR.

**Diagnosed and fixed 2026-12-12 (rows `PRL`).** It failed again on #2308 (run 49021986538,
attempts 1 and 2; attempt 3 passed). The cause is the locale. The `%%` cut in
`_cmd_after_first` steps through the text one character at a time, and in a UTF-8 locale each
step decodes a character: on the laptop one cut of the glued text took 0.29 s under `C` and
4.83 s under `C.UTF-8`, and `cmd_gh_pr_ref` makes three cuts. The whole glued row took 11-12 s
under `C` and 30 s under UTF-8 on the laptop; #2302 added about 1 s (11.1 → 12.1 s under `C`),
which is what pushed it over on the runner. The cut now runs under `local LC_ALL=C`, as
`cmd_fastpath_has` already did; the row drops to 16.6 s under UTF-8 on the laptop with the same
answer. A ratio row (the cut in UTF-8 must take under three times its `C` time, so a slow
machine cannot fail it) and five multibyte cuts pin the change. The runner's locale was not
read; that it is UTF-8 is inferred from the failures. The rest of the row's time is the awk
passes: `cmd_extract_substitutions` and `cmd_bare` each run three times over the same text in
`cmd_gh_pr_ref`; computing them once was not done here. The glued row still fails on the laptop
under any locale.

Found on the way: the suite's UTF-8 locale probe (`locale -a | grep -q`) never found a locale on
macOS. `grep -q` exits at the first match, `locale -a` dies of SIGPIPE, and `set -o pipefail`
fails the pipeline, so the "fast path (UTF-8 locale)" rows added 2026-11-25 ran in the default
locale on the laptop. They pass under UTF-8 now that the probe reads all of the list. Whether
the probe worked on CI was not checked: Ubuntu's list is short, so `locale` may finish writing
before `grep` exits.

### HIT IN REAL USE 2026-12-12 — on the laptop the outward-CLI suite fails six `ND5n` rows every run and a few other rows at random (bash exit 139)

Found when the pre-push gate first ran `test-guard-outward-cli.sh` on a branch that changes
`lib/cmd-detect.sh` (the runner stops at the first failing suite, and `test-cmd-detect.sh`
comes first, so earlier hook pushes from this laptop never reached it). CI passed the same
suite on #2308's head 600c13c, which carries `main`'s hooks.

- **`ND5n`, six rows, every run** (two runs): with a replaced `awk`, `sed` or `grep` on the
  hook's PATH, the rows expect the tool self-check's deny ("answered a known input wrong") and
  get the ordinary `gh api` mutating-method deny instead. Still a deny, so the gate holds, but
  the self-check did not fire. A hand-built `awk` replacement gives the same answer from
  `main`'s hooks and from the branch's, so the branch did not cause it. **Cause:** since
  2026-12-02 the hook puts Homebrew's GNU grep, gawk and gnu-sed first on PATH when they are
  installed, so the replacement a row plants is never run (a trace shows the self-check
  answering `ab,ab,ac,ad,be,` with the broken awk on PATH). The two `awk` rows that expect the
  `gh api` reason passed for the same wrong reason. **Fixed in the test:** where the hook will
  run a Homebrew copy of the replaced tool, the row checks only that the command is still
  denied and says so in its label; elsewhere (CI) it checks the reason as before. `tr` has no
  Homebrew swap, so its row checks the reason everywhere.
- **Random rows, bash exit 139 (SIGSEGV)**: in one run RN2, RN3 (one of them a control that
  must be allowed), CE3 and SW2; in the next, only one SW row. The hook then denies with "ended
  before it reached a decision" (fail-closed), or the control fails. Each crashed command
  answers correctly when run on its own. **Cause:** a bug in macOS libc's TRE regex engine,
  which bash's `[[ =~ ]]` uses. All six crash reports of the day
  (`~/Library/Logs/DiagnosticReports/bash-*.ips`) fault in `tre_reset_last_matched_branches`
  under `sh_regmatch`, at an invalid address, nondeterministically. Running six crashed
  commands through the hook under `bash -x` caught 8 crashes in a few hundred runs, every one in
  a `[[ =~ ]]` against the command-position prefix built from `_OUT_WRAPPER_WORD` (about 32 KB
  of pattern) on short text such as `ssh host `. Every crash on an outward command still ended
  in the "ended before it reached a decision" deny, so the gate held; the cost is an occasional
  wrong deny on macOS, or a crash with no output on a harmless one. Linux (glibc regex, CI) is
  not affected. Outside the hook the same match crashed 6 of 200 fresh processes (one match
  each) and every process that made 200; the two regexes hold 823 and 480 capture groups, and
  no other `=~` regex in the hooks is near that (the next, `_OUT_SW_SHELL_RE`, 30 groups, made
  900 matches without a fault). **Fixed (owner's call, 2026-12-12):** both matches now go
  through `grep -qE` (`_out_sw_big_match`), which fills in no groups: no fault in 300 runs of
  each grep, the same answer as `=~` on 114 contexts for both regexes, and on macOS faster
  (4-9 ms a call against 23-40 ms for `=~`, which compiles the 32 KB pattern each time). Rows
  `SWT` crashed the old hook on 7 of 8 runs and pass on every run now. The pattern definitions
  are unchanged. On Linux a grep fork costs more than glibc's `=~` (about 1.5 ms); the 400-match
  cap bounds it.
