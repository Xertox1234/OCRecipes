---
title: "isError goes back to false while a failed first load is retried, and cached data hides a failed refetch"
track: bug
category: logic-errors
module: client
severity: medium
tags: [client-state, hooks, react-native, tanstack-query, error-handling]
symptoms: ["Error block disappears while the retry is running", "Empty state shown after a failed or paused load"]
applies_to: ["client/hooks/**/*.ts", "client/components/coach/**/*.tsx", "client/screens/**/*.tsx"]
created: 2026-12-26
---

# isError goes back to false while a failed first load is retried, and cached data hides a failed refetch
## Problem

`docs/rules/client-state.md` says to check `isError` before the empty state. That is needed, but it was not enough for the Coach's past days and AI-send lists:

- After a failed first load, pressing Try again made the error block vanish, because `isError` went back to `false` while the retry ran.
- With a cached empty list and a failed refetch, the page said "nothing here", although the newest answer had never arrived.
- Offline, neither flag is set. The fetch is paused, and the page fell into the empty state.

## Symptoms

- An error message or row flickers away when Try again is pressed.
- "Nothing yet" is shown after a failed or paused load.

## Root Cause

TanStack Query v5 resets the status to pending when a query with no data is fetched again. A query that has data keeps it when a refetch fails, so `data.length === 0` can be old. A paused fetch is `fetchStatus: "paused"` and is not an error.

## Solution

| Question | Test |
| --- | --- |
| Has it failed and never loaded? | `!data && errorUpdateCount > 0` |
| Is the list really empty? | `data?.length === 0 && !isError` |
| Is it waiting for a connection? | `isPausedWithoutData(fetchStatus, hasData)` |

A paused page fetch also loses its direction (`isFetchingNextPage` is false), so remember which button asked for it.

## Prevention

- Test the retry itself: fail, press Try again, hold the second request open, and check what is on screen.
- The query wrapper in our tests sets `retry: false`, which hides the paused case. Give that test its own client.
- A `loadMore` that returns early without saying so makes a cut-off list look complete.

## Related Files

- `client/screens/SettingsScreen.tsx` (`isUnread`)
- `client/components/coach/PastDays.tsx`
- `client/hooks/useAiSends.ts`
- `client/components/empty-state-utils.ts`
