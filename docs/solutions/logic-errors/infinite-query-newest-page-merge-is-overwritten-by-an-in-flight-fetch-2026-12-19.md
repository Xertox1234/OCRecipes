---
title: "Refreshing an infinite query by merging a fresh newest page: an in-flight fetchNextPage writes over the merge, and rows past the first page never update"
track: bug
category: logic-errors
tags: [client-state, hooks, performance, react-native]
module: client
applies_to: ["client/hooks/useCoachTimeline.ts", "client/hooks/**/*.ts"]
symptoms: ["invalidateQueries on a useInfiniteQuery refetches every loaded page, one request after another", "After replacing it with setQueryData, a new message vanishes from the list when the user was loading older pages", "A change to an old row (a card saved on a reply far back) never shows"]
created: 2026-12-19
severity: medium
---

# Merging a fresh newest page into an infinite query

## Problem

The Coach v2 timeline is a `useInfiniteQuery`, newest page first. Every finished reply called `invalidateQueries`, which in TanStack Query v5 refetches **all** loaded pages in sequence (audit 2026-12-19, M9). The fix fetched only the newest page and folded it in with `setQueryData`. Review found two regressions in that first version.

## Root Cause

1. **A fetch in flight wins.** `fetchNextPage` copies the pages it started from and writes `[...oldPages, newPage]` when it lands. `setQueryData` neither cancels nor waits for it, so a merge made meanwhile is overwritten. `invalidateQueries` had cancelled the in-flight fetch; the manual merge did not. Here the lost reply also left the composer locked, because the screen waits for the saved copy.
2. **Only the newest page is fresh.** Anything that changes a row further back (a write card saved on an old reply) is not in the fetched page, so the cached copy stays.

## Solution

`refreshCoachTimeline` in `client/hooks/useCoachTimeline.ts`:

- With one page or none loaded, or while `queryClient.isFetching({ queryKey })` is above zero, fall back to `invalidateQueries` (same cost with one page; cancels the in-flight fetch otherwise).
- Otherwise fetch the newest page and merge with the pure `mergeNewestPage` (`client/components/coach/timeline-utils.ts`): new rows in front, the fresh copy of a shared row wins, the old first page's tail and `hasMore` are kept, and the list starts over from the fresh page when it does not reach the newest row already loaded. Slice `pageParams` to the merged length.
- Callers that change an arbitrary old row (`client/hooks/useWriteCard.ts`) keep the full invalidate.

## Prevention

- Before writing an infinite query's cache by hand, ask what a concurrent `fetchNextPage` will do to it.
- A newest-page refresh is only right for "something new was appended". Name the callers that edit older rows and leave them on the full refetch.

## Related Files

- `client/hooks/useCoachTimeline.ts`, `client/hooks/__tests__/useCoachTimeline.test.ts`
- `client/components/coach/timeline-utils.ts` (`mergeNewestPage`)
- `client/hooks/useCoachHomeTurn.ts`, `client/hooks/useWriteCard.ts`
