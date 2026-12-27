# Line stage 3: the chat — implementation plan

> **For agentic workers:** the repo's `CLAUDE.md` decides process: TDD on the one test file you are
> writing, one review pass per PR plus one confirmation, the reviewer roster in `docs/AI_WORKFLOW.md`.
> Steps use checkbox (`- [ ]`) syntax.

**Goal:** The Coach chat looks and moves the way the owner picked: words without bubbles, one line that waits, a
message line without a box, words that lift into the chat, a mic that swells with the voice, calories left at the
top, and a menu behind the page.

**Architecture:** New parts sit beside today's in `client/components/coach/`, with their sums in tested plain functions, and
`CoachHomeScreen` moves onto them one PR at a time. `useCoachHomeTurn` keeps deciding what was sent and saved; only
where a failed message is shown changes. Shared chat files (`ChatBubble`, `CoachChatBase`) keep their look for the
recipe chat and the card results page.

**Tech stack:** Reanimated 4.7, Gesture Handler 3.3, LegendList, `react-native-svg`, all installed. Nothing new, no
store build, no database change.

**Spec:** `docs/superpowers/specs/2026-12-24-line-redesign-design.md`, sections 2, 3, 5, 9.
**Numbers and limits:** `docs/superpowers/specs/2026-12-25-line-parts.md`.
**Needs:** PR #2603 (one Coach), merged. PR 6 here also needs the tab bar gone (Phase 6, step P5), because both change how
an area opens from the menu.

## What is already done

