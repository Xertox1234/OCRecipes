---
title: A server-picked winner's stated reason must come from the branch that chose it — a goal-less fallback told the Coach "no day met protein"
track: bug
category: logic-errors
tags: [ai-prompting, ai-coach, nutrition, architecture]
module: server
applies_to: ["server/services/layout-panel.ts", "server/services/coach-pro-chat/card-lines.ts", "server/services/weekly-report/**/*.ts"]
symptoms: ["A card or history line states why an item won ('no day met protein') for a user who never set that goal", "The reason field has two values (met / not met) while the selection has three paths (met, not met, no goal)", "Tests cover goal met and goal missed but no fixture leaves the goal unset"]
created: 2026-12-06
severity: medium
---

# A server-picked winner's stated reason must come from the branch that chose it — a goal-less fallback told the Coach "no day met protein"

## Problem

The C5 layout panel picks a `best_day` on the server: protein-met full days first, then the one closest to the calorie goal. Review asked for the reason to be stated, so the value gained `basis: "protein_met" | "calories"`, and the Coach's history line renders `"calories"` as "(closest to the calorie goal; no day met protein)".

`basis` was set as `met.length > 0 ? "protein_met" : "calories"`. A user with **no protein goal** has `met = []` because there is nothing to meet. They took the `"calories"` branch, and the Coach was told, as a fact about their week, that no day met protein. It could then repeat that to them. The whole-branch ai-reviewer probed and found it (PR #2269, fixed in `aee8a4518`).

## Symptoms

- A false nutrition claim enters model context through a server-built line. The model trusts it more than its own guess, because the server wrote it.
- The pick itself was correct. Only the explanation was wrong, so tests asserting the chosen date passed.

## Root Cause

The selection had three real paths: the goal is set and met, the goal is set and missed, or there is no goal. The reason field encoded two. The "no goal" path fell into whichever value the ternary produced for an empty pool. An empty `met` list means two different things: "nobody met it" and "there was nothing to meet". A ternary on `.length` cannot tell them apart.

## Solution

Branch on the precondition before the outcome. With no protein goal, omit `basis` entirely, and have the line renderer print the neutral "(closest to the calorie goal)":

```ts
...(ctx.goals.protein === null
  ? {}
  : { basis: met.length > 0 ? "protein_met" : "calories" }),
```

Add a test with the goal unset that asserts the field is absent.

## Prevention

- For every server-written "because" sentence, list the selection's paths and check that each one maps to a reason that is true for it. A missing goal, a missing input or an empty window each needs its own row, usually "say nothing".
- An empty collection used as evidence ("none met") needs proof that the thing could have been met.

## Related Files

- `server/services/layout-panel.ts` — `bestDay`
- `server/services/coach-pro-chat/card-lines.ts` — the `layout_panel` line
- `server/services/__tests__/layout-panel.test.ts`

## See Also

- [lenient model-request reader gaps](lenient-model-request-reader-loses-whole-request-on-one-optional-field-2026-12-06.md) — the same PR's other review lesson
