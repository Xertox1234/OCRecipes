---
title: "Recipe chat and Coach chat: one shared stream request, error mapping and abort/reconcile"
status: done
priority: low
created: 2026-11-30
updated: 2026-11-30
assignee:
labels: [deferred, client-state, maintainability]
github_issue:
---

# Recipe chat and Coach chat: one shared streaming client

## Summary

`useSendMessage` (recipe chats, `client/hooks/useChat.ts`) and `useCoachStream` (the Coach chat and the Ask Coach overlay, `client/hooks/useCoachStream.ts`) each build the same chat stream request, map its errors and handle abort and reconcile on their own. Pull the shared part into one helper both use.

## Background

The rest of audit row L118 (`docs/audits/2026-11-24-coach-chat.md`), split out of `todos/archive/P3-2026-11-26-two-chat-stacks-shared-plumbing.md` when that todo closed. The owner chose to merge the free and Coach Pro stacks (2026-11-30, `docs/superpowers/plans/2026-11-30-one-coach-chat.md`). ChatScreen is deleted, so the free Coach chat no longer uses `useSendMessage`. Two streaming clients remain: recipe chats and the Coach chat. The audit also counted the stale-mark invalidation in three more places.

## Acceptance Criteria

- [x] One shared helper for the chat stream request, its error mapping and abort/reconcile, used by both `useSendMessage` and `useCoachStream`.
- [x] The stale-mark invalidation (`invalidateQueries({ refetchType: "none" })` after an abort) is written once, or each copy says why it differs.
- [ ] Existing tests pass (`client/hooks/__tests__/useChat.test.ts`, `client/hooks/__tests__/useCoachStream.test.ts`, RecipeChatScreen and CoachChat tests). A recipe chat and a Coach chat checked on the simulator.

## Implementation Notes

- Files: `client/hooks/useChat.ts` (`useSendMessage`), `client/hooks/useCoachStream.ts`, `client/lib/sse-xhr.ts`, `client/lib/chat-error-copy.ts`.
- The two differ on purpose in places: recipe/remix turns keep generating after a disconnect and are polled (`pollUntilTurnSettled`); the Coach stream records the "Coach replied" mark (`notifyWhenAway`). Keep those in the callers.
- `useChat.ts` is 870 lines (audit S5); moving `useSendMessage` into its own file is a natural first step.

## Updates

### 2026-11-30

- Initial creation (split from the shared-plumbing todo, L118).

### 2026-11-30 (implementation)

- New `client/lib/chat-stream.ts`: `openChatStream` (URL, headers, health guard, `streamSse`), `handleChatStreamRefusal` (session-expiry check, error code, AI-sharing question), `pollChatTurnSettled` and `markChatTurnStale`. Both `useSendMessage` (`client/hooks/useChat.ts`) and `useCoachStream` use them. The recipe-chat poll and the Coach "Coach replied" mark stay in the callers.
- Criterion 1 evidence: `client/lib/chat-stream.ts`; its callers in `client/hooks/useChat.ts` (`useSendMessage`) and `client/hooks/useCoachStream.ts`; tests in `client/lib/__tests__/chat-stream.test.ts`.
- Criterion 2 evidence: `markChatTurnStale` in `client/lib/chat-stream.ts` is now the only copy. Three places call it: `useSendMessage`'s intentional-abort branch, the `CoachOverlayContent.tsx` unmount cleanup and the `CoachChat.tsx` unmount cleanup. The one place that differs, `useSendMessage`'s dead-socket branch, marks only the conversation list, and its comment explains why: the poll re-reads the messages itself.
- Criterion 3 needs a person: the existing tests pass (useChat, useCoachStream, RecipeChatScreen, CoachChat, CoachOverlayContent, recipe-finder). The simulator check of a recipe chat and a Coach chat needs paid AI sends, so it was not run. The orchestrator will quote the cost to the owner.
- `useSendMessage` was not moved out of `useChat.ts`. No criterion needs it, and moving a hook with a `try`/`finally` can change React Compiler coverage for the hooks left behind.