Report, thumbs, reasons, copy, read aloud and Try again are in the new Coach (#2596, #2597, #2602). Search already has its
own page, four filters, last five searches and stepping. This plan changes how those look and where they open from,
nothing they do.

## Global constraints

- Motion only through `kitAnimate` and `KIT_SPRINGS`; haptics only through `useKitHaptics`. No part sets its own.
- Reduce Motion: no travel, growing or running line. Words, colours and numbers still change. Haptics off.
- Every drag has a tap that does the same, with a name a screen reader can say. Targets at least 44 by 44.
- One line on screen: `WaitingLine` is drawn in one place, the turn in flight.
- Colours by role: `link` for your words and suggestions, `text` and `textSecondary` for the Coach, `accentSolid` with
  `onAccent` for the mic, `control` for the line and the bloom, `accentWash` for the patch at the top.
- Lemon and all black: outline suggestions, underline links in a sentence.
- Voice errors, voice calls, "next" and "repeat" while cooking, the AI notice and the daily limit keep working as today,
  with today's words.
- No card file changes (stage 4), except `QuickReplies`, which is a suggestion and not a card.
- Before removing a control, search `e2e/` for its name and test ID, and move any flow that uses it in the same PR.

## Review focus

1. "Try again" after a lost connection must never spend a second message when the first one did arrive (Task 5).
2. The newest reply shrinking inside the list must not jump the chat under someone reading further up (Task 2).
3. The first sentence with "1.5 cups", "e.g. rice", bold across the full stop, or a reply that opens with a list
   (Task 1); and it must not change size while the reply is still arriving.
4. Sending again while the first message is in the air, or a message so long it wraps differently (Task 8).
5. Report can still be reached on every saved reply, old and new, by touch, VoiceOver and TalkBack (Task 3).

## Files

| File in `client/components/coach/`                                                              | Job                                             |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Create `Messages.tsx`, `message-text-utils.ts`                                                  | Your words, the Coach's words, words not sent   |
| Modify `CoachHomeReply.tsx`, `ReplyActions.tsx`                                                 | Read aloud and three dots                       |
| Modify `blocks/QuickReplies.tsx`                                                                | Suggestions as plain lines                      |
| Modify `CoachLiveExchange.tsx`, `coach-thinking-utils.ts`                                       | The waiting line in place of the grey card      |
| Create `waiting-shape-utils.ts`                                                                 | Which drawing goes with which job               |
| Modify `../../hooks/useCoachHomeTurn.ts`, `useCoachStream.ts`                                   | Words not sent; the job behind a step           |
| Modify `server/services/coach-pro-chat/{types,stream-reply}.ts`, `server/services/chat-turn.ts` | The step event also names its tool              |
| Create `MessageLine.tsx`, `message-line-utils.ts`                                               | Words, scan, and the one round button           |
| Create `SendLift.tsx`, `send-lift-utils.ts`                                                     | The words travelling into the chat              |
| Modify `CoachChatBase.tsx`                                                                      | One new prop, `inputBar`, that replaces its bar |
| Create `TalkBloom.tsx`, `talk-bloom-utils.ts`; modify `HoldToTalk.tsx`                          | The mic that swells                             |
| Create `CaloriesLeft.tsx`, `CoachDaySheet.tsx`, `calories-left-utils.ts`                        | The top right, and the day log it opens         |
| Modify `CoachCalendar.tsx`, `calendar-utils.ts`                                                 | Bigger dot, bigger day                          |
| Modify `CoachDrawer.tsx`, `coach-drawer-utils.ts`                                               | The menu behind the page                        |
| Modify `client/screens/CoachHomeScreen.tsx`                                                     | Uses each of them                               |

**Replaced by this design:** `CoachTodayLine`, `today-line-utils`, `PhotoThinking`, `CoachPlusButton` and `VoicePanel`. Nothing else uses them.
Approving this plan approves deleting them, with their tests, in the PR that replaces each. Nothing else is deleted.

---

## PR 1: the words

### Task 1: The first sentence

**Interfaces — produces:**

```ts
// message-text-utils.ts
export function splitLead(markdown: string): { lead: string; rest: string };
```

- [ ] **Step 1: Failing test** `__tests__/message-text-utils.test.ts`:

```ts
expect(splitLead("Good choice. Add rice.")).toEqual({
  lead: "Good choice.",
  rest: "Add rice.",
});
expect(splitLead("Use 1.5 cups of oats. Stir.").lead).toBe(
  "Use 1.5 cups of oats.",
);
expect(splitLead("Try a grain, e.g. rice. It keeps.").lead).toBe(
  "Try a grain, e.g. rice.",
);
expect(splitLead("**Eat now. Then rest.** Later, walk.").lead).toBe(
  "**Eat now. Then rest.**",
);
expect(splitLead("- Eggs\n- Rice")).toEqual({
  lead: "",
  rest: "- Eggs\n- Rice",
});
expect(splitLead("Two ideas:\n- Eggs").lead).toBe("Two ideas:");
expect(splitLead("Still going")).toEqual({ lead: "Still going", rest: "" });
```

And the one that matters while a reply arrives: for every shorter piece of each text above, once `rest` has words, `lead` is already the final `lead`.

- [ ] **Step 2: Watch it fail.** `npx vitest run client/components/coach/__tests__/message-text-utils.test.ts`
- [ ] **Step 3: Implement.** The lead ends at the first `.`, `!` or `?` followed by a space and another character, or at a
      line break. Closing `**`, quotes and brackets between the mark and the space belong to it. A small letter next means
      the sentence goes on ("7 p.m. today"). Not after `e.g.`, `i.e.`, `vs.`, `approx.`, `tbsp.`, `tsp.`, `oz.`, `lb.`,
      `Dr.`, `Mr.`, `Mrs.`, `Ms.`, nor after `max.` or `min.` before a number; not inside open `**`, `*` or a link's words. Text that
      starts with a list or a heading has no lead.
- [ ] **Step 4: Watch it pass. Commit** `feat(coach): find a reply's first sentence`.

### Task 2: Messages without bubbles

**Interfaces — produces:**

```tsx
// Messages.tsx
export function YourWords(props: {
  text: string;
  hidden?: boolean;
  ref?: Ref<ViewInstance>;
}): JSX.Element;
export function CoachWords(props: {
  text: string;
  size: "newest" | "older";
  // The same reader actions ChatBubble takes today:
  onSpeak?: () => void;
  isSpeaking?: boolean;
  rating?: "up" | "down" | null;
  onRate?: (r: "up" | "down") => void;
  onCopy?: () => void;
}): JSX.Element;
```

- [ ] **Step 1: Failing test** `__tests__/Messages.test.tsx`:
  - Yours: on the right, at most 80% wide, `link`, 16/500, no background, read as "You: …".
  - Newest: lead 18/500 and rest 16/500, both `text`. Older: all of it 14/500 in `textSecondary`.
  - No Coach mark in either. Read as "NutriCoach: …", as one element, with today's speak, rate and copy actions (reuse `getReplyAccessibilityActions` and its two handlers; don't write new ones).
  - Links inside a reply are plain words today (`parseInline`), so there is none to underline. In lemon and all black the
    notebook names under a reply (`MemoryRefsTag`) are.

