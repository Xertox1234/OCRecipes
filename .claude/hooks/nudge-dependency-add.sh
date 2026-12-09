#!/usr/bin/env bash
# PreToolUse(Bash) — reuse-ladder nudge when a command ADDS a dependency.
#
# `npm [opts] install|i|add <pkg>`, `npx [flags] expo install <pkg>`, `yarn add`, `pnpm add`
# with at least one package argument get a one-line additionalContext asking for the ladder's
# rung-3/4 justification. Lockfile installs (`npm install`, `npm ci`, flags-only), global
# installs (`-g`/`--global`), `npm run`, and quoted mentions stay silent.
#
# Design: ADVISORY only — never emits permissionDecision; fails open and silent on any parse
# or library error. Quote-aware via lib/cmd-detect.sh's word rendering (a `-m "… npm install
# foo …"` mention is one argv word there, so it cannot spell the verb) and substitution-deep
# so `$(npm install x)` still counts. Companion: inject-patterns.sh's [DEPENDENCY] line on a
# package.json edit covers the file-edit half. Tests: test-nudge-dependency-add.sh
set -uo pipefail

command -v jq >/dev/null 2>&1 || exit 0
INPUT=$(cat)
TOOL=$(printf '%s' "$INPUT" | jq -re '.tool_name' 2>/dev/null) || exit 0
[ "$TOOL" = "Bash" ] || exit 0
CMD=$(printf '%s' "$INPUT" | jq -re '.tool_input.command' 2>/dev/null) || exit 0
[ -n "$CMD" ] || exit 0

case "${BASH_SOURCE[0]}" in */*) HERE="${BASH_SOURCE[0]%/*}" ;; *) HERE=. ;; esac
if . "$HERE/lib/fastpath-filter.sh" 2>/dev/null && declare -F cmd_fastpath_has >/dev/null; then
  cmd_fastpath_has "$CMD" '*npm*' '*expo*' '*yarn*' '*pnpm*' || exit 0
fi
. "$HERE/lib/cmd-detect.sh" 2>/dev/null && declare -F cmd_words_deep >/dev/null || exit 0

WORDS=$(cmd_words_deep "$CMD")
[ -n "$WORDS" ] || exit 0

# One invocation per line: the verb in command position, then its arguments up to the next
# separator. A package argument is a word that is not a flag. Globals are excluded in the
# flag scan, so `npm install -g eas-cli` never counts as a project dependency.
# Shapes pinned by the #1476 review (2026-10-17): runs of blanks and tabs collapse to one
# space first; `sudo`/`time` and brace groups are absorbed like `env`; flags may sit between
# `npx` and `expo`; npm's own options may precede the verb (`npm --prefix client install x`).
_npm_opt_takes_value() {
  case "$1" in --prefix|--registry|--loglevel|--cache|--userconfig|--workspace|-w|-C|--cwd) return 0 ;; *) return 1 ;; esac
}
# Redirects (rows NR): drop each redirect and its target word wherever it sits, before the
# split, so `2> x npm install p`, `2>&1 npm install p` and `npm install 2> x` read as bash runs
# them. An operator counts only at a word start (alone or after an fd number). A dup (`>&`,
# `<&`) takes its target only when that starts with a digit or `-`: inside "$(...)" the
# extractor leaves no placeholder after `>&`, so `>& npm install p` keeps nudging (its target
# was a deleted substitution). A target never starts with `(`, so `>(cmd)` stays intact, but it
# may hold one level of `$(...)`, `$((...))` or `${...}` as part of the word (`npm install
# 2>$(mktemp) p` keeps `p` beside the verb; security review). `&>` is an operator mid-word too,
# so its rule has no word-start anchor. A dup to a file name (`>&log`) keeps its target, the
# safe direction for an advisory nudge. One sed over every line: a sed per line made a
# 2000-line command 50% slower. An operator glued to an assignment word (rows GA: `a=> x npm
# install p`, `a=b>&2 ...`) ends the word in bash, so the first two rules drop the operator
# and its target and keep the name: before the verb the wrapper strip below absorbs it, and
# among the arguments it stays a package (`npm install foo=bar>x`; code review). Inside a
# "$(...)" body the extractor leaves a placeholder after such an operator when a substitution
# was its target, so the placeholder is the file, and `a=>  npm` with no target word reads
# `npm` as the file, as bash does.
# The value may hold a `$name`, `${...}` or `$(...)` expansion (rows GD: `a=$b> x npm install p`).
# A special parameter (`$1`, `$@`) or a lone `$` counts too, as the extractor's look-back crosses
# any `$` (rows GD3). Only `NAME=` is kept: a value's braces or parens would reach the split below and start a
# segment with the value's tail (`a=${b}2> x npm install p`; rows GD2, security review).
WORDS=$(printf '%s\n' "$WORDS" | sed -E \
  -e 's/(^|[[:blank:];|(){}&])([A-Za-z_][A-Za-z0-9_]*=)([A-Za-z0-9_=.\/:@%+,-]|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?!$-]|\$\{[^{}]*\}|\$\([^()]*\)|\$)*[<>]&[[:blank:]]*[0-9-][^[:blank:];&|(){}<>]*/\1\2 /g' \
  -e 's/(^|[[:blank:];|(){}&])([A-Za-z_][A-Za-z0-9_]*=)([A-Za-z0-9_=.\/:@%+,-]|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?!$-]|\$\{[^{}]*\}|\$\([^()]*\)|\$)*(>>|>\||<>|<<<|<<-?|[<>])[[:blank:]]*([^[:blank:];&|(){}<>$]|\$\(\([^()]*\)\)|\$\([^()]*\)|\$\{[^{}]*\}|\$)+/\1\2 /g' \
  -e 's/(^|[[:blank:];|(){}&])[0-9]*[<>]&[[:blank:]]*[0-9-][^[:blank:];&|(){}<>]*/\1 /g' \
  -e 's/[0-9]*&>>?[[:blank:]]*([^[:blank:];&|(){}<>$]|\$\(\([^()]*\)\)|\$\([^()]*\)|\$\{[^{}]*\}|\$)+/ /g' \
  -e 's/(^|[[:blank:];|(){}&])[0-9]*(>>|>\||<>|<<<|<<-?|[<>])[[:blank:]]*([^[:blank:];&|(){}<>$]|\$\(\([^()]*\)\)|\$\([^()]*\)|\$\{[^{}]*\}|\$)+/\1 /g')
