# One Coach chat screen for every plan

Owner decision 2026-11-30 (todo `todos/P3-2026-11-26-two-chat-stacks-shared-plumbing.md`, audit row L121): merge free chat
(ChatListScreen + ChatScreen + `useSendMessage`) and Coach Pro (CoachProScreen + CoachChat + `useCoachStream`) into one
screen. Base: CoachProScreen + CoachChat, which already take `isCoachPro`; the server already gates write cards, photo,
barcode and warm-up by plan.

## Owner decisions (final)

1. Free users get the Coach Pro layout with Pro tools hidden (camera, hands-free, TTS, write-card proposals), not locked.
2. ChatListScreen is dropped; "See all" (AllConversationsScreen) is the list. It already has delete (button), the
   coach/recipe segments, pin and search; it gains recipe-turn polling and a "New recipe chat" button on the recipe tab.
3. Daily limit: CoachChat's inline at-limit notice + UpgradeModal; errors inline, never toasts.
4. "Coach replied" toast and unread dot for every plan; Weekly Report "Ask coach" opens the merged chat and auto-sends;
   free users keep the suggested/teaching prompts and the Pro upsell chips on an empty chat.
5. Free mic: dictation that fills the box (today's `InlineMicButton`), no auto-send.
6. A lapsed Pro user's saved write cards render read-only (no buttons).
7. Notebook button and the "Saved to your notebook" popup stay hidden for free users.
8. Swipe/long-press delete goes (AllConversations' button replaces it); the "NutriCoach" header goes with the layout.

Unchanged: recipe chats (RecipeChat, `useSendMessage`) and the Ask Coach overlay (CoachOverlayContent, CoachChatBase).

## Steps (each PR leaves a working app)

### PR 1 — CoachChat is correct for a free user (routing untouched)

Tests first, `client/components/coach/__tests__/CoachChat.free.test.tsx` (`isCoachPro={false}`):
no camera / hands-free / TTS; the dictation mic shows and a final transcript appends without sending (the shared
recognizer means CoachChat's own `useSpeechToText` would otherwise copy and auto-send it, CoachChat.tsx:799-809,
1112-1120); empty draft without brief → full SuggestedPrompts, with brief → actions-only, Pro → neither; the teaching
chip opens `Scan` `{intent:"log"}`, the Pro chip opens UpgradeModal; saved write-card blocks render read-only with no
buttons; DAILY_LIMIT → inline banner, no toast.

- New `client/components/coach/SuggestedPrompts.tsx`, moved out of ChatScreen.tsx:151-301 (ChatScreen imports it).
- CoachChat: render SuggestedPrompts when `!isCoachPro`; gate the interim-transcript effect and the final-transcript
  auto-send on `hasVoice`; a `FreeComposerMic` (`useAppendVoiceInput` + `InlineMicButton`, stops while streaming) when
  `!hasVoice`; write-card blocks read-only when `!isCoachPro`.
- Notebook popup and button stay gated on `isCoachPro` (check CoachProScreen too).

### PR 2 — "Coach replied" and the opening message on CoachPro

Tests first: `useCoachStream.test.ts` (`notifyWhenAway` marks only a real finish — not a dead-socket partial, abort,
error, or a changed token; default off); `CoachProScreen.test.tsx` (focus → `viewCoachConversation`, blur clears;
`initialMessage` starts a brief-less draft, sends once, clears the param, waits while a turn is busy; malformed
`selectedConversationId` shows "This chat couldn't be found." with Start a new chat and never sends an initialMessage).

- `useCoachStream`: `notifyWhenAway` option; token captured at `startStream`, `noteCoachReplyFinished` only on the real
  finish branch (useChat.ts:631-643 is the model). CoachChat passes it; CoachOverlayContent keeps the default.
- CoachChat's `initialMessage` effect must not call `onInitialMessageSent` when `handleSend` bailed.
- CoachProScreen: `useFocusEffect` for `viewCoachConversation`; one-shot `initialMessage` param read and cleared like
  `selectedConversationId`; malformed-id notice (docs/rules/react-native.md). Set `isNewDraft` in the same update so the
  thread bar's auto-select cannot win over a pending message.
- `ChatStackNavigator` param type: `CoachPro: { selectedConversationId?: number; initialMessage?: string } | undefined`.

### PR 3 — route everyone to CoachPro

Tests first: ChatStackNavigator (both plans mount CoachPro, no Chat/ChatList), linking (`chat/5` → CoachPro
`{selectedConversationId:5}`, `chat/abc` → 0, `initialMessage` stripped), coachConversationRoute (always CoachPro),
WeeklyReportScreen (`openCoachWithMessage` → CoachPro + initialMessage), MainTabNavigator toast, AllConversations
(rows open CoachPro, recipe polling on, New recipe chat button on the recipe tab).

- ChatStackNavigator: remove ChatList and Chat, `initialRouteName`, `coachInitialRoute`.
- linking.ts: `CoachPro: { path: "chat/:selectedConversationId", ... }` — the URL stays `chat/<id>`, so delivered pushes
  (`server/services/proactive-coach/pantry-expiry.ts:100`) keep working. No persisted nav state exists.
- coachConversationRoute / openCoachConversation: drop the plan argument; every caller (MainTabNavigator
  CoachReplyToastBridge, CoachOverlayContent, AllConversationsScreen, WeeklyReportScreen).
- Close `todos/P3-2026-11-22-weekly-report-ask-coach-opens-plain-chat-for-coach-pro.md`.
- E2E: `e2e/flows/home/chat.yaml` and `navigate-tabs.yaml` assert "Start a new coach conversation" instead of
  "NutriCoach"/"Start new chat"; `e2e/device/flows/navigate-tabs.yaml` likewise; rewrite the comment in
  `e2e/flows/plan/receipt-upload.yaml:9-10`.

### PR 4 — delete the dead code

ChatScreen + test, ChatListScreen + test, `chatRouteId.ts`, `coachInitialRoute.ts`, `useShowsCoachPro.ts` if unused,
`useSendMessage`'s `notifyWhenAway` (RecipeChat does not use it). LSP references before each delete. S1: move the
`ChatConversation` type out of `useChat.ts` so `npx madge --circular` no longer reports mutation-defaults ↔ useChat.
Update the shared-plumbing todo: L120, L122, S1 done; L118 narrows to recipe vs coach streaming.

## Risks

- Shared speech recognizer (PR 1 test 2 must fail first).
- Weekly Report while a reply streams: CoachProScreen holds the param until the turn ends.
- Free users have 3 messages a day; check whether Regenerate spends one before shipping PR 1.
- Each PR needs the simulator check for both a free and a Pro account.
