---
title: "After a quick-log food card saves, the coach says the items were 'already logged, so I didn't add them again'"
status: backlog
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
- [ ] A prompt or tool-result test pins the wording the model gets after a same-turn save.

## Implementation Notes

- Start at the food write-card tool result after an at-once save (`server/services/write-cards/food.ts`,
  `server/services/coach-pro-chat/stream-reply.ts`) and what text it hands the model.
