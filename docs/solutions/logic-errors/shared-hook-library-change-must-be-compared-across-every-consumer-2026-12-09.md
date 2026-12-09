---
title: "A change to a shared hook library made for one guard must be compared against main through every guard that sources it — the fixed guard can gain while a deny guard silently loses"
track: bug
category: logic-errors
module: shared
severity: high
tags: [harness, hooks, security, testing]
symptoms: ['A cmd-detect.sh change is verified only through the hook it was written for, and its main-versus-head comparison runs only that hook', 'A deny guard that sources the same library starts allowing a command main denied, and no row in its own test file covers the shape', 'The verdict diff reports 0 changes because its seeds hold none of the new shapes']
applies_to: [".claude/hooks/lib/*.sh", ".claude/hooks/*.sh"]
created: 2026-12-09
---

# A shared hook library change must be compared across every consumer

## Problem

Rows GD (PR #2299) widened the look-back in `cmd_extract_substitutions`, in `.claude/hooks/lib/cmd-detect.sh`, so that the dependency nudge could read an expansion in a glued assignment's value. My main-versus-head comparison ran only `nudge-dependency-add.sh`, and it showed gains. The security review ran every guard that sources the library and found a deny lost: `echo "$(x="q"{a=b> $(echo x) eas update)"`, denied on `main`, was allowed, because the widened look-back crossed a bare `{` and the kept value's braces reached the segment split.

## Symptoms

- The guard the change was made for passes its rows and gains in its comparison.
- Another guard's verdict changes in the unsafe direction (deny to allow) on a shape that no test file holds.
- `verdict-diff.sh` reports 0 changes, because its seeds don't contain the new shape.

## Root Cause

The library's extractor feeds several consumers. The nudge reads its output only to warn. `guard-outward-cli.sh`, `pr-preflight-guard.sh` and `git-safety.sh` read the same output to deny. A widening that is a gain for the advisory reader can still move what a deny reader sees. The verification was scoped to the hook the change was written for, not to the library that changed.

## Solution

- GD2 kept only `NAME=` beside a glued redirect, and let the look-back cross `{` only as part of `${`. A cmd-detect row pins the `{a=b>` case.
- The confirmation comparison ran all consumers against `main`'s library: 0 deny differences.

## Prevention

- When a diff touches `.claude/hooks/lib/*.sh`, list its consumers with `grep -l 'lib/cmd-detect.sh' .claude/hooks/*.sh`. Run the main-versus-head comparison through each of them, on the shapes the change was written for and their nested forms (`$(...)`, backticks, `{ ...; }`, a quoted body).
- Read the comparison by direction: any deny-to-allow is a finding, whichever guard the change was meant for.
- Don't take a 0-change verdict diff as proof for a new shape. The verdict diff only varies its own seeds.

## Related Files

- `.claude/hooks/lib/cmd-detect.sh` — `cmd_extract_substitutions` look-back
- `.claude/hooks/test-cmd-detect.sh` — the GD and GD2 extract rows
- `docs/harness-residuals.md` — the GA entry, GD and GD2 text

## See Also

- [guard-command-rewrite-must-only-add-denies](guard-command-rewrite-must-only-add-denies-2026-12-06.md) — the same library's rewrite rule
- [compose-precise-detector-from-shared-primitives-without-widening-extractor](../conventions/compose-precise-detector-from-shared-primitives-without-widening-extractor-2026-09-14.md) — enumerating a shared anchor's consumers by arity
- [two-readers-of-one-token-must-share-the-class](two-readers-of-one-token-must-share-the-class-2026-12-09.md) — the next defect in the same change
