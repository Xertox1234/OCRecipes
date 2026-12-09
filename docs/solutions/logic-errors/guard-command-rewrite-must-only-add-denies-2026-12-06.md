---
title: "A guard's command rewrite may only add denies — never read an argument from it, never cut a word that can hold a quote, and ask the original text in every allow-shaped read"
track: bug
category: logic-errors
tags: [harness, security, hooks-guards, command-parsing]
module: shared
applies_to: [".claude/hooks/lib/cmd-detect.sh", ".claude/hooks/guard-outward-cli.sh", ".claude/hooks/merge-review-guard.sh", ".claude/hooks/*.sh"]
symptoms: ["a normalization meant only to make a guard stricter adds an allow that main denies", "the PR number the guard resolves differs from the argv gh receives (=42 read as 42)", "the rewritten text shows an unbalanced quote that swallows a later gated command"]
created: 2026-12-06
severity: critical
---

# A guard's command rewrite may only add denies — never read an argument from it, never cut a word that can hold a quote, and ask the original text in every allow-shaped read

## Problem

The outward-CLI and merge-review hooks read a command's text to decide. To see through shell
spellings that hide a gated command, they rewrite that text the way the shell would read it:
`cmd_unescape` drops the backslash of `\gh` (#2275), and `cmd_norm_words` drops zsh's leading
`=` (`=gh`) and turns `env`'s non-name assignments (`A{,B}=1`, `A.=1`) into plain ones (#2278).
Each rewrite closed a real bypass. While closing them in #2278, two security review passes found
two bypasses that the rewrite itself introduced, both Critical, and both regressions against
`main`:

1. **An argument read from the rewritten text.** `merge-review-guard.sh` substitutes `$CMD` with
   the rewrite and then reads the PR number from it. Dropping the `=` from every word made
   `gh pr merge =42` resolve to PR 42. bash passes `=42` to gh, which takes it as a head-branch
   name, so a branch named `=42` with an open PR merged on PR 42's review record.
2. **A rewrite that cut a word holding a quote.** The first `env` walk replaced a non-name
   (`"a'b"x=1`) with `XB=` and re-added unpaired quotes by COUNTING them, which ignores quote
   context. It emitted `XB='1`: an open quote that swallowed the rest of the line. merge-review-guard
   asks "does a merge exist?" only of the rewritten text, so
   `echo env "a'b"x=1; gh pr merge 42 --auto` passed with no review record. `main` denies it.

## Symptoms

- A normalization that can only make a guard stricter turns out to make it more lenient on some
  command; the only allow-shaped reads involved consult the rewritten text alone.
- A PR number or ref resolved by the guard differs from the argv gh receives.

## Root Cause

A rewrite is a model of the shell, and a model is wrong somewhere. Used as an extra rendering
whose matches only DENY (`guard-outward-cli.sh`'s `WORDS_UNESC`, unioned into `WORDS_SCAN`), a
wrong model can only over-deny. Used where a match ALLOWS (a merge-existence read, the
`--auto` carve-out's clause extraction) or where a value is EXTRACTED (a PR number), a wrong
model becomes a bypass. `merge-review-guard.sh` replaces `$CMD`, so every reader downstream of
the substitution inherits the model's errors in both directions.

## Solution

- **Extraction.** `merge-review-guard.sh` refuses any merge whose pre-rewrite text holds a word
  that starts with `=` (`$_mrg_prenorm`), instead of guessing which shell runs it. The
  zsh-only rewrite stays for detection; no argument is ever taken on its say-so.
- **No cutting.** The `env` walk now PREFIXES `XB=` to the whole word (`XB="a'b"x=1`). Plain
  letters in front of a word cannot change the shell's quote state. The glob-qualifier rule
  drops `(...)` only when it holds no quote, backtick or backslash.
- **Allow-shaped reads ask both texts.** `cmd_gh_pr_has_merge` is asked of `$_mrg_prenorm` when
  the rewritten text shows no merge, and the GH_REPO setter check reads both, because the
  rewrite drops a brace-built name (`GH_REP{O,X}=`).

## Prevention

For any new rewrite in a deny-capable hook:

1. Put it in a deny-only rendering if the hook has one; never in the source of a grant
   (`$WORDS` in `guard-outward-cli.sh`).
2. If the hook substitutes the command, list every reader after the substitution and mark each
   allow-shaped or extracting. Each must also read the original text, or refuse when the two
   disagree.
3. A rewrite may remove only characters that cannot be a quote, separator or newline, or add
   plain characters. Write a test row with a mixed-quote word (`"a'b"x=1`) followed by a gated
   command, and assert the deny on the hook, not just the function's output.
4. Measure each new row against `main`: a rewrite PR must show 0 DENY→ALLOW (verdict-diff, and a
   targeted probe of the rewrite's own shapes, which the generated corpus does not produce).
5. A deny-only check can still over-refuse, and a refusal from a shared helper breaks every
   hook that calls it. Before the first run, list the legitimate commands that hold the same
   character as a control row. In rows AC/AC2 (2026-12-07) the raw-text check in
   `cmd_gh_pr_ref` started total and was narrowed twice: a blanket backtick refusal failed
   `test-pr-verify.sh` Test 31 (`` echo "`gh pr close 7`" ``, one merge inside one substitution),
   and a blanket backslash refusal failed the QG control `--subject "it's \"q\""`. The existing
   controls in the sibling suites caught both before the PR. So run every suite that sources the
   helper, not only the one you added rows to, and narrow to the exact shape that builds the flag
   (two backticks; a backslash in a dash-word) rather than dropping the check.
6. A deny keyed on a command word (rows EV/EV2, 2026-12-09) must refuse every way bash can
   build that word, not just its spellings: matching `eval` after stripping quotes still let
   `${E:-eval}`, `$'\x65val'`, `e{v,v}al` and `ev\<newline>al` through. Refuse any expansion,
   glob, brace or line continuation in the text that can reach the command position, and don't
   narrow that text by cutting at a separator: an unquoted `;` can sit inside one word
   (`e${X#;}val`).

## Related Files

- `.claude/hooks/lib/cmd-detect.sh` — `cmd_unescape`, `cmd_norm_words`
- `.claude/hooks/guard-outward-cli.sh` — `WORDS_UNESC` (deny-only rendering)
- `.claude/hooks/merge-review-guard.sh` — `$CMD` substitution, `$_mrg_prenorm`, `=`-word refusal
- `.claude/hooks/test-merge-review-guard.sh` — rows ZE, EB2 (the quote regression rows)

## See Also

- [cmd-position anchor missed brace/backtick/bang boundaries](cmd-position-anchor-missed-brace-backtick-bang-boundaries-2026-08-28.md) — widening a matcher must be checked against its sibling at another position
- [quote-strip escape glue hides real command](quote-strip-escape-glue-hides-real-command-2026-07-18.md) — context-free quote handling glues spans across a real command
