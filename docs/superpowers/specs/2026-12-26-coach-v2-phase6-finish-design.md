# Coach v2, Phase 6: finish

Status: waiting for the owner's approval. No app code before that. Reviewed by the advisor 2026-12-26.
Mockups: https://claude.ai/artifact/1k5Azfp5hKJQb6qGG6g7vV (numbers below are the drawings' numbers).
Plan: "How we build the new Coach chat", Phase 6. Builds on Phases 4 and 5.

**Goal:** the new Coach is the only one, it can do everything people need from the old one, and cooking
timers work with the phone locked. **Gate:** checked on the owner's iPhone and Samsung.

**Order (owner, 2026-12-26):** "No this cannot wait. Add missing pieces then delete". So A, then B. C is
part of launch too, and no longer waits for M1 to M3.

Today's look (`theme.ts` and the kit). Every part ships with VoiceOver and TalkBack labels, light and dark,
large text, a Reduce Motion path and 44 pt targets. Nothing here calls AI, so all of it is Free, apart from
what already needs a Coach reply.

## A. Missing pieces

| Part                       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buttons under a reply (1)  | Helpful, Not helpful, Read aloud, Try again, Report. Under the newest saved reply only, so older ones stay clean. With a screen reader on, every reply shows its row, as the Line spec says, and the reply carries the same actions. Reuses `ReplyActions`, lined up with the new home's text.                                                                                                                                                                                |
| Report (2)                 | Every saved AI reply can be reported (privacy audit G7). Same five reasons, route and words as today.                                                                                                                                                                                                                                                                                                                                                                         |
| Older replies (3)          | Press and hold opens a small menu with the same choices, without Try again, plus Copy (new).                                                                                                                                                                                                                                                                                                                                                                                  |
| Fixed safety replies       | Report stays. No thumbs and no Try again, as in the old Coach.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Try again                  | Works as Regenerate does in the old Coach, with the same daily limit rule. The server removes the question and its reply, cards included, then asks again. So it is not offered on a photo question, a recipe finder message, or while a reply is running (as today), **nor when a card in that reply has been saved, planned or added to a list**: its receipt and Undo would vanish while the saved thing stays. The new home has no button for this yet; it is built here. |
| Saved to your notebook (4) | `useNotebookSaves` and its popup, under the header. Undo forgets it. The next message, or leaving the chat, keeps it. No timer.                                                                                                                                                                                                                                                                                                                                               |
| Side chats (5)             | A menu row that opens today's list of side chats.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| You (5)                    | A menu row that opens today's Profile page: cookbooks, saved items, scan history, photo, colours, light and dark. It goes when the redesign replaces that page.                                                                                                                                                                                                                                                                                                               |
| Reminders                  | Sending the first message marks waiting reminders as seen, as the old Coach does. This is only cleaning up: nothing in the new home shows a waiting reminder. Today's sign inside the app is the dot on the Coach tab, which goes with the tab bar. The phone's own reminder notification stays.                                                                                                                                                                              |

Left out on purpose, as the Line spec decided: hands-free bar, pinned cards, the daily opening message,
and the thread bar.

To check on the simulator: Back from Settings and from You, both on a first visit and after Profile has
already been opened. The menu opens Settings without a page under it today.

## B. Remove the old Coach, the switch and the tab bar

**The owner sees the final list and says yes before anything is deleted.** The list so far, from following
every import from the app's start:

- **Goes:** `CoachProScreen`, `CoachChat` and what only they use: the old menu, opening brief and its tiles,
  suggested and teaching prompts, pinned strip, card sheet and size controls, hands-free bar and button, old
  mic button, old message row, streaming bubble, jump button, and their hooks and tests.
- **Goes:** the "New Coach home (preview)" setting and `useCoachV2`, and the drawn tab bar.
- **Stays:** `CoachChatScreen` (the "Ask the Coach" sheet on a recipe), `CoachChatBase`, the reply buttons,
  report, rating, notebook and reminder code from A, recipe chat, side chats, saved layout panels, the
  stacks behind Home, Plan and Profile, and the three "it's ready" notices that live beside the tab bar.