- [ ] **Step 2: Watch it fail. Step 3: Implement** with two `MarkdownText` blocks, 6 apart. Both sides at the page's edge
      padding, `Spacing.lg`: the 31 points the mark took are gone, so `ReplyActions` and the reply menu lose them too.
- [ ] **Step 4: Failing test, then wire in** `CoachHomeReply`, `CoachLiveExchange` and `CoachHomeScreen`'s `drawMessage`. A
      reply is `newest` when the chat ends on it and no turn is in flight, so it shrinks at the moment you
      send, while the chat is moving anyway. Pass that through `rowContext`, or drawn rows keep the old size.
- [ ] **Step 5: Check the jump** on the simulator and the emulator: scroll up in a long chat, let a reply finish, and
      confirm the message being read stays where it was. If it moves, fix it in `TimelineList`, not by keeping the
      old size.
- [ ] **Step 6: Commit** `feat(coach): messages without bubbles`.

### Task 3: Two controls under a reply

- [ ] **Step 1: Failing test** in `ReplyActions` and `CoachHomeReply` tests:
  - The row is Read aloud and three dots ("More"), 44 by 44 each, nothing else.
  - The dots open one menu: Helpful, Not helpful, Try again, Copy, Report. A long press on an older reply shows its row
    with that menu open, so Read aloud is there too, in the row.
  - Try again is there only where it is today (the newest reply, nothing saved from it).
  - The chosen thumb shows a tick, and is read as selected. "Not helpful" still asks why.
  - A fixed safety reply still has Report, and no thumbs.
  - With a screen reader on, every saved reply has the row, and Report opens its reasons.

- [ ] **Step 2: Watch it fail. Step 3: Implement.** One menu for both ways in. The dots say expanded or collapsed, and get
      the focus back when the menu closes. Report takes the focus to its question instead, and Cancel brings it back.
- [ ] **Step 4: Watch it pass. Commit** `feat(coach): read aloud and three dots under a reply`.

### Task 4: Suggestions as lines

- [ ] **Step 1: Failing test** for `QuickReplies`: each option is its own line, at least 44 tall, `link`, 16/500, no fill and
      no outline, wrapping instead of scrolling sideways. In lemon and all black each has a 1.5 outline. A tap still
      sends once, and the lines still go when one is used.
- [ ] **Step 2: Watch it fail. Step 3: Implement.** Keep the one-after-another entrance.
- [ ] **Step 4: Watch it pass. Look** at the chat on both platforms, light and dark, orange and lemon, largest text.
      Commit, review, open PR 1.

---

## PR 2: waiting, and not sent

### Task 5: Words that weren't sent stay in the chat

Today a failed message goes back into the message box with an error under it. Now it stays where you sent it.

**Interfaces — produces** (from `useCoachHomeTurn`):

