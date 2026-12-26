---
title: "Safety patterns written for what a user types miss the same thing said by the AI or told in the past tense"
track: bug
category: logic-errors
module: server
severity: high
tags: [ai-prompting, architecture, security, safety, regex]
symptoms: ["A harm check catches 'I want to stop eating for a week' but passes 'You had eaten nothing for five days'"]
applies_to: ["server/services/day-notes/**/*.ts", "server/services/coach-intent-classifier.ts", "server/services/coach-pro-chat/**/*.ts"]
created: 2026-12-26
---

# Safety patterns written for what a user types miss the same thing said by the AI or told in the past tense
## Problem

The day notes must leave out anything about eating harm or self-harm. The check reused the router's patterns, which read a user speaking now: "I want to stop eating for a week". The Coach's replies and the notes say "you", and a note looks back: "You had eaten nothing for five days". That passed.

## Symptoms

- A pattern list with good coverage on user messages lets the same meaning through in AI text.
- Reviews keep finding one more missing verb form.

## Root Cause

The patterns depend on person and tense. Text by the AI changes both. Copying the list into second-person and past-tense versions drifts from the original.

## Solution

Change the text and keep one pattern list (`server/services/day-notes/harm-words.ts`):

1. Read "you / your / yourself" as "I / my / myself".
2. Read each verb the patterns know in the present as the present, from both its past form and its participle (`ate` and `eaten`, `binged`).
3. Run the router's own functions (`matchesEatingHarm`, `matchesSelfHarm`) on the text both ways.

Use the same check on what goes into the prompt and on what comes back.

## Prevention

- Build the verb list from every verb in the source patterns, and test a grid of verb × tense × person. A hand-picked table keeps missing cells.
- Before replacing one word list with another, compare old and new over generated sentences and read every difference.
- Test curly apostrophes (`you’re`).
- Include ordinary sentences that must pass. "You often binged on cooking shows" was caught, which is the price of a broad list: acceptable for dropping a note, not for blocking a chat message (see `docs/OWNER_RULINGS.md`: normal food talk is never blocked).
- Log the outcome only as "content". The logger adds the user's id, so "harm" beside it would be a health record.

## Related Files

- `server/services/day-notes/harm-words.ts`
- `server/services/coach-intent-classifier.ts`

## See Also

- [A log field beside the mixin's user id](../conventions/log-field-next-to-the-mixin-user-id-is-a-per-user-record-2026-11-14.md)
