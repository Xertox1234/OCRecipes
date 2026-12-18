# Coach v2, Phase 2: the new home and one continuous chat

Status: in build (2026-12-16). Plan: "How we build the new Coach chat", Phase 2
(https://claude.ai/artifact/BhgNVLTriAC2xyTcwSqFXQ). Ruling: OWNER_RULINGS.md, "The Coach
becomes the app". Layout from the approved Phase 0 mockups
(https://claude.ai/artifact/5joqVHP3Fd5SdBh4rV9ATj), in today's look. Continuous chat research:
https://claude.ai/artifact/Pu8Y15RnKU2Qjk94yDHuDZ.

## Decisions

| Topic                | Decision                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List library         | **LegendList** (Will, 2026-12-16, after the Samsung test in #2368: FlashList dropped fewer frames but blanked for ~2 s after a hard fling; LegendList never blanked). Kept behind one `TimelineList` wrapper so it can be swapped.                                                                                                                                                      |
| The switch           | `coachV2`, a per-device preference (AsyncStorage), toggled in Settings in development builds. Off by default; today's Coach is untouched while it is off. Phase 6 turns it on for everyone.                                                                                                                                                                                             |
| Where the home lives | Inside today's tab navigator, so every existing `navigate("Main", { screen: ... })` keeps working. With the switch on: the app starts on the Coach tab, the tab bar is never drawn, the Coach sheet can't be dragged closed, and the Coach stack's root (`CoachPro` route name, same params) renders `CoachHomeScreen`.                                                                 |
| Side menu            | A custom drawer on Gesture Handler (no new dependency). Areas: Today, Recipes, Plan, Grocery, Pantry, Family, Progress, then Settings. Recipes, Grocery and Pantry open inside the Coach stack (back returns to the chat); the rest open in their own tab, where a floating "Coach" button returns to the chat. Search and Side chats join the menu when they work (timeline, Phase 5). |
| One main chat        | New Coach messages go to one main coach conversation (`metadata.main = true`, created on first use). Existing coach conversations are not moved; the timeline reads all of them by date. Side chats (recipe chat, remix) stay separate.                                                                                                                                                 |
| Model context        | For the main conversation, the turn loads the recent window: messages since the last gap of 3 hours or more, capped at today's 20 and the token budget. Older memory comes from the notebook and, in Phase 5, the history search tool.                                                                                                                                                  |
| Paging               | `GET /api/chat/timeline?before=<messageId>&limit=50` returns the user's coach messages across all coach conversations, newest first, by (createdAt, id). Cursor, not page numbers.                                                                                                                                                                                                      |

## PRs, in build order

1. Switch, new home shell: header (menu, day pill, search), stage, composer; sends to the
   main conversation and shows the reply on the stage. Tab bar hidden under the switch.
2. Side menu with the areas; Coach button back from each area; Android back from the home
   leaves the app instead of closing the sheet.
3. Server: main conversation (find or create), timeline endpoint with cursor paging, recent
   window for the main conversation's model context. Server tests.
4. Timeline on LegendList: day dividers, sticky day pill, back-to-now chevron, older pages on
   scroll up, the stage at the bottom.
5. Existing cards drawn in the timeline as previews and receipts (old card bodies, new host).

## Gate

Daily use for a few days with real history; scrolling stays smooth on a seeded account with
5,000 messages.

## Out of scope

The morph and hero cards (Phase 3), composed cards and history search (Phase 5), any paid AI
call, any OTA update.