```ts
unsent: { id: string; text: string; reason: string; canRetry: boolean }[]; // oldest first
retryUnsent: (id: string) => void;
editUnsent: (id: string) => void; // back into the message line
```

- [ ] **Step 1: Failing test** in `useCoachHomeTurn.test`:
  - Offline: `unsent` holds the words with "Not sent. No signal." Any other failure: today's own message.
  - The daily limit: the words stay, `canRetry` is false, and today's limit banner shows.
  - Only a saved **answer** proves a message arrived. The server can still drop a question it saved, so a saved question alone doesn't.
  - While its question is in the chat, the unsent copy is hidden and can't be sent. If that question goes, the copy comes back. Once its answer is saved, the copy is gone for good.
  - `retryUnsent` first reads the chat again. Can't be read: nothing is sent, and the copy stays. Question or answer there: nothing is sent. Neither: it is sent once.
  - Two quick taps on Try again: one send.
  - A new message can be sent while an unsent one waits; both keep their own words. A fails, B is sent and answered, Try again on A: A is sent once, because B's question and answer are not A's.
  - The same words sent twice: each saved question counts for one send only.
  - The late answer arrives by itself: the unsent copy goes.
  - A voice hand-off and a search card's button: as today, never kept as words.
  - Signing out clears the list.

- [ ] **Step 2: Watch it fail. Step 3: Implement** where the hook calls `keepUnsent` today. Keep every existing outcome
      (`saved`, `question`, `nothing`, `unread`); change only where the words land. "No signal" comes from
      `useNetworkStatus`, which the offline banner uses. "Newer than the last message at send time" no longer tells two sends
      apart, so a message is matched by its words, as the server cleans and saves them, among the questions saved after it was sent, oldest first, skipping
      any already matched to another send.
- [ ] **Step 4: Failing test, then draw it.** `UnsentWords` in `Messages.tsx`: the words in `textSecondary`, on the right, the
      reason and "Try again" under them. Tapping the words puts them back in the message line; a screen reader has that
      as an "Edit" action.
- [ ] **Step 5: Commit** `feat(coach): a message that wasn't sent stays in the chat`.

### Task 6: The waiting line

**Interfaces — produces:**

```ts
// waiting-shape-utils.ts
export function waitingShape(tool: string | null): LineShape;
// the step event on the wire: { step: string, tool?: string }
```

- [ ] **Step 1: Failing test, server:** each step event carries its tool's name beside its label; the plain `status` event is
      unchanged. **Client:** `useCoachStream` keeps the tool with the step it belongs to, through the step queue, and an
      event without one gives `null`.
- [ ] **Step 2: Failing test** for `waitingShape`: pantry tools `jar`; grocery tools `basket`; recipe tools `pan`; meal plan, food
      log and nutrition `bowl`; everything else, unknown names and `null` are `flat`. It never looks at the words.
- [ ] **Step 3: Failing test** for `CoachLiveExchange`: before the first word it draws one `WaitingLine` and no grey card; the
      words are the server's without the final "…", or "Thinking"; a photo says "Looking at your photo", a barcode
      "Looking up that barcode". A step after the first words is words only, no second line. Places held for cards
      that are coming stay as they are.
- [ ] **Step 4: Implement.** A photo's timed steps ("Finding the foods", "Checking the nutrition") go: they follow a clock, not
      the work, and the rule is never to invent progress. `photoSettleOutcome` stays.
- [ ] **Step 5: Watch them pass. Commit** `feat(coach): one line that shows what the Coach is doing`.

### Task 7: Undo takes back the Coach's words

Only for a food the Coach logged at once: those words say it is done. A card you save with a tap comes with words that offer
it ("Here's dinner"), and the Coach adds nothing after the tap, so there is nothing to take back.

