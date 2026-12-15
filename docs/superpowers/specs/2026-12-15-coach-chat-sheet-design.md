# Coach chat as a full-height sheet — plan

Status: waiting on owner OK. Mockups: https://claude.ai/artifact/KqsHZcv6niPoJ9EDNo22cs (row C + Composer).

## What the owner decided (2026-12-15)

- **Variant C.** The Coach opens as a full-height sheet over the tab you were on. A grab handle sits under the status bar. Swipe down from the handle or header (or Android back) and you land on that tab again. No tab bar while the Coach is open.
- **The Coach button stays in the tab bar.** Tapping it slides the sheet up instead of switching tabs. The unread / reminder dot stays on it.
- **Header:** menu button left, new-chat pencil right, the thread's name small in the middle. The "Coach" title, the thread chips and the Conversations icon go.
- **Menu** (slides in from the left; C uses the A board, no Home/Plan/Profile rows): search (opens All conversations with its existing search focused), Notebook, Recent conversations, All conversations. **Reminders is an addition, not a move** (owner said yes, 2026-12-15): today it lives only in Profile (`CoachReminders` in `ProfileStackNavigator`), so the menu row is a new cross-stack entry point; the route-reachability test must cover it.
- **Composer:** "+" on the left (take a photo, choose a photo, scan a barcode, and the realtime voice call when its switch is on), a grey dictate mic inside the field, and ONE orange button: hands-free at rest, Send while typing. Today camera, mic and hands-free are Coach Pro only (`CoachChat.tsx`, the field adornments). On the free plan the "+" and the mic stay hidden and the orange button is Send, as today. With a screen reader on, hands-free is hidden today, so the orange button is Send there too.
- **Check-in answer buttons** come off the bubble. They show in a row above the composer only while the text field is focused ("they can appear when I click the text area"). Mockups: the two C check-in boards.
- **Ways out without a swipe:** the grab handle is a real button ("Close Coach", 44pt target), and VoiceOver's escape gesture and Android back close the sheet too, so screen-reader and switch users are never stuck.
- **Screens the Coach opens** (grocery lists, cookbooks, recipes, pushed inside the Coach stack) keep their normal back button. Drag-to-close works only on the chat itself.
- Unchanged: reply actions (read aloud, report, regenerate), the pinned card, the brief bubble's text, the limit banner, the centred greeting, colours and type (theme.ts only).

## The one technical risk, and how the plan avoids it

Today the Coach is a tab, so leaving it keeps the chat mounted: a reply still streaming finishes in the background and the "Coach replied — tap to open" toast fires. The obvious build, a root modal screen, unmounts the chat on close, and `useCoachStream` aborts the stream on unmount (`client/hooks/useCoachStream.ts`, the unmount cleanup). A reply would be lost every time someone swipes away mid-answer.

So the Coach **stays a tab underneath** and is only dressed as a sheet:

- the tab bar is hidden while the Coach tab is focused;
- opening plays a slide-up, closing plays a slide-down and jumps back to the tab you came from;
- the routes (`CoachTab` → `CoachPro`, `openCoachConversation`, deep links in `linking.ts`, `returnToTab`) and the unread-reply focus logic stay as they are.

**Step 0 (spike, about half a day, nothing merged):** prove that during the drag the tab underneath can be shown behind the sliding Coach, with bottom-tabs 7 + reanimated + gesture-handler (all installed, no new dependency). If the tab navigator can't show both, the fallback is a Coach layer that is always mounted above the tabs and slides off-screen when closed. That keeps the stream alive the same way, but it needs an explicit "sheet open" flag for the unread logic, since the screen keeps focus while hidden. I report which way the spike went before slice 1.

**Acceptance scenario for Step 0 and slice 1:** start a Coach reply, swipe the sheet closed while it is still streaming, and the reply completes, is saved, and the "Coach replied — tap to open" toast fires. Android back from the Coach returns to the tab you came from, not the first tab.

## Step 0 result (2026-12-15, iOS simulator; spike branch `spike/coach-sheet-step0`, local only)

- **Stock bottom-tabs can't do it.** Its scene view sets every unfocused tab to `display: none` (react-native-screens, with or without `detachInactiveScreens`), so the tab underneath was blank.
- **What works:** a small tab navigator on the same `TabRouter` (`useNavigationBuilder`) that draws the scenes itself and reuses the stock `BottomTabBar`. Routes, deep links, `openCoachConversation` and the unread logic stay as they are. Seen: Plan shows under the Coach mid-drag; tap-close and flick-close both land on the tab the Coach came from, with the tab bar back. Hidden tabs are out of the accessibility tree. The Coach reports a tab-bar height of 0, so the gap under the composer goes.
- **Cost:** we own the tab scene container. The tab cross-fade (owner ruling 2026-10-19) is not rebuilt yet; slice 1 restores it or asks.
- **Found:** the grab handle must sit below the status bar (iOS takes touches there for scroll-to-top); a drag during the 320 ms opening slide is ignored (slice 1: let the drag take over the animation); the sheet needs a visible top edge (radius or shadow) where it meets the tab behind.
- **A reply survives a close** (two paid messages, owner OK 2026-12-15): sent, closed within a second; the full reply was saved, the unread dot lit, and the "Coach replied — tap to open" toast showed over Plan.
- **Not yet checked:** a pushed screen having no drag; Android, including the back button; whether the tab buttons are still in the accessibility tree (the simulator's reader didn't list them; compare with the stock bar in slice 1).

## Slices (one PR each, in order)

1. **Sheet shell.** Hidden tab bar on Coach, slide up and down, grab handle, drag-to-close from the handle and header only (dragging the chat still scrolls), Android back closes, remembers the previous tab. Pure logic (close threshold from distance and speed, previous-tab tracking) goes in a `*-utils.ts` with Vitest tests written first.
2. **Header and menu.** New header; own slide-in menu panel (reanimated, no drawer library); Notebook, Reminders and conversations move into it; the chips and the Conversations icon are removed.
3. **Composer.** "+" menu reusing the camera button's three actions; mic inside the field; one orange button; the check-in answer buttons shown only while the field is focused (a tested `*-utils.ts` helper decides visibility).
4. **Check.** (The OWNER_RULINGS entry lands with this spec, not here, since the chips answer reverses a 2026-12-14 line other sessions read.) The cook flows S01–S03 updated (they tap Conversations today); a re-score with the critics already OK'd for this track; iOS simulator plus an Android build check.

## Tests and checks

- Strict TDD for each `*-utils.ts` helper; `scripts/__tests__/navigation-route-reachability.test.ts` must stay green.
- One review pass per PR with the roster in `docs/AI_WORKFLOW.md`; CI is the judge.
- No OTA: phones update at roadmap end.

## Not in scope

The Plan, Home and Profile screens; the Coach's message content; dark-mode restyling beyond what theme.ts already gives.
