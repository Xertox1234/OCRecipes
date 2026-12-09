#!/usr/bin/env bash
# Tests for nudge-dependency-add.sh — run from project root. Hermetic: no git, no network.
set -uo pipefail
HOOKS_DIR="$(cd "$(dirname "$0")" && pwd)"
HOOK="$HOOKS_DIR/nudge-dependency-add.sh"
PASS=0; FAIL=0

run_hook() {
  jq -n --arg c "$1" '{"tool_name":"Bash","session_id":"itest-nudge-dep","tool_input":{"command":$c}}' | bash "$HOOK" 2>/dev/null
}
ctx() { run_hook "$1" | jq -r '.hookSpecificOutput.additionalContext // empty'; }

expect_nudge() {
  local name="$1" cmd="$2" out
  out=$(ctx "$cmd")
  if grep -qF "[DEPENDENCY]" <<<"$out"; then echo "PASS: nudges on: $name"; PASS=$((PASS+1))
  else echo "FAIL: nudges on: $name (no [DEPENDENCY] in: ${out:-<empty>})"; FAIL=$((FAIL+1)); fi
}
expect_silent() {
  local name="$1" cmd="$2" out
  out=$(run_hook "$cmd")
  if [ -z "$out" ]; then echo "PASS: silent on: $name"; PASS=$((PASS+1))
  else echo "FAIL: silent on: $name (got: $(printf '%s' "$out" | head -c 160))"; FAIL=$((FAIL+1)); fi
}

# Positive shapes — a package name after the add verb.
expect_nudge "npm install <pkg>"            'npm install lodash'
expect_nudge "npm i <pkg> with flag"         'npm i -D vitest-fetch-mock'
expect_nudge "npm add scoped pkg"            'npm add @sentry/node'
expect_nudge "npx expo install <pkg>"        'npx expo install expo-haptics'
expect_nudge "yarn add <pkg>"                'yarn add date-fns'
expect_nudge "pnpm add <pkg>"                'pnpm add zod'
expect_nudge "chained after cd"              'cd client && npm install react-native-svg'
expect_nudge "inside a substitution"         'echo "$(npm install left-pad)"'
# Shapes the #1476 review measured as silent (2026-10-17): whitespace runs, a tab, wrappers the
# shell absorbs, flags between npx and expo, and an npm global option before the verb.
expect_nudge "double spaces"                 'npm  install  lodash'
expect_nudge "tab between words"             "$(printf 'npm install\tlodash')"
expect_nudge "brace group"                   '{ npm install lodash; }'
expect_nudge "sudo wrapper"                  'sudo npm install lodash'
expect_nudge "time wrapper"                  'time npm install lodash'
expect_nudge "npx --yes expo install"        'npx --yes expo install expo-camera'
expect_nudge "npx -y expo install"           'npx -y expo install expo-camera'
expect_nudge "npm --prefix x install"        'npm --prefix client install lodash'
# A nested substitution as a redirect target inside a quoted substitution (guard-outward-cli rows
# ST2): the extractor leaves no placeholder after `>&`, so the install still reads as a command.
expect_nudge "redirect dup target in \"\$(...)\""  'echo "$(>& $(echo x) npm install left-pad)"'
expect_nudge "fd dup target in \"\$(...)\""        'echo "$(2>& `echo x` npm install left-pad)"'
# The same with the operator glued to an assignment word (the ST2 confirmation review): no
# placeholder unless the operator starts a word.
expect_nudge "glued a=> target in \"\$(...)\""     'echo "$(a=> $(echo x) npm install left-pad)"'
expect_nudge "glued a=2< target in \"\$(...)\""    'echo "$(a=2< `echo x` npm install left-pad)"'