- **Stays on the server:** every route the old Coach calls, so a phone on an older version keeps working.
- **Changes:** about 14 E2E test files tap tab buttons. They move to the menu in the same change.
- The saved switch value on people's phones is ignored and removed.

Unused is not the same as removable. Anything on the list that turns out to be unfinished work is kept and
named to the owner.

## C. Cooking with the phone locked, and widgets

### Ringing

Today a timer can't ring once the app is in the background. The Lock Screen view only shows things, so the
ring is its own part.

| Topic         | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How           | A notification is set on the phone for the moment each timer ends. Pausing, cancelling, finishing the recipe or signing out removes it. No server. Sign-out already clears every scheduled notification; the note in that code, that Coach reminders are the only ones, is updated.                                                                                                                                                                                           |
| Asking (11)   | At the first timer, once, inside the cook card. "Not now" leaves timers as they are today. If the answer is no, the card says timers only ring in the app, with a way to phone settings.                                                                                                                                                                                                                                                                                      |
| App open      | The app says it, as now, also while another page is in front, as long as the chat has been opened since the app started. The notification is hidden then, so it doesn't ring twice. If the chat isn't loaded yet, nothing would speak, so the timer's notification is let through. Coach reminders stay hidden as ruled.                                                                                                                                                      |
| iPhone        | **First:** the normal notification, which stays silent when the iPhone is on silent or in a Focus. **With the new build, iOS 26 and up (suggested):** Apple's own alarm (AlarmKit), which rings through silent and Focus. It needs its own permission and a small module of ours. The app must not speak over it; the trial settles which one is heard while the app is open. Older iPhones keep the normal notification.                                                     |
| Samsung       | The timer uses Android's alarm-clock delivery (`alarmClock`), as some makers delay the normal kind by minutes. That needs "Alarms & reminders" (`SCHEDULE_EXACT_ALARM`), off for new installs, and a new build. So "Turn on" asks twice on Samsung: notifications, then that settings page. Without it Android can ring up to an hour late, and the app says so. The stronger permission is meant for alarm and calendar apps, and Google can refuse an app that asks for it. |
| Samsung sound | A new "Cooking timers" notification group, since an existing group can't be changed.                                                                                                                                                                                                                                                                                                                                                                                          |

### iPhone Lock Screen and Dynamic Island (6 to 9)

`expo-widgets` Live Activity. Lowest iOS version to confirm in the trial (the app itself needs 16.4).

- Shows the recipe, the step, how far along, and the timer that ends first. A second timer is one line under it, with its own
  countdown, so it is still right after the first one ends.
- The countdown runs by itself while the phone is locked. The step changes when the app changes it.
- At zero it says "Time's up" without the app running: its stale date is the timer's end. To prove on a real
  iPhone first; if it fails, it just stays at 0:00 and the notification says it.
- A tap opens the cook card at that step. No buttons on it: Expo documents working buttons for widgets, not
  for this.
- It starts with the first timer, not when cooking starts. It ends with the recipe, at sign-out, or when the
  last timer is done and seen. If the app is never opened again, "Time's up" stays until it is swiped away or
  Apple removes it: 8 hours live, 12 on the Lock Screen at most. The recipe itself is kept for 24 hours, as today.
  A restart of the app picks the view up again instead of making a second.
- Text is a short step line. Allergies, notes and calories are never on it.

### Samsung live notification (10)

- Android's Live Update: a normal notification with a countdown and a small clock in the status bar. Android
  doesn't allow our own design in it, so it looks like the phone's.
- Expo has nothing for this. It needs a small module of our own in `modules/`, like Google sign-in.
- Android 16 and up. The owner's Samsung runs Android 17. Older phones get an ordinary notification that stays.
- Google's rules want something started by the user, with an end, that matters now. A timer fits, so it shows
  only while a timer runs or is paused, never for steps alone.