- [ ] **Step 1: Failing test, server:** undoing a card that was logged at once leaves `takenBack: true` in its saved details (a JSON
      column, so no migration), and the card is read back with `takenBack: true`. Undoing any other card doesn't. The mark is still there
      after a newer message, a newer card, and the end of the day.
      "Add again" makes it `false`, so that a second undo hides the words too.
- [ ] **Step 2: Failing test, client:** `CoachHomeReply` hides the reply's words when its at-once card is taken back, on this phone
      straight away and after a restart. The card keeps saying "Taken out of your food log". Your own message stays,
      and so do Report and the other cards. "Add again" brings the words back.
      Only the paragraphs about the log go: an answer to something else in the same reply stays.
- [ ] **Step 3: Implement.** `undoWriteCard` blanks the saved details today; it writes the mark there instead. Check first
      that nothing reads "has saved details" as "is saved". Hidden words are also left out
      of read aloud and copy.
- [ ] **Step 4: Watch it pass. Commit, review, open PR 2.** This PR changes the server: run `/verify`.

---

## PR 3: the message line

### Task 8: MessageLine and SendLift

**Interfaces — produces:**

```tsx
// message-line-utils.ts
export type LineButton = "mic" | "send" | "stop";
export function lineButton(s: {
  text: string;
  talking: boolean;
  micAvailable: boolean;
}): LineButton;
// MessageLine.tsx
export function MessageLine(props: {
  value: string;
  onChangeText: (t: string) => void;
  onSend: () => void;
  busy: boolean;
  placeholder: string;
  onFocusChange: (focused: boolean) => void;
  scan: ReactNode;
  mic: ReactNode;
  wordsRef: Ref<ViewInstance>;
}): JSX.Element;
// send-lift-utils.ts
export function liftStart(from: Rect, to: Rect): { x: number; y: number };
```

- [ ] **Step 1: Failing test** `message-line-utils.test.ts`: words give `send`; no words give `mic`; talking gives `stop`; no mic on
      this phone gives `send`, at 40% while there are no words.
- [ ] **Step 2: Failing test** `MessageLine.test.tsx`: no box and no outline; words 16/500; "Say or type anything", or today's two
      cooking placeholders; still named "Message your Coach" to a screen reader; five lines, then it scrolls; Return
      sends; scan 44, the round button 60 in `accentSolid` with `onAccent`. Clearing the words brings the mic back.
      Busy: Return and the button do nothing, and the words stay.
- [ ] **Step 3: Implement.** Mic and arrow roll past each other with `snappy`. `CoachChatBase` gets `inputBar?: ReactNode`; with
      it, the base keeps the keyboard, header, error and banner work and draws that instead of its own bar. Without
      it nothing changes for the recipe chat.
- [ ] **Step 4: Scan.** Failing test, then implement: for Coach Pro the scan icon opens today's `CoachPlusMenu` with its same four
      choices. For everyone else it opens the ordinary scanner, `navigate("Scan", { returnAfterLog: true })`. Not the
      Coach's own scanner: that one is Coach Pro's, and spends a daily message.
- [ ] **Step 5: Failing test** for the lift: only typed words sent from the line lift. `liftStart` gives the distance between the two
      places. The message is hidden until landing and shown in the same frame. A second send finishes the first at
      once. If the landing place isn't known within 300 ms, the message just shows. Reduce Motion and screen readers:
      no lift.
- [ ] **Step 6: Implement.** The travelling words take the message's width from the start, so they wrap once and land exactly. The
      chat goes to its end without animating when a lift starts, so the landing place holds still. `morph`, `text` to
      `link`, haptic `confirm` in place of today's light tap.
- [ ] **Step 7: Look** on both platforms: one word, five lines, keyboard up and down, largest text, a fast second send. Record
      it and step through the landing frame by frame. Commit `feat(coach): the message line, and words that lift into the chat`,
      review, open PR 3.

---

## PR 4: talking

### Task 9: TalkBloom

**Interfaces — produces:**

