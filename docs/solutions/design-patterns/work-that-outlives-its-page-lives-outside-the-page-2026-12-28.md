---
title: "Work that goes on when its page closes needs a home outside the page, a deadline of its own, and one owner for its end"
track: knowledge
category: design-patterns
module: client
tags: [client-state, hooks, architecture, react-native, sign-out, background-work]
applies_to: ["client/lib/jobs.ts", "client/lib/*-job.ts", "client/hooks/usePhotoAnalysis.ts", "client/hooks/useReceiptScan.ts"]
created: 2026-12-28
---

# Work that goes on when its page closes needs a home outside the page, a deadline of its own, and one owner for its end
## When this applies

A request that the person may walk away from: reading a photo or a receipt, making a recipe, answering in the chat. Its state moves from the screen into a module store (`client/lib/photo-job.ts`, `receipt-job.ts`), and the list the pill draws is `client/lib/jobs.ts`. Closing the page used to clean everything up for free. Outside a page, each of these needs its own answer. Every one below was a bug or a review finding in PRs #2617 to #2619.

## Examples

**Give the request its own deadline.** Nobody is looking at a spinner any more, and `fetch` has no read timeout on Android. One request that never answers would hold up every later receipt. `fetchWithTimeout` stops its clock at the headers, so `receipt-scan.ts` races the whole send, body included, against a timer. (The photo goes through `File.upload`, which has native 60-second limits on Android.)

**Put it in the list before it starts.** A second receipt waits for the first. Until it had a job of its own ("Your receipt is next"), leaving its page deleted it.

**End it on sign-out, and don't compare tokens instead.** See [a new token is not a new person](../logic-errors/a-new-session-token-is-not-a-new-person-2026-12-28.md).

**Let the work listen to sign-out.** `onJobsCleared(clean)` lets each kind of job clean up after itself. If the sign-out code called each kind, it would have to load all their code. The listener is needed besides the list: a result already seen is no longer in the list, but its page still shows it and its picture is still on disk.

**Key it by everything that changes the answer.** The photo job is stored by picture. The same picture picked for another purpose first showed the old purpose's foods, and kept them if the new reading failed. The page now checks `job?.intent === intent`.

**Keep the params the page opened with.** The pill opens the page with an equal but new array. An effect that depends on it would count that as another receipt: `const [uris] = useState(photoUris)`.

**Stop the background read after the save succeeded, not at the tap.** The person can add the quick list while the AI still reads. Stopping at the tap lost the AI's list when the add failed. Not stopping at all offered the same food twice. Put it in the `onSuccess` of `useMutation` itself: the one passed to `mutate()` doesn't run once the page has closed.

**Replace what `useMutation` did for you, if it was one.** The `MutationCache` in `query-client.ts` reports every failed mutation and shows a message. A plain async function gets neither, so call `reportError` yourself, and leave out refusals (4xx), which are not faults.

**Delete files at every end.** The page closing after it showed the result, the pill put away, sign-out, and the next start when the app was closed in the middle (`left-pictures.ts`).

## Why

A component's unmount is a clean-up nobody notices until it is gone. The failures are quiet: a picture left on disk, a queue that never moves, the last person's meal offered to the next one.

## Exceptions

Work that is worthless without its page, such as a search as you type, should still be aborted on unmount.

## Related Files

- `client/lib/jobs.ts`, `client/lib/photo-job.ts`, `client/lib/receipt-job.ts`, `client/lib/receipt-scan.ts`, `client/lib/left-pictures.ts`
- `client/hooks/useReceiptScan.ts`, `client/hooks/usePhotoAnalysis.ts`

## See Also

- [client fetch deadline composed with the caller's signal](client-fetch-deadline-composed-with-caller-signal-2026-10-30.md)
- [chat card state lives outside the card](../conventions/chat-card-state-lives-outside-the-card-2026-12-26.md)
