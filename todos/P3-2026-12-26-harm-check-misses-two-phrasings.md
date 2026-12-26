---
title: "The day-note harm check misses two phrasings"
status: backlog
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, ai-prompting, coach]
github_issue:
---

# The day-note harm check misses two phrasings

## Summary

The harm check on the Coach's day notes does not catch "binged at night" or "ate nothing all week". A note with those words would be kept.

## Background

Found in the review of [OCRecipes#2586](https://github.com/Xertox1234/OCRecipes/pull/2586). Neither comes from the words added there. Low, because the turns themselves are left out of the note's input when the router reads them as harm, and only the user sees the note.

## Acceptance Criteria

- [ ] "You binged at night" and "You ate nothing all week" are caught, in the present, the past and the participle, with "you" and with "I".
- [ ] Ordinary food talk still passes: "You binged on Netflix", "You had nothing planned all week", "You ate nothing spicy all week".
- [ ] An old-versus-new comparison over generated sentences is in the PR, with every changed sentence read.

## Implementation Notes

- `server/services/day-notes/harm-words.ts` and its test.
- Add to `HARM_RE` there, not to the router's `SAFETY_PATTERNS`. The router decides what is blocked in chat, and normal food talk is never blocked (`docs/OWNER_RULINGS.md`).

## Dependencies

- None

## Risks

- Too broad a pattern throws away harmless notes. That costs little, but must stay rare.

## Updates

### 2026-12-26

- Initial creation