```ts
// talk-bloom-utils.ts
export function bloomScale(level: number): { inner: number; outer: number }; // level 0 to 1
```

- [ ] **Step 1: Failing test:** silence is `{ inner: 1, outer: 1 }`; full voice is `{ inner: 1.5, outer: 2.1 }`; it only grows with
      loudness; values outside 0 to 1 are held.
- [ ] **Step 2: Failing test** in `HoldToTalk.test`: today's rules hold (64 up locks, 96 left throws away, let go sends, nothing heard
      says "Didn't catch that. Try again."). Past 96 the mic is `text` colour and `warning` plays once; coming back
      restores it. `confirm` at the start. A tap starts and stops for a screen reader. While cooking, a tap still
      listens for "next" and "repeat".
- [ ] **Step 3: Implement.** Two circles behind the 60 mic in `control` at 28% (inner) and 16% (outer), following
      `volumeLevel` on the UI thread. The words you say appear above the line at 16/500 in `link`, where the message will
      be. `VoicePanel`'s Cancel is the only way to throw words away without a drag, so while talking was started or locked by a
      tap a "Cancel" stays beside the words, 44 by 44; its tests in `HoldToTalk.test` move to it. The circles
      never take a touch and are never cut off by the bar. Reduce Motion: one still ring.
- [ ] **Step 4: Look** on the simulator and the emulator, with a pretend loudness that rises and falls. Real voices wait for Task 13.
- [ ] **Step 5: Commit** `feat(coach): the mic swells with your voice`, review, open PR 4.

---

## PR 5: the top, the day and the calendar

### Task 10: Calories left

**Interfaces — produces:**

```ts
// calories-left-utils.ts
export function caloriesLeft(
  totals: DayTotals,
  goals: DayTotals,
): { value: number; word: "left" | "over" | "eaten"; spoken: string };
```

- [ ] **Step 1: Failing test:** 930 of 2,100 is 1,170 `left`; 2,220 of 2,100 is 120 `over`; exactly on the goal is 0 `left`; no goal
      and 830 eaten is 830 `eaten`; it rounds the way the day log does, so the two never disagree. Spoken: "1,170 calories
      left today".
- [ ] **Step 2: Failing test** for `CaloriesLeft`: `text` on `accentWash`, same colours when over; nothing while loading, never "0";
      "Today" if the day can't be read; a tap opens the day log and closing it gives the focus back; the number rolls when a
      meal is logged anywhere.
- [ ] **Step 3: Implement.** Move the day log's sheet out of `CoachTodayLine` into `CoachDaySheet` unchanged, then take the Today
      line and its hiding rules out of the screen. The cooking line above the message line stays.
- [ ] **Step 4: Commit** `feat(coach): calories left at the top`.

### Task 11: Day pill, Latest, search and calendar

- [ ] **Step 1: Failing test** for the screen:
  - The day pill shows only when you have scrolled back, are in an older stretch, or the calendar is open. It floats over the top of the chat and moves nothing.
  - Scrolled up, the button says "Latest". In an older stretch, "Back to today" stays.
  - The search icon leaves the top. The menu has Search the chat and Calendar; both open what they open today, and closing gives the focus to the menu button.

- [ ] **Step 2: Failing test** for `dotSize(day)` in `calendar-utils`: no meals but something else, or one meal, 5; two or three, 7; four
      or five, 9; nothing at all, none. What the day is read as doesn't change.
- [ ] **Step 3: Implement.** Dots in `control`.
- [ ] **Step 4: Look** on both platforms, largest text, light and dark. Commit, review, open PR 5.

---

## PR 6: the side menu

Start when the tab bar is gone (Phase 6, step P5).

### Task 12: The page steps aside

**Interfaces — produces:**

```ts
// coach-drawer-utils.ts
export function rowUnder(
  y: number,
  rows: { top: number; height: number }[],
): number | null;
export function pagePlace(
  progress: number,
  width: number,
): { x: number; scale: number; radius: number };
```

