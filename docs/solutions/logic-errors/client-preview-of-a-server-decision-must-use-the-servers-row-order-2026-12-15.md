---
title: A client preview of a server decision must feed rows in the server's order and caps — the list arrives sorted for display
track: bug
category: logic-errors
module: client
severity: medium
tags: [client-state, architecture, preview, optimistic-ui]
symptoms: [The typed-add hint says "Adds to Lentils (red)" but the server bumps "Lentils", Preview shows an amount above the server cap that the server then clamps]
applies_to: ["client/screens/**/*-utils.ts", "client/components/*-utils.ts"]
created: '2026-12-15'
---

# A client preview of a server decision must use the server's row order

## Problem

Typed grocery adds show a hint before sending ("Adds to X: makes it 3 × 500 g"). The client works this out by running the shared `decideGroceryBump(rows, candidate)`, which takes the **first** matching row. The server runs the same function over rows read in **id order**. The client fed it the cached GET list, which is sorted by **category, then name** for display. When two rows matched, the hint could name a different line from the one the server changed. The preview also skipped the server's `MAX_GROCERY_AMOUNT` clamp. Both were caught by `/code-review medium` on #2362.

## Symptoms

- With two lines that could take the same add, the hint names one and the bump lands on the other.
- The hint promises an amount the server caps.

## Root Cause

A shared pure function only gives the same answer on both sides when it gets the same inputs. "Same function" hides the fact that the row order (and the clamp applied after it) were the server's own inputs, and the client's cache arrives in display order.

## Solution

Before previewing, put the client's rows into the server's order: `[...rows].sort((a, b) => a.id - b.id)`. Apply the same clamp: `Math.min(n, MAX_GROCERY_AMOUNT)`. Add a test with two matching rows given in display order, asserting that the preview picks the lower id.

## Prevention

When a diff shows a client preview or optimistic result computed by a function the server also runs, ask what order and what limits the server feeds it. Check that the client's source (a cached, display-sorted list) is put into that order first. Every "first match" / "min by" decision depends on order.

## Related Files

- `client/screens/meal-plan/grocery-add-utils.ts` (`buildGroceryAdd`)
- `shared/lib/grocery-amount.ts` (`decideGroceryBump`)
- `server/storage/grocery-list-amounts.ts`

## See Also

- `docs/solutions/logic-errors/mutate-per-call-callbacks-fire-for-the-latest-call-only-2026-12-15.md`: the other overlapping-optimistic-update lesson from the same slice.
