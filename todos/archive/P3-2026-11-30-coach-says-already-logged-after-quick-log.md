---
title: "After a quick-log food card saves, the coach says the items were 'already logged, so I didn't add them again'"
status: done
priority: low
created: 2026-11-30
updated: 2026-11-30
assignee:
labels: [deferred, ai-prompting]
github_issue:
---

# After a quick-log food card saves, the coach says the items were "already logged"

## Summary

"Log two scrambled eggs and a slice of toast for breakfast" logged once (one `food` card, status saved, two
`daily_logs` rows, "Logged to Breakfast · 224 cal" with Undo), but the reply said "Those breakfast items are already
logged, so I didn't add them again." Nothing had been logged before that turn.

## Background

Seen on the simulator 2026-11-30 (demo account, local server, Gemini via the live provider). The card saves itself in
the same turn (quick log), and the tool result the model reads back apparently looks like an earlier log. The data is
right; only the wording is wrong, and it suggests to the user that nothing happened.

## Acceptance Criteria

- [ ] After a quick-log save in the same turn, the reply confirms the log (for example "Logged to breakfast").
- [x] A prompt or tool-result test pins the wording the model gets after a same-turn save.

## Implementation Notes

- Start at the food write-card tool result after an at-once save (`server/services/write-cards/food.ts`,
  `server/services/coach-pro-chat/stream-reply.ts`) and what text it hands the model.

## Updates

### 2026-11-30

- Cause, from the saved sighting turn in the local dev database (conversation 199482, read-only): the conversation
  has exactly one `coach_write_cards` row (food, saved, `loggedAtOnce`), created during that turn, and the turn's trail
  names "food card" once. Tool calls are not stored, so "ran once" is inferred; a second call in the same turn would
  have left a second (live) card row, and there is none. There was no earlier logged card, so the later-turn
  "Already logged in this chat" context line was not sent either.
- The model read the tool result `LOGGED_AT_ONCE_MESSAGE` ("This food is already logged … Do not call log_food_item
  again … that would log it twice") as an earlier log it had skipped, and the reply's wording mirrors it. Reworded it
  (`server/services/write-cards/results.ts`) to open "This call just logged this food …", tell the model to say it
  logged it and mention Undo, with the no-second-call warning last. The quick-log prompt rule
  (`server/services/coach-blocks.ts`) quotes the same opening words.
- Criterion 1 needs a person: one live quick-log turn on the simulator ("Log two scrambled eggs and a slice of toast
  for breakfast") to see the reply now confirms the log. No paid AI call was made in this run.
- Criterion 2 evidence: `server/services/write-cards/__tests__/results.test.ts` ("says a small log was logged at once
  and can be undone"), `server/services/__tests__/coach-blocks.test.ts` (quickLog prompt test),
  `server/services/__tests__/nutrition-coach-offer-tool.test.ts` (offer tool system prompt).
