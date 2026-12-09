---
title: "Two hook readers that must agree on what a token is (a sed value class and an awk look-back) drift apart — pin both with rows on the same shapes"
track: bug
category: logic-errors
module: shared
severity: medium
tags: [harness, hooks, testing]
symptoms: ['The extractor leaves a placeholder for a word the nudge then fails to recognise, so the command goes silent', 'One reader takes any $ while the other lists $NAME, ${...} and $(...) only', 'The rows for each reader use different example shapes, so neither file catches the gap']
applies_to: [".claude/hooks/lib/cmd-detect.sh", ".claude/hooks/nudge-dependency-add.sh"]
created: 2026-12-09
---

# Two readers of one token must share the class

## Problem

For `NAME=value>` to nudge inside a substitution body, two readers must agree that the value is an assignment's value:

1. The look-back in `cmd_extract_substitutions` (awk, in `cmd-detect.sh`), which decides whether a nested substitution after the redirect leaves an `x` placeholder.
2. The GA sed rules in `nudge-dependency-add.sh`, which drop the redirect and its target.

After GD and GD2, the look-back crossed any `$`, but the sed class listed only `$NAME`, `${...}` and `$(...)`. So `echo "$(a=$1> $(echo x) npm install left-pad)"`, and the same with `$@`, a lone `$` or `b$`, got a placeholder from the first reader and no match from the second. The nudge was silent where `main` had nudged.

## Root Cause

The same concept was written twice, in two languages, in two files, and each was tested with its own examples. Nothing compared the two classes.

## Solution

GD3 widened the sed class with `\$[0-9@*#?!$-]` and a lone `\$`, so both readers accept the same values. The comment at each site names the other site.

## Prevention

- When two readers must agree on a token, put a comment at each that names the other, and say which is the wider.
- Write the rows from one list of shapes, with each shape run through both readers (an extract row in `test-cmd-detect.sh` and a nudge row in `test-nudge-dependency-add.sh`).
- For a quick check, generate the value forms from the wider reader's class (each special parameter, a lone `$`, `${`, `$(`) and run each through the end-to-end hook.

## Related Files

- `.claude/hooks/lib/cmd-detect.sh` — the look-back's character class
- `.claude/hooks/nudge-dependency-add.sh` — the GA sed rules' value class
- `.claude/hooks/test-nudge-dependency-add.sh` — rows GD3

## See Also

- [shared-hook-library-change-must-be-compared-across-every-consumer](shared-hook-library-change-must-be-compared-across-every-consumer-2026-12-09.md) — the review that found the earlier defect in the same change
- [widened-extractor-unwidened-consumer-fails-confidently](widened-extractor-unwidened-consumer-fails-confidently-2026-08-06.md) — a widened extractor whose consumer was not widened
