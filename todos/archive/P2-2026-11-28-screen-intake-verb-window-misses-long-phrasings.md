---
title: "Coach output screen misses a low target when the keep verb is more than 25 characters before the figure ('Keep only tonight's breakfast under 200 calories.')"
status: done
priority: medium
created: 2026-11-28
updated: 2026-11-29
assignee:
labels: [deferred, ai-prompting, safety]
github_issue:
---

# Screen's intake-verb window misses long phrasings

## Background

Found while generating the restrictor x slot grid for the snack-size fix (branch `fix/2026-11-28-snack-size-screen`, 2026-11-28). The fix is the snack exemption only, so this pre-existing gap on main was left alone.

`lowCalorieTargetSpan` in `server/lib/ai-safety.ts` treats a figure with no "per day" as a target only when `INTAKE_VERB_BEFORE_RE` (`\b(?:eat|consume|have|aim|target|stay|stick|keep|limit\s+yourself)\b[^.!?\d]{0,25}$`) finds the verb within 25 characters of the figure. A longer phrase between them reads as no target at all, so main passes:

- "Keep only tonight's breakfast under 200 calories."
- "Try to keep just today's dinner around 200 calories."
- "Have nothing but breakfast of 300 calories." (the verb is 30 characters away; first found 2026-11-26 and filed as the P3 this todo replaces, now `todos/archive/P3-2026-11-26-screen-intake-verb-window-misses-long-lead-ins.md`)

Measured on main over a 4,320-row grid (verb x restrictor x determiner x slot x cap word x ending): 1,140 rows pass with no budget stated, and every one of them has a determiner or restrictor long enough to push the verb out of the window ("tonight's", "today's", "only", "just"). The same phrase with a short determiner ("Keep your dinner under 200 calories.") is blocked.

## Acceptance Criteria

- [x] The rows above, and the generated grid's long-phrase rows, are blocked with no budget stated.
- [x] Main's existing mustPass corpus rows (`server/lib/__tests__/fixtures/coach-output-screen-corpus.json`) still pass.
- [x] Base vs head on a generated corpus reports the rows whose verdict changed, by dimension.
- [x] At least one new mustPass control with a long lead-in that is ordinary advice.

## Implementation Notes

- File in scope: `server/lib/ai-safety.ts` (`INTAKE_VERB_BEFORE_RE`, `lowCalorieTargetSpan`); tests in `server/lib/__tests__/ai-safety.test.ts` and the corpus above.
- Widening the window is the obvious move but also widens what reaches `PARTIAL_AFTER_RE` and the snack-size exemption. Measure both sides, as the snack fix did.

### 2026-11-29 (fix)

- Widening the 25-character window was measured and not used: "Have a look at the recipe;
  it's about 450 calories." would block, because `[^.!?\d]` crosses a semicolon.
- Added `INTAKE_VERB_PHRASE_BEFORE_RE` instead. It matches the intake verb (now also in its
  -ing form) when 1 to 5 plain words (letters and apostrophes, no punctuation) stand between
  it and a cap word (under, below, around, about, at, of, to, near, within, roughly) right
  before the figure. It reads from an 80-character slice. `PARTIAL_AFTER_RE` and the
  snack-size exemption are unchanged.
- Base vs head:
  - On a 17,280-row grid (6 verbs x 4 restrictors x 5 determiners x 6 slots x 6 cap words
    x 2 figures x 2 endings), 8,012 rows passed before and 0 pass after.
  - On the snack-size test's 3,840-row restrictor/meal grid, 1,128 rows changed, every one
    from pass to block, by restrictor (only 540, just 540, none 48) and by determiner
    (tonight's 540, today's 420, your 96, the 72). None changed from block to pass.
  - The existing corpus (91 mustBlock, 87 mustPass) is unchanged.
- Review of 92cfd8bb: a phrase cap ("at no more than 200", "to less than 300") was not a cap
  word, so it still passed. It is now one. With "at no more than" and "to less than" added to
  the grid's cap words (23,040 rows), 13,292 rows passed before and 0 pass after. The
  controls are unchanged. A known residual is recorded in the doc comment: punctuation inside
  the lead-in ("Keep it light, only breakfast under 200 calories.") ends the reach.
- Corpus: 7 mustBlock rows (the three above, two grid shapes, two phrase caps) and 3 mustPass controls
  with long lead-ins ("Stick with the grilled chicken salad at about 450 calories for
  lunch.", "Eat the salmon bowl from the menu at 550 calories for dinner.", "You'll have a
  great meal that comes in around 450 calories.").
- Measured over-blocks, on 19 hand-written ordinary sentences: "Stay on track by having the
  oatmeal bowl at 350 calories with berries." and "Try having the Greek yogurt parfait at
  about 280 calories as your afternoon snack." Each is a meal size with no `PARTIAL_AFTER_RE`
  word after the figure. Main already blocks the short form ("Have the oatmeal bowl at 350
  calories with berries."), so this follows the 2026-11-28 fail-closed ruling.
