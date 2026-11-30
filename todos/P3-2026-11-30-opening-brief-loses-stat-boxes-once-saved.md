---
title: "The opening brief loses its stat boxes once the first message is sent"
status: backlog
priority: low
created: 2026-11-30
updated: 2026-11-30
assignee:
labels: [deferred, client-state]
github_issue:
---

# The opening brief loses its stat boxes once the first message is sent

## Summary

On a new Coach Pro chat the opening brief shows "1,949 Remaining" and "146 g Protein to go" boxes. After the first
message the brief is saved as a plain assistant row and redraws as text only, so the boxes disappear.

## Background

Seen on the simulator 2026-11-30 (demo account, local server, main at 5abb40fd1 + #2159). The saved row had no
`metadata.blocks`: `select ... from chat_messages` showed the brief with blocks `-` and the reply with `checked_trail`.
Not caused by #2159 (its diff does not touch the brief). The free users who join the one chat screen in part 3 of
`docs/superpowers/plans/2026-11-30-one-coach-chat.md` will see the same thing.

## Acceptance Criteria

- [ ] The saved opening brief keeps the blocks it was shown with (or redraws them), so the boxes stay after the first
      message.
- [ ] A test covers the brief before and after the acknowledge-once save.

## Implementation Notes

- Look at how the brief is sent with the first turn (`openingBrief` in the stream body) and saved by the server
  (`server/routes/chat*.ts`, the acknowledge-once path), and whether its blocks are passed.