- Each running timer has its own, which removes itself when that timer ends; the "Timer done" notification takes
  over. A paused one goes after 8 hours. So nothing counts past zero or stays behind if the app is never opened.
- People can turn it off per app. Samsung can add its own rules, so it is tried on the real phone first.

### Home screen widgets (12 to 15)

| Topic      | Decision                                                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Which      | "Today" (calories left; the wide one adds protein, carbs, fat) and "Next meal" (from the plan). iPhone small and medium, Samsung the same two sizes. Not on the Lock Screen.                                                                     |
| Numbers    | The same ones as the chat's Today line. The app hands them over after each change and when it opens. Over the goal it reads "120 over", in the same colour.                                                                                      |
| New day    | iPhone: resets at midnight by itself. Samsung widgets can't change by themselves, so both of them name the day ("Saturday") instead of saying "Today", and show that day until the app is next opened.                                           |
| Which meal | A plan has meals but no clock times, so the app's usual hours decide: breakfast until 11:00, lunch until 14:00, dinner until 21:00. A snack shows only when no other meal is left. After that, tomorrow's first meal. iPhone moves on by itself. |
| Tap        | Today opens the day. Next meal opens the recipe, or the week if nothing is planned.                                                                                                                                                              |
| Signed out | "Sign in to see your day". Sign-out clears the numbers, meal name, live view and timers from the phone's shared space, like the rest of the sign-out sweep.                                                                                      |
| Look       | The phone's own font and light or dark. The chosen accent colour is not used.                                                                                                                                                                    |

### Build and update

- The live views, widgets, Apple's alarm and the Android alarm permission are native, so they need new builds.
  `runtimeVersion` goes from 5.4.0 to 5.5.0 **in the first change that adds one**. Otherwise an app update could
  reach a phone that lacks them.
- After that change, updates no longer reach 5.4.0 builds. **So it is not merged until the owner has tried A, B
  and the first ringing step on his phones and said go.**
- Ringing itself uses a library already in today's builds. So it goes out with that app update: the iPhone
  rings when locked, and the Samsung rings but may be late until the new build.
- The trial comes first in C, on the simulator, the Android emulator and both real phones. It answers: does the
  new iPhone target build next to our own settings; does "Time's up" appear by itself; does Apple's alarm ring
  on silent without its own countdown view; does the Samsung accept the live notification; does one widget on
  each phone look like the drawing (the Samsung's coloured bars are unproven). If one fails, the owner hears it
  before more is built.
- The privacy pages get a line if anything new is stored or shared. Nothing here leaves the phone.

## Pull requests

- **P1.** Reply buttons, hold menu and Try again.
- **P2.** Side chats and You.
- **P3.** Notebook popup and reminders.
- **P4.** Final list, the owner's yes, then remove the old Coach and the switch.
- **P5.** Remove the tab bar and move the E2E flows to the menu.
- **P6.** Ringing with a normal notification.
- **Stop 1:** app update. The owner tries A, B and ringing on both phones and says go.
- **P7.** Trial, with the runtime bump. **Stop 2:** the owner hears what worked.
- **P8.** On-time ringing: Android's alarm permission and Apple's alarm.
- **P9.** iPhone live view.
- **P10.** Samsung live notification.
- **P11.** Widgets.
- **Gate:** new builds. The owner tries everything on both phones.

## What needs the owner

- Approve the drawings and this spec.
- **iPhone on silent:** use Apple's alarm so a timer rings anyway (suggested), or keep the normal sound.
- A yes to the final delete list, before P4.
- The app update at stop 1.
- Trial builds for both phones at P7. The iPhone one probably needs signing set up for the new widget part
  (a second app ID and a shared storage group). To confirm when it is built.
- Final iPhone and Android builds at the gate.
- No production database change, no paid AI.

## Out of scope

Lock Screen widgets, buttons on the live view, Apple Watch, updates pushed from the server, widgets for
groceries or streaks, M1 to M3, and the redesign's new look for these screens.
