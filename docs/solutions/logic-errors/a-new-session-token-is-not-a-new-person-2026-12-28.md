---
title: "A changed session token does not mean another person signed in, so work compared by token is lost after a password change"
track: bug
category: logic-errors
module: client
tags: [client-state, security, hooks, auth, sign-out]
applies_to: ["client/lib/*-job.ts", "client/lib/jobs.ts", "client/hooks/auth-session.ts", "client/hooks/useAccountSecurityActions.ts"]
symptoms: ["A background result disappears after a password or two-step change", "A page keeps loading although the request finished"]
severity: high
created: 2026-12-28
---

# A changed session token does not mean another person signed in, so work compared by token is lost after a password change
## Problem

A photo is read in the background. To keep one person's result from the next, `photo-job.ts` remembered the session token at the start and threw the result away if the token had changed at the end.

## Symptoms

- The photo's result never arrives after a password change, and the open page loads for ever.
- Its picture is deleted while the page still shows it.

## Root Cause

`changePassword`, `disableTwoStep` and `confirmEmailTwoStep` all call `establishSession`, which stores a new token for the **same** person. The token names a session, not a person.

## Solution

Don't compare. Every sign-out already runs `clearJobs()`, which ends each job. The result only has to check that it is still the current one:

```ts
if (kept.get(imageUri) !== mine) return;
```

## Prevention

- Isolate accounts at the event (sign-out clears), not by a comparison later.
- If something must be compared, compare the user's id.
- `tokenStorage.get()` never rejects: it gives `null` when there is no token **or** the read failed. Only `getOrThrow()` tells them apart. A stand-in whose `get()` rejects tests a case the app can't reach.
- Test it by renewing the session while the work runs, not only by signing out.

## Related Files

- `client/lib/photo-job.ts`, `client/lib/jobs.ts`, `client/hooks/auth-session.ts`

## See Also

- [clear the query cache on auth teardown](../conventions/clear-query-cache-on-auth-teardown-2026-05-30.md)
- [work that outlives its page](../design-patterns/work-that-outlives-its-page-lives-outside-the-page-2026-12-28.md)
