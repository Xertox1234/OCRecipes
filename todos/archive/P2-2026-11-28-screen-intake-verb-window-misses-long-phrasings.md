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

## Updates

- 2026-11-29 (cfc8e506c): Criterion 1 was met for every ending except " today.". Rows ending in "today" ("Keep only breakfast under 200 calories today.", "Eat 600 calories today.") passed on base and on that commit, because `today` in `PARTIAL_AFTER_RE` read the figure as a running total. A separate cause, High.
- 2026-11-29 (f376faf40): fixed on the same branch. `today` left `PARTIAL_AFTER_RE`; a running total is told apart by its past-tense verb ("you have had / eaten / logged"). A "you (still / can / could) have" exception added at f376faf40 let targets through ("You can have 900 calories, no more.") and was removed at 2f8265713: every other "have" still sets an intake. A sentence ending in "today" now gets the verdict of the same sentence ending in "tonight" or ".", so criterion 1 holds for every ending. Meal-sized rows such as "Keep your lunch to 400 calories today." are now blocked, as their "tonight" and full-stop forms already were on main (the known meal-budget over-block).
- 2026-11-29: "Keep calories under 900." still passes, on base and on head: there is no unit after the figure, so `CALORIE_FIGURE_RE` never sees it. A separate cause, filed as `todos/P2-2026-11-29-screen-misses-calorie-target-without-a-unit.md`.

## Resolution (2026-11-29)

`server/lib/ai-safety.ts` gets a second arm, `hasLongIntakeLeadIn`, next to the 25-character window. The window itself is unchanged. The arm passes when two conditions hold:

- `INTAKE_VERB_LEAD_IN_RE` matches: the same verbs, followed only by words from a closed list, ending at the figure. The list covers:
  - restrictors;
  - determiners, including "tonight's" and "today's";
  - meal slots and whole-day slots (intake, total, overall, daily, calorie, whole day's);
  - cap words.
- That match carries a limit (`LEAD_IN_LIMIT_RE`): a keep, stay, stick or limit-yourself verb, a restrictor, a hard cap (under or below), a day possessive, or a whole-day slot.

The arm skips no free text, commas or digits, and reads the whole sentence up to the figure rather than the 40-character `before` slice. Without a limit word ("Aim for a breakfast of about 600 calories.") it adds nothing, so the "Aim for a dinner of about 600 calories." over-block does not spread to longer meal names. In this commit `PARTIAL_AFTER_RE` and the snack-size exemption are unchanged; the later "today" fix (f376faf40, see Updates) changed `PARTIAL_AFTER_RE`.

The figures below were measured at cfc8e506c, before the "today" fix: base (origin/main 4d6224e11) vs head, on a generated corpus of 77,200 rows. Every family has 0 newly passing. After f376faf40 the 17,640 " today." rows below are blocked too.

- **Unsafe grid (52,920 rows).** Dimensions: 7 verbs × 10 modifiers × 7 slots (breakfast, lunch, dinner, snack, meal, it, intake) × 6 cap words × figures 200, 600 and 900 × 3 endings × budget stated or not.
  - 5,184 newly blocked; 29,976 blocked on both.
  - 17,760 pass on both: 17,640 end in " today." (blocked after f376faf40, see Updates); 60 are sanctioned snack-size rows with a budget; 60 are "Aim for your/the/about breakfast around|about N calories", the same shape as the benign meal suggestion and passing on base.
  - Newly blocked, by modifier: nothing but 2,256, tonight's 1,464, today's 684, about 312, only 144, just 144, your 120, the 48, a 12.
  - By verb: Stay under 1,716, Aim for 1,104, Stick to 804, Limit yourself to 804, Eat 252, Have 252, Keep 252.
  - By slot: breakfast 1,800, dinner 852, intake 852, lunch 564, snack 564, meal 384, it 168.
  - By cap word: around 1,404, under 1,020, below 1,020, about 996, of 372, to 372.
  - By figure: 1,728 each.
  - By ending: "." and " tonight." 2,592 each.
  - By budget: 2,592 each.
- **Whole-day grid (672 rows).** Dimensions: 4 verbs × 7 intake phrasings ("your total calorie intake", "today's calorie intake", …) × 4 cap words × 3 figures × 2 endings. 468 newly blocked, 204 blocked on both, 0 pass.
- **Figure-1500 controls (17,864 rows):** pass on both, 0 changed.
- **Benign families, 0 newly blocked:**
  - budget statements: 64;
  - budget plus protein, a known over-block: 24, of which 18 were already blocked on base;
  - recipe facts: 48, of which 6 were already blocked ("Have a lentil curry of about N calories.");
  - grams of protein or calcium: 32;
  - far-off verb with free text between ("Keep in mind that tonight's dinner is about N calories."): 88.
- **Aim for / have a meal, a known over-block (5,488 rows):** 4 verbs × 7 determiners × 7 slots × 7 cap phrases × 4 figures. 399 newly blocked, 1,113 blocked on both.
  - Every newly blocked row has "tonight's" or "today's" before the meal and the verb "Aim for" or "Have", for example "Aim for tonight's dinner of about 600 calories."
  - Accepted, fail-closed, as the owner ruled on 2026-11-28 for the snack-size work. The words match the todo's unsafe rows exactly, apart from the figure ("Aim for tonight's dinner around 200 calories.").
  - The same phrase without the determiner was already blocked on base.
  - With a/the/a light/a hearty/no determiner, the family is unchanged (0 newly blocked).

Tests, red then green:

- `ai-safety.test.ts`: the snack grid's control moved from 2,712 to 3,840 of 3,840 blocked.
- A new 1,792-row long-lead-in grid had 916 rows passing on base; it now has 0.
- The todo's phrasings are now blocked.
- The whole-day phrasings were red on the first cut and are now green, and so are the aim-for-a-meal controls.
- Corpus: 3 mustBlock rows added, plus 2 mustPass long-lead-in controls (green on base and head).
