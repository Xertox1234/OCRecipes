---
title: "Linking Google or Apple sign-in can deadlock with an account delete at the same moment"
status: backlog
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, database, auth]
github_issue:
---

# Linking Google or Apple sign-in can deadlock with an account delete at the same moment

## Summary

`completeLinkByTicketHash` (`server/storage/identities.ts`) deletes the user's pending sign-in ticket and then locks the user's row. An account delete takes the user's row first and then the ticket. At the same moment the two can deadlock. A reviewer reproduced it on a copy of the tables, not with the real functions.

## Background

Other saves with this order call `holdUser` first (`server/storage/helpers.ts`). That does not fit here: this write needs `FOR UPDATE` on the user's row, so that lock itself has to come first. Low: it needs the same person to link a sign-in and delete their account within milliseconds, and Postgres ends one of the two with an error. Left out of PR 2591 because it is sign-in code.

## Acceptance Criteria

- [ ] A multi-connection test against the real `deleteUser` fails before the change and passes after it.
- [ ] The token version is still compared under the lock, and a used, expired or wrong ticket is still refused and not used up by a failed link.

## Implementation Notes

- The ticket names the user, so read it without a lock first, lock the user's row, then delete the ticket with today's conditions.
- `updateGroceryListItemAmountForUser` and the two pantry adds had the same order and are fixed. Nobody has searched every transaction for a change of one row followed by an insert for the same user.

## Updates

### 2026-12-26

- Filed from the review of PR 2591.