# Negative shapes — lockfile installs, global installs, unrelated commands, quoted mentions.
expect_silent "bare npm install"             'npm install'
expect_silent "npm ci"                       'npm ci'
expect_silent "npm install flags only"       'npm install --ignore-scripts'
expect_silent "npm install -g"               'npm install -g eas-cli'
expect_silent "npm install --global"         'npm install --global typescript'
expect_silent "npm run script"               'npm run lint'
expect_silent "npx expo install --check"     'npx expo install --check'
expect_silent "npx --yes expo install --fix" 'npx --yes expo install --fix'
expect_silent "npm --prefix x install (bare)" 'npm --prefix client install'
expect_silent "sudo npm ci"                  'sudo npm ci'
# A global flag BEFORE the verb (#1478 review): the pre-verb option loop must still see it.
expect_silent "npm -g install <pkg>"         'npm -g install lodash'
expect_silent "npm --global install <pkg>"   'npm --global install lodash'
expect_silent "sudo npm -g install <pkg>"    'sudo npm -g install eas-cli'
expect_silent "quoted mention in commit msg" 'git commit -m "docs: say npm install foo in README"'
# Redirects before or among the words (rows NR): a redirect and its target are skipped wherever
# they sit. A dup (>&, <&) takes its target only when it is an fd number or -, so the rows above,
# whose substitution left no placeholder after >&, still nudge.
expect_nudge  'NR: redirect before the verb' '2> x npm install left-pad'
expect_nudge  'NR: plain > before the verb' '> x npm install left-pad'
expect_nudge  'NR: glued 2>x before the verb' '2>x npm install left-pad'
expect_nudge  'NR: append before the verb' '>>x npm install left-pad'
expect_nudge  'NR: input redirect before the verb' '< in npm install left-pad'
expect_nudge  'NR: 2>&1 before the verb' '2>&1 npm install left-pad'
expect_nudge  'NR: &> before the verb' '&> x npm install left-pad'
expect_nudge  'NR: quoted target before the verb' '2>"a b" npm install left-pad'
expect_nudge  'NR: assignment then redirect' 'A=1 2> x npm install left-pad'
expect_nudge  'NR: redirect then assignment' '2> x A=1 npm install left-pad'
expect_nudge  'NR: sudo then redirect' 'sudo 2> x npm install left-pad'
expect_nudge  'NR: redirect between npm and the verb' 'npm 2>x install left-pad'
expect_nudge  'NR: redirect target substitution in "$(...)"' 'echo "$(2> $(echo x) npm install left-pad)"'
expect_nudge  'NR: redirect in "$(...)"' 'echo "$(> x npm install left-pad)"'
expect_nudge  'NR: redirect in $(...)' 'echo $(> x npm install left-pad)'
expect_nudge  'NR: 2>&1 in "$(...)"' 'echo "$(2>&1 npm install left-pad)"'
expect_silent 'NR: redirect before a lockfile install' '2> x npm install'
expect_silent 'NR: redirect after a lockfile install' 'npm install 2> x'
expect_silent 'NR: 2>&1 after a lockfile install' 'npm install 2>&1'
expect_silent 'NR: redirect target is npm' '> npm install left-pad'
expect_silent 'NR: fd redirect target is npm' '2> npm install x'
expect_silent 'NR: quoted mention after a redirect' 'echo 2> x '\''npm install left-pad'\'''
expect_nudge  'NR: tab between the operator and its target' "$(printf '2>\tx %s' 'npm install left-pad')"
expect_nudge  'NR: spaces between the operator and its target' '2>   x npm install left-pad'
expect_nudge  'NR: >| target' '>| x npm install left-pad'
expect_nudge  'NR: <> target' '<> x npm install left-pad'
expect_nudge  'NR: here-string' '<<< x npm install left-pad'
expect_nudge  'NR: heredoc' '<<EOF npm install left-pad'
expect_nudge  'NR: <<- heredoc' '<<-EOF npm install left-pad'
expect_nudge  'NR: fd close' '>&- npm install left-pad'
expect_nudge  'NR: input dup' '<&3 npm install left-pad'
expect_nudge  'NR: redirect after a background &' 'true&2>x npm install left-pad'
expect_nudge  'NR: process substitution body' 'cat >(npm install left-pad)'
expect_nudge  'NR: $(...) target among the words' 'npm install 2>$(mktemp) lodash'
expect_nudge  'NR: ${...} target among the words' 'npm install >${LOG} lodash'
expect_nudge  'NR: $((...)) target among the words' 'npm install 2>$((1)) lodash'
expect_nudge  'NR: nested ${...$(...)} target' 'npm install 2>${x:-$(y)} lodash'
expect_nudge  'NR: &> $(...) target among the words' 'npm install &>$(mktemp) lodash'
expect_nudge  'NR: yarn with a $(...) target' 'yarn add >$(mktemp) lodash'
expect_nudge  'NR: expo with a $(...) target' 'npx expo install >$(mktemp) expo-camera'
expect_silent 'NR: &> makes the rest arguments' 'echo &> x npm install left-pad'
expect_silent 'NR: &>> makes the rest arguments' 'echo &>> x npm install left-pad'
expect_silent 'NR: $(...) target after a lockfile install' 'npm install 2>$(mktemp)'
# A redirect glued to an assignment word (rows GA): bash ends the word at the operator, so
# `a=> x` is the assignment `a=` and a redirect to `x`, and the install still runs. Inside a
# "$(...)" body the extractor leaves its placeholder after such an operator, so the pinned
# `a=>` rows above keep nudging and a bare `a=>  npm` (the redirect's file is `npm`) does not.
expect_nudge  'GA: a=> x before the verb' 'a=> x npm install left-pad'
expect_nudge  'GA: a=>x glued target' 'a=>x npm install left-pad'
expect_nudge  'GA: a value before the operator' 'a=b> x npm install left-pad'
expect_nudge  'GA: a digit value is not an fd' 'a=2> x npm install left-pad'
expect_nudge  'GA: append' 'a=>> x npm install left-pad'
expect_nudge  'GA: here-string' 'a=<<< x npm install left-pad'
expect_nudge  'GA: a dup' 'a=>&2 npm install left-pad'
expect_nudge  'GA: after another assignment' 'a=1 b=> x npm install left-pad'
expect_nudge  'GA: after sudo' 'sudo a=> x npm install left-pad'
expect_nudge  'GA: inside $(...)' 'echo $(a=> x npm install left-pad)'
expect_nudge  'GA: a $(...) target' 'a=> $(mktemp) npm install left-pad'
expect_nudge  'GA: a nested $(...) target in "$(...)"' 'echo "$(a=b> $(echo x) npm install left-pad)"'
expect_nudge  'GA: the word stays a package among the arguments' 'npm install foo=bar>x'
expect_silent 'GA: the file is npm' 'a=>  npm install left-pad'
expect_silent 'GA: the file is npm, glued' 'a=>I'
expect_silent 'GA: a lockfile install after the redirect' 'a=> x npm install'
expect_silent 'GA: not an assignment' 'foo> x npm install left-pad'
# An expansion in the assignment's value before the glued operator (rows GD): `a=$b> x`,
# `a=${b}> x` and `a=$(b)> x` are assignments too. Quotes and backslashes in the value already
# render as plain letters, so `a="b c"> x` is pinned here as well.
expect_nudge  'GD: a $var value' 'a=$b> x npm install left-pad'
expect_nudge  'GD: a ${var} value' 'a=${b}> x npm install left-pad'
expect_nudge  'GD: a $(...) value' 'a=$(b)> x npm install left-pad'
expect_nudge  'GD: a quoted value' 'a="b c"> x npm install left-pad'
expect_nudge  'GD: a $var value, a nested target in "$(...)"' 'echo "$(a=$b> $(echo x) npm install left-pad)"'
expect_nudge  'GD: a ${var} value, a nested target in "$(...)"' 'echo "$(a=${b}> $(echo x) npm install left-pad)"'
# Security review of GD (rows GD2): keeping the whole value put its braces or parens before the
# segment split, so the value's tail started the segment and the install went unseen.
expect_nudge  'GD2: a ${...} value, then an fd' 'a=${b}2> x npm install left-pad'
expect_nudge  'GD2: a $(...) value, then an fd' 'a=$(c)2> x npm install left-pad'
expect_nudge  'GD2: a ${...} value with a blank' 'a=${b:-x y}2> x npm install left-pad'
expect_nudge  'GD2: a bare { starts the word in "$(...)"' 'echo "$(x="q"{a=b> $(echo x) npm install left-pad)"'
# Its confirmation review (rows GD3): the extractor's look-back crosses any `$`, so a special
# parameter or a lone `$` in the value got the placeholder, but the nudge's value class did not
# take them, so the placeholder became the command.
expect_nudge  'GD3: a $1 value in "$(...)"' 'echo "$(a=$1> $(echo x) npm install left-pad)"'
expect_nudge  'GD3: a $@ value in "$(...)"' 'echo "$(a=$@> $(echo x) npm install left-pad)"'
expect_nudge  'GD3: a lone $ value in "$(...)"' 'echo "$(a=$> $(echo x) npm install left-pad)"'
expect_nudge  'GD3: a trailing $ in "$(...)"' 'echo "$(a=b$> $(echo x) npm install left-pad)"'
expect_nudge  'GD3: a $1 value at the top level' 'a=$1> x npm install left-pad'
expect_silent 'GD: the file is npm' 'a=$b>  npm install left-pad'
# Cost (rows GA): the reader spawned subshells per line and per segment, so these took 10 s and
# over 60 s, past the 10 s hook timeout where the nudge fails open. One pass now: well under 1 s
# each, so a 5 s limit leaves room for a loaded runner.
big_lines=$(for _ in $(seq 2000); do printf '2> x npm ci\n'; done; printf 'npm i x')
big_segs="$(printf '; 2>x%.0s' $(seq 32000)); npm i x"
for big in big_lines big_segs; do
  # Through stdin: one argument over 128 KB is too long for `jq --arg`.
  out=$(printf '%s' "${!big}" | jq -Rs '{"tool_name":"Bash","tool_input":{"command":.}}' | timeout 5 bash "$HOOK" 2>/dev/null)
  if grep -qF "[DEPENDENCY]" <<<"$out"; then echo "PASS: nudges within 5 s on: GA: $big"; PASS=$((PASS+1))
  else echo "FAIL: nudges within 5 s on: GA: $big"; FAIL=$((FAIL+1)); fi
done
# Non-Bash tool name must exit silently even with a matching command.
out=$(jq -n '{"tool_name":"Edit","tool_input":{"command":"npm install lodash"}}' | bash "$HOOK" 2>/dev/null)
if [ -z "$out" ]; then echo "PASS: silent on: Edit tool with a matching command"; PASS=$((PASS+1)); else echo "FAIL: silent on: Edit tool"; FAIL=$((FAIL+1)); fi
# Malformed input must exit 0 and print nothing (fail open, silent).
out=$(printf 'not json' | bash "$HOOK" 2>/dev/null); rc=$?
if [ "$rc" = 0 ] && [ -z "$out" ]; then echo "PASS: fail-open on malformed input"; PASS=$((PASS+1)); else echo "FAIL: fail-open on malformed input (rc=$rc)"; FAIL=$((FAIL+1)); fi

echo "Results: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
