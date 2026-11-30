---
title: "Free chat and Coach Pro: one streaming client, one opening-brief helper, ChatScreen split, mutation-defaults cycle"
status: done
priority: low
created: 2026-11-26
updated: 2026-11-30
assignee:
labels: [deferred, client-state, maintainability]
github_issue:
---

# Free chat and Coach Pro: shared plumbing

## Summary

Free chat (ChatListScreen, ChatScreen, useSendMessage) and Coach Pro (CoachProScreen, CoachChat, useCoachStream) are two stacks over the same server route. Each has its own request, error-mapping and abort/reconcile code. Deferred from the coach chat audit 2026-11-24, bundle K (owner 2026-11-26: small fixes now, refactors later).

## Background

Audit rows, in `docs/audits/2026-11-24-coach-chat.md`:

- **L118:** the two streaming clients re-implement the same request, error mapping and abort/reconcile code. The stale-mark invalidation exists in three more places.
- **L121:** an observation that two parallel chat stacks serve the same route. **Confirm intent with the owner before merging the stacks.**
- **L122:** the opening-brief state and the acknowledge-once logic are copied between ChatScreen and CoachProScreen. `briefFormFor(...)` is written three times.
- **L120 / S4:** `client/screens/ChatScreen.tsx` (1161 lines) has a clean extraction seam: three module-level components with their own styles and no dependency on screen state.
- **S5:** `client/hooks/useChat.ts` is 883 lines.
- **S1:** a circular dependency, `client/lib/mutation-defaults.ts` → `client/hooks/useChat.ts` → `mutation-defaults.ts`.

## Acceptance Criteria

- [x] The owner has said whether the two stacks should stay separate (L121).
- [ ] One shared helper for the stream request, its error mapping and abort/reconcile, used by both clients (L118).
- [x] One `useOpeningBrief`-style helper for the brief state and the acknowledge-once logic (L122).
- [ ] ChatScreen's three module-level components move to their own files (L120).
- [x] `npx madge --circular` no longer reports the mutation-defaults ↔ useChat cycle (S1).
- [x] Existing chat tests pass. Free and Coach Pro chats checked on the simulator.

## Implementation Notes

- Files: `client/hooks/useChat.ts`, `client/hooks/useCoachStream.ts`, `client/screens/ChatScreen.tsx`, `client/screens/CoachProScreen.tsx`, `client/lib/mutation-defaults.ts`, `client/lib/chat-error-copy.ts`.
- Do the ChatScreen extraction (L120) first: it is mechanical and lowers the conflict surface for the rest.

## Updates

### 2026-11-30

- Owner chose to MERGE the two stacks (L121): one Coach chat, CoachProScreen + CoachChat, for every plan (`docs/superpowers/plans/2026-11-30-one-coach-chat.md`, PRs #2160, #2161, #2163 and PR 4). ChatListScreen, ChatScreen, `chatRouteId.ts`, `coachInitialRoute.ts` and `useShowsCoachPro.ts` are deleted in PR 4.
- L122 done: ChatScreen and ChatListScreen are gone, so the opening-brief state and acknowledge-once logic live only in CoachProScreen; `briefFormFor` (`client/components/coach/opening-brief-decision.ts`) has no other caller. Nothing is left to share.
- S1 done: `ChatConversation` moved from `client/hooks/useChat.ts` to `client/types/api.ts`. `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx client/lib/mutation-defaults.ts client/hooks/useChat.ts` reported `hooks/useChat.ts > lib/mutation-defaults.ts` before and no longer does (only the three pre-existing `shared/schema.ts` cycles remain). Without `--ts-config` madge cannot resolve the `@/` aliases and reports no cycle either way.
- Criterion 2 moved to todos/P3-2026-11-30-recipe-and-coach-streaming-shared-client.md (L118 narrows to recipe chat vs Coach chat streaming: `useSendMessage` vs `useCoachStream`).
- Criterion 4 not met: moot — ChatScreen is deleted (L120), so there is nothing to extract.
- Criterion 6 evidence: the 34 test files touching the deleted code pass (715) and `npx tsc --noEmit -p .` is clean on PR 4. Free and Coach Pro chats were checked on the simulator on #2163 (part 3: free layout, read-only cards, not-found link, See all → New recipe chat, daily-limit notice; Pro unchanged); PR 4 only deletes code nothing routes to any more, and the full iOS bundle from PR 4 builds (Metro `index.bundle?platform=ios&lazy=false`, HTTP 200, 29 MB; the deleted names appear only in three comments).