- [ ] **Step 1: Failing test:** shut is `{ x: 0, scale: 1, radius: 0 }`; open is `{ x: width, scale: 0.92, radius: 28 }`; `rowUnder` gives
      the row, and `null` above, below and on the divider.
- [ ] **Step 2: Failing test** for `CoachDrawer`:
  - The words sit on `backgroundSecondary`, under the logo, in today's order and with today's places to go.
  - A tap opens an area once. A finger run down the words marks one at a time with `detent`, and letting go opens it. Letting go off the words, or sliding left, opens nothing.
  - When the words are taller than the screen, a drag scrolls and only a tap opens.
  - A run starts at least 24 from the screen's left edge, so Android's back swipe still closes the menu.
  - A tap on the page, Android back and a screen reader's escape all close it. The page can't be read or tapped through while the menu is open, and the focus goes to the menu and back as today.
  - Reduce Motion: the menu shows at once, nothing slides.

- [ ] **Step 3: Implement.** The open and drag values move up to the screen, which moves the page with `settle`. The page is
      never taken apart, so the chat keeps its place and the words being typed.
- [ ] **Step 4: Look** on the simulator and the emulator, with a long chat, the keyboard up, and a cooking step open. Commit, review, open PR 6.

### Task 13: Both phones

- [ ] **Step 1:** Ask the owner for an app update once PR 6 is merged. It is theirs to run.
- [ ] **Step 2:** On the iPhone and the Samsung: the lift's landing, the bloom with a real voice, a slide left on the mic against
      Android's back swipe, the menu's finger run against the
      back swipe, a reply arriving while scrolled up, VoiceOver and TalkBack once each, light and dark, orange and lemon.
- [ ] **Step 3:** Fix what they find before stage 4 starts.

---

## Not in this plan

**Jobs that go on when you leave, and the pill: a plan of its own, stage 3b, written next.** It is in the design and still comes before
the cards. It is apart because where the pill sits has to be tried on both phones first: pages that open over the app are
separate system windows, so "every page makes room" can't be settled on paper. What is known already, for that plan:

- A Coach reply, a generated recipe and a recipe draft already go on. Each has its own "ready" message
  (`CoachReplyToastBridge`, `GeneratedRecipeToastBridge`, `RecipeDraftToastBridge`). The pill replaces those three; it isn't a fourth.
- Reading a photo stops when its page closes, and its picture is deleted then (`usePhotoAnalysis`). Reading a receipt
  stops too (`useReceiptScan`).
- Letting them go on costs no extra AI. The server doesn't notice the phone leaving: once the picture has arrived, it is read
  and counted either way. Only the answer is lost.
- To settle: signing out in the middle, two jobs at once, and a result nobody opens.

**Later stages:** the cards onto `ExpandCard` (4), the cooking thread and fuse (5), other pages, `OfflineSag` and `WinLine` (6). Jobs that
finish after the app is closed. Sound.

## Calls to check

1. Only the first sentence of a reply is 18, however short the reply is. Otherwise words would change size while the Coach is
   still talking.
2. Your own older messages stay 16 in your colour. Only the Coach's shrink.
3. The old reply shrinks when you send, not when the new one lands.
4. For Free, the scan icon opens the ordinary scanner, which counts
   against the daily scans, not the daily Coach messages.
5. A photo says "Looking at your photo" until the answer comes. Today's three timed steps are made up, so they go.
6. A message that wasn't sent stays in the chat. Tap it to change the words.
7. Undo takes back the Coach's words only for food it logged by itself. The design's example, "It's in for tonight", was a
   planned dinner; today the Coach says nothing after you save one, so there are no words to take back.
8. The pill and jobs that go on get their own plan, straight after this one.
9. The five old parts this replaces are deleted: the Today line and its rules, the timed photo steps, the "+" button, and the
   old listening panel.
