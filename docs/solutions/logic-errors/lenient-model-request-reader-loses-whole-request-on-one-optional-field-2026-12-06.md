---
title: A lenient model-request reader still lost the whole request on one optional field, and its per-item filter emptied a fixed-size group
track: bug
category: logic-errors
tags: [ai-prompting, ai-output-validation, zod, typescript]
module: server
applies_to: ["server/services/day-progress-request.ts", "server/services/layout-panel.ts", "server/services/coach-blocks.ts"]
symptoms: ["The model writes a null or number title and no card appears, though the reply text announces one", "A pair whose second half is malformed loses its well-formed first half too", "Tests cover a dropped malformed piece but never a malformed optional scalar on the envelope or a nested item"]
created: 2026-12-06
severity: low
---

# A lenient model-request reader still lost the whole request on one optional field, and its per-item filter emptied a fixed-size group

## Problem

The C5 layout request is read loosely: `readLayoutRequest` parses pieces one at a time and keeps those that pass (`keepValid`), so one bad piece never loses the panel. `/code-review medium` on PR #2269 found two holes left in that leniency (fixed in `a16fc6cf6`):

1. **Optional scalars were strict.** `title: z.string().optional()` accepts a missing title but rejects `null`. The model writes `null` for "no title", the envelope fails `safeParse`, and the whole request returns `undefined`. The title even had a default to fall back to. Piece and item `label`s had the same flaw, so a `null` label dropped the piece instead of using the default label.
2. **Per-item filtering broke an arity check further on.** A pair's `items` go through `keepValid`, so `[{ring}, "oops"]` became `[{ring}]`. The pair builder then demanded `items.length === 2` and dropped the whole pair. A well-formed half was lost because the filter upstream had already removed its partner.

## Root Cause

"Lenient" was applied at one level (the piece list) and assumed everywhere. In Zod, `.optional()` means "may be absent", not "may be wrong". Each optional field on model output is its own all-or-nothing gate on the object that contains it. A count rule placed after a filter sees the filtered count and treats a dropped bad item as a structural error.

## Solution

- Model-written optional scalars: `z.string().optional().catch(undefined)`. A wrong type then reads as missing and the default stands.
- A fixed-size group fills whatever readable members are left: two → the pair, one → that member alone, none → nothing. Keep the "too many" rejection (`> 2`), because that one is a genuine shape error.

## Prevention

- When a reader claims "one bad part never loses the request", test it against every optional field: `null` and a wrong-typed value on the envelope, on a piece, and on a nested item.
- Any count, arity or "exactly N" check placed after a per-item filter must say whether it means the requested count or the surviving count.

## Related Files

- `server/services/day-progress-request.ts` — `optionalText`, `readLayoutRequest`
- `server/services/layout-panel.ts` — `pair()`
- `server/services/__tests__/day-progress-request.test.ts`, `server/services/__tests__/layout-panel.test.ts`

## See Also

- [lenient parser makes the fallback guard unreachable](lenient-parser-makes-the-fallback-guard-unreachable-2026-08-10.md) — the opposite failure: leniency that hides an error the code needed to see
- [server-picked winner reason](server-picked-winner-reason-must-come-from-the-branch-that-chose-it-2026-12-06.md) — the same PR's other review lesson
