---
title: "A filter or tab control that lives in a list's header vanishes when the screen swaps in its error view, leaving no way back"
track: bug
category: logic-errors
tags: [react-native, client-state, accessibility, error-handling]
module: client
applies_to: ["client/screens/**/*.tsx"]
symptoms: ["A list screen has filter chips or tabs in its ListHeaderComponent, and the error view is a separate early return", "Switching to a filter whose request fails shows only an error message; the chips are gone and the only way out is leaving the screen", "Retry repeats the same failing filtered request"]
created: 2026-12-15
severity: medium
---

# A filter or tab control in a list's header vanishes on the error view

## Problem

History gained an All / Favourites filter (PR #2346). The chips were rendered as the `SectionList`'s `ListHeaderComponent`. The screen's error view, however, was an early return that rendered only an `EmptyState` with a retry. So when the Favourites request failed, the chips disappeared along with the list. The user could not switch back to All, a list that might well load, and retrying ran the same failing request. The code-reviewer caught this before merge.

## Root Cause

The filter is state that **chooses which request runs**, but it was rendered as part of the request's **success** output. Any branch that replaces the list (error, and sometimes loading or a full-screen empty state) drops everything the list's header carried, including the control that could have recovered from the error.

## Solution

Render the control outside the branch that depends on the request, or repeat it in every branch that replaces the list:

```tsx
if (isError) {
  return (
    <View style={styles.errorScreen}>
      <HistoryFilter favouritesOnly={favouritesOnly} onChange={setFavouritesOnly} />
      <View style={styles.errorContainer}>
        <EmptyState variant="error" … />
      </View>
    </View>
  );
}
```

The test renders the error state with the filter on, presses "All", and expects the filter setter to be called with `false` (`client/screens/__tests__/HistoryScreen.test.tsx`).

## Prevention

- When a screen's list header holds a control that changes the query (filters, tabs, segment pickers, date pickers), check every early return that replaces the list. Each one must still show the control, or offer another way to change the choice.
- Loading skeletons and empty states rendered **through** the list (`ListEmptyComponent`) keep the header and are fine. The risk is an early `return` that skips the list entirely.

## Related Files

- `client/screens/HistoryScreen.tsx` — `HistoryFilter` in both the list header and the error view
- `client/screens/__tests__/HistoryScreen.test.tsx` — "keeps the filter on the error view, so a failed Favourites load can go back to All"

## See Also

- [Gate an error EmptyState on no-cached-data](../conventions/gate-error-emptystate-on-no-cached-data-not-bare-iserror-2026-09-25.md) — when the error view should replace the list at all
