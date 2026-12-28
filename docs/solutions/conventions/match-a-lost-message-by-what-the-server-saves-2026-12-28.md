---
title: "To find out whether a lost message arrived, match what the server saves, not what was typed, and count each saved one once"
track: knowledge
category: conventions
module: client
tags: [client-state, hooks, api, react-native, coach, optimistic-ui]
applies_to: ["client/components/coach/unsent-utils.ts", "client/hooks/useCoachHomeTurn.ts", "client/components/coach/message-text-utils.ts"]
created: 2026-12-28
---

# To find out whether a lost message arrived, match what the server saves, not what was typed, and count each saved one once
## Rule

A message that failed on the phone may have been saved, and even answered. Sending it again would spend a second daily message. So "Try again" reads the chat first, and these rules decide what it finds (`unsent-utils.ts`).

## Examples

- **Compare with the saved form.** The server trims, cuts at 2000 characters, drops control characters and covers prompt attacks with `[filtered]`. `sameWords` does the same to what was typed before it compares. If `sanitizeUserInput` changes, `sameWords` must change with it.
- **A saved question counts for one send.** Two equal messages, one sent and one failed, must not both match the same row. Those that succeeded take theirs first.
- **Look only after the newest message known when it was sent** (`after`), so that an equal question from last week is no match. Without a loaded chat, use the time, with slack for the phone's clock.
- **Only an answer proves it was dealt with.** A saved question without one may still need the retry.
- **Order is when it was said.** An unsent message stays above the next question saved after it. Drawn always at the end, it pushed the new reply off the screen. An answer alone moves nothing: it may be a late one to an older question.
- **An error derived from a list misses what never enters the list.** The "not sent" line came from the last typed send. A photo is no typed send, so the old error stayed after a photo had worked. Compare with the chat's newest entry of any kind.
- **Undo leaves a mark that outlives "Add again".** After an undo the words "Logged two eggs" are hidden. If adding again deleted the mark, the second undo would have nothing to hide them by. The mark changes its state instead.

## Why

The phone's list and the server's list are two accounts of one conversation. Each shortcut that takes them for equal shows up as a message sent twice, or one that seems lost.

## Exceptions

An id would beat matching by words, and there is one: `useCoachStream` sends a new `turnKey` with each send and the server stores it. But `CoachSend` doesn't keep it and the chat's list doesn't read it back, so today the match is by words.

## Related Files

- `client/components/coach/unsent-utils.ts`, `client/hooks/useCoachHomeTurn.ts`, `server/lib/ai-safety.ts`

## See Also

- [after a lost answer, say unknown and read again](after-a-lost-answer-say-unknown-and-read-again-2026-12-26.md)
