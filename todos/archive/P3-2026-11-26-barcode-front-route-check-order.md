---
title: "/barcode-front: check the conversation before reading the image"
status: done
priority: low
created: 2026-11-26
updated: 2026-12-01
assignee:
labels: [deferred, server]
github_issue:
---

# /barcode-front: check the conversation before reading the image

## Summary

`server/routes/chat-barcode-front.ts` runs the body parse, the AI checks and
the image check (`requireValidImage`) before `answerPhoneRead` looks up the
conversation and the plan. `server/routes/chat-photo.ts` checks the
conversation first. Nothing is stored or spent out of order: a request for a
conversation the user doesn't own, or a recipe chat, only does some wasted
work before its 404 or 400. The server review of the front-of-pack step
noted it as non-blocking.

## Background

Found in the server review of the front-of-pack step (2026-11-26). The route
reads the image at `server/routes/chat-barcode-front.ts:94` (`requireValidImage`)
and then calls `answerPhoneRead` (`:98`), which does the conversation lookup.
`answerPhoneRead` is defined in `server/routes/chat-barcode.ts:139`.

## Acceptance Criteria

- [x] The conversation lookup and type check run before `requireValidImage`
      (for example, an `answerPhoneRead` option to take a pre-checked
      conversation), matching chat-photo's order.
- [x] `server/routes/__tests__/chat-barcode-front.test.ts` asserts a 404 for
      another user's conversation before the image is read.

## Implementation Notes

- Copy the order from `server/routes/chat-photo.ts`: ownership and type check first, then the image.
- Keep the 404 for another user's conversation (never 403), so a conversation id's existence is not revealed.
- If `answerPhoneRead` gains a pre-checked-conversation option, the `/label` caller in `server/routes/chat-barcode.ts` keeps its current behaviour; its tests stay green.
- Review: server-reviewer + security-auditor (ownership check order). The auto-merge guard holds `server/routes/` for individual review.

## Scope Contract

- **Mechanisms to use:** the existing storage lookup and route helpers.
- **Files in scope:** `server/routes/chat-barcode-front.ts`, `server/routes/chat-barcode.ts` (`answerPhoneRead` only), `server/routes/__tests__/chat-barcode-front.test.ts`, `server/routes/__tests__/chat-barcode.test.ts`.
- No new mechanisms, files, or abstractions beyond those listed.

## Dependencies

- None.

## Risks

- Moving the lookup must not let a request skip it: the test for another user's conversation is the control.

## Updates

### 2026-11-26

- Initial creation (server review, non-blocking).

### 2026-12-01

- Triage: rewritten to the template (Implementation Notes, Scope Contract, fixed `__tests__` paths). Still current: the image is read at `:94` before the lookup.

### 2026-12-02

- Criterion 1 evidence: `checkCoachConversation` in server/routes/chat-barcode.ts, called first in chat-barcode-front.ts; `answerPhoneRead` takes `checkedConversationId`.
- Criterion 2 evidence: chat-barcode-front.test.ts "404s another user's conversation before the image is read".