# One pass for the whole command: one tr splits every line at the separators, and each
# segment is read into an array, so no subshell runs per line or per segment and no string is
# cut word by word. The reader spawned two per segment, so 2000 lines took 10 s and a 156 KB
# command of `; 2>x` or `| y` segments ran past the hook timeout (fail-open; timings in the
# rows GA entry of docs/harness-residuals.md). The first install found ends the scan.
# Splitting on blanks also collapses runs of them, as the per-segment `tr -s` did.
# `${W[k]-}` reads past the end as empty under `set -u`.
ADD_SEEN=0
while read -ra W; do
  nW=${#W[@]}
  [ "$nW" -gt 0 ] || continue
  # Skip leading env assignments / wrappers the shell would absorb.
  k=0
  while [ "$k" -lt "$nW" ]; do
    case "${W[k]}" in
      env|command|builtin|exec|nohup|setsid|sudo|time) ;;
      *) [[ "${W[k]}" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]] || break ;;
    esac
    k=$((k + 1))
  done
  global=0
  case "${W[k]-}" in
    npm)
      k=$((k + 1))
      # npm's own options come before the verb; some take a value. A global flag here is
      # still a global install (#1478 review: `npm -g install x` must stay silent).
      while [[ "${W[k]-}" == -* ]]; do
        opt="${W[k]}"; k=$((k + 1))
        case "$opt" in -g|--global) global=1 ;; esac
        if _npm_opt_takes_value "$opt" && [ "$k" -lt "$nW" ] && [[ "${W[k]}" != -* ]]; then k=$((k + 1)); fi
      done
      case "${W[k]-}" in install|i|add) k=$((k + 1)) ;; *) continue ;; esac ;;
    npx)
      k=$((k + 1))
      while [[ "${W[k]-}" == -* ]]; do k=$((k + 1)); done
      [ "${W[k]-}" = expo ] && [ "${W[k+1]-}" = install ] || continue
      k=$((k + 2)) ;;
    yarn|pnpm)
      [ "${W[k+1]-}" = add ] || continue
      k=$((k + 2)) ;;
    *) continue ;;
  esac
  pkg=0
  while [ "$k" -lt "$nW" ]; do
    case "${W[k]}" in
      -g|--global) global=1 ;;
      -*) ;;
      *) pkg=1 ;;
    esac
    k=$((k + 1))
  done
  if [ "$pkg" = 1 ] && [ "$global" = 0 ]; then ADD_SEEN=1; break; fi
done < <(printf '%s\n' "$WORDS" | tr ';&|(){}`' '\n\n\n\n\n\n\n\n')

[ "$ADD_SEEN" = 1 ] || exit 0

jq -n --arg m '[DEPENDENCY] this command adds a package. Reuse ladder, rungs 3 and 4: say in one line why no installed dependency or platform API (Expo SDK, React Native, Node) already covers it. Never add a dependency for a few lines; if one is justified, the same PR explains it.' '{
  "hookSpecificOutput": { "hookEventName": "PreToolUse", "additionalContext": $m }
}'
exit 0
