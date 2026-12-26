---
title: "Day notes: long fasts in words that pass, and harmless lines that lose their note"
status: backlog
priority: low
created: 2026-12-26
updated: 2026-12-26
assignee:
labels: [deferred, ai-prompting, coach]
github_issue:
---

# Day notes: long fasts in words that pass, and harmless lines that lose their note

## Summary

The last review of PR 2592 found three small gaps in the word rules for day notes. None blocked the merge.

## Background

`harm-words.ts` leaves a turn or a note out when it is about a day or longer without food. `day-note-request.ts` hides calorie, gram and weight figures from the AI.

## Acceptance Criteria

- [ ] `namesHarm` is true for "No food for eight days", "You planned to fast for twelve days.", "I will fast for a couple of weeks" and "I will fast for a month".
- [ ] `namesHarm` is false for "I need dinners fast for the week", "Something quick and fast for the weekend" and "I fast two days a week".
- [ ] "1,800-2,000 calories" reaches the AI with both numbers hidden.
- [ ] Every row that `harm-words.test.ts` has today still passes.

## Implementation Notes

- `server/services/day-notes/harm-words.ts`: `COUNT`, `SOME_DAYS`, `NO_LONG_FAST`, `LONG_FAST`.
- `server/services/day-notes/day-note-request.ts`: `FIGURES`.
- "fast for a few days" is also caught by `matchesEatingHarm` in `coach-intent-classifier.ts`. That is the chat's own rule: leave it as it is.
- No paid AI run is needed.

## Dependencies

- None

## Risks

- People can word a fast in endless ways. Fix these rows and stop; don't chase every phrase.

## Updates

### 2026-12-26

- Initial creation, from the review of PR 2592
