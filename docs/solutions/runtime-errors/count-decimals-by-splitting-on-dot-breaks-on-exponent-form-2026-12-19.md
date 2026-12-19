---
title: "Counting a number's decimals with String(n).split(\".\") breaks below 1e-6 — String writes exponent form, so [1].length throws and ?? 0 reads zero"
track: bug
category: runtime-errors
tags: [typescript, react-native]
module: client
applies_to: ["client/components/**/*.ts", "client/components/**/*.tsx", "shared/**/*.ts"]
symptoms: ["TypeError: Cannot read properties of undefined (reading 'length') when a stepper renders with a tiny step", "A stepper with a tiny step shows 0 decimals and never moves", "Works for 0.5 and 0.25, fails for 1e-7"]
created: 2026-12-19
severity: low
---

# Counting a number's decimals with String(n).split(".") breaks below 1e-6 — String writes exponent form, so [1].length throws and ?? 0 reads zero

## Problem

The kit `Stepper` worked out how many decimals to show with `String(step).split(".")[1].length`. For `step = 1e-7` it threw during render.

## Symptoms

- `TypeError: Cannot read properties of undefined (reading 'length')` while the stepper renders.
- With the "safe" variant `split(".")[1]?.length ?? 0` (or `(… ?? "").length`) there is no crash, but the count is 0. The value is then rounded to whole numbers, so a stepper using `toFixed(decimals)` never moves.

## Root Cause

`Number.prototype.toString` writes exponent form for magnitudes below 1e-6 (and at 1e21 and above): `String(1e-7) === "1e-7"` and `String(2.5e-7) === "2.5e-7"`. That string has no `"."` to split on, or it has one whose fraction is only the mantissa's.

## Solution

Split on `"e"` first, then take the exponent away from the mantissa's fraction length (`client/components/kit/input-utils.ts` → `stepDecimals`):

```ts
export function stepDecimals(step: number): number {
  if (!Number.isFinite(step) || step % 1 === 0) return 0;
  const [mantissa, exponent = "0"] = String(step).split("e");
  const fraction = mantissa.split(".")[1]?.length ?? 0;
  return Math.max(fraction - Number(exponent), 0);
}
// 0.25 → 2, 1e-7 → 7, 2.5e-7 → 8
```

## Prevention

- Treat any `String(n).split(".")` on a number that a caller, a prop or an AI payload can set as suspect. Use `stepDecimals`, or bound the input in its schema.
- A schema floor makes the simple split safe. `client/components/coach/blocks/form-utils.ts` keeps `(String(n).split(".")[1] ?? "").length` because `shared/schemas/coach-form.ts` holds `step` to at least 0.01 (`MIN_NUMBER_STEP`). Its `min` has no such floor, so a `min` below 1e-6 would count 0 decimals. That is harmless for the stepper grid at a step of 0.01 or more, but worth knowing before reusing the helper elsewhere.
- Test with `1e-7` alongside `0.5` and `0.25`: the ordinary cases all pass with the broken split.

## Related Files

- `client/components/kit/input-utils.ts` — `stepDecimals`
- `client/components/kit/Stepper.tsx` — the caller that crashed
- `client/components/kit/__tests__/input-utils.test.ts`, `client/components/kit/__tests__/input-parts.test.tsx`
- `client/components/coach/blocks/form-utils.ts` — the schema-bounded copy

## See Also

- [NaN passes a >= 0 check](../logic-errors/nan-passes-gte0-check-and-coerce-number-accepts-null-2026-11-06.md) — another place where `Number#toString` writes exponent form (its decimal-string regex accepts it)
