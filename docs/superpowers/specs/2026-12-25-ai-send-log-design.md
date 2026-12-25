# What was sent to AI: the log

Status: **approved by the owner, 2026-12-25.** The look, "kinds of data, not the words" and the
90 days were approved on 2026-12-25 from the mockup ("What was sent mockup", a private Claude artifact).

## Why

The app asks once for permission to send data to AI companies. After that, people can't see what went
out. Day notes make this matter more: a note is sent when the chat opens, not when the user presses
send. The owner ruled that launch includes the log (2026-12-25), so it is built before day notes
(Phase 5, step 11).

## What people see

Settings → **What was sent to AI**, under "AI features". Free for everyone: it makes no AI call. It
stays readable with AI features off, and after Pro ends.

- **The list.** By day, newest first, 50 at a time. Each row: what happened, a short line of what was
  in it, the time. Rows the user didn't start are marked "Sent by the app".
- **One entry.** What was sent, what the Coach looked up, which companies it was sent to, and "Open
  this in the chat" when the message still exists.
- **Empty, loading, offline, failed.** Empty says "Nothing has been sent since this log started". A failed
  read says so and offers "Try again".
- **Opening line.** "What OCRecipes sent to AI companies for you in the last 90 days. Your words and
  photos aren't copied here." The mockup said "Everything": see "If saving an entry fails".

It is not a list of every company the app talks to. Barcode and food lookups go to food databases,
under the privacy page's own rows, and the screen says so in one line at the end.

## What an entry is

One thing that happened, not one AI request. A Coach question that needs four requests is one entry.

| Entry (`occasion`)         | Sent by the app | What it covers                                                                        |
| -------------------------- | --------------- | ------------------------------------------------------------------------------------- |
| Coach question             | no              | The reply, the recipe finder's steps, and the notes the Coach takes from that message |
| Recipe chat                | no              | The reply, and a photo sent with it                                                   |
| Photo scan                 | no              | Meals, labels, front labels, menus, receipts, cooking ingredients, recipe photos      |
| Typed or spoken food       | no              | Food text logging; transcription, if it is ever switched on                           |
| Recipe or meal ideas       | no              | Generated recipes, meal ideas, pantry meal plans, substitutions, suggestions          |
| Voice call                 | no              | One entry per call, if realtime voice is switched on                                  |
| Recipe or cookbook picture | recipes only    | The picture, and the request that chooses its style                                   |
| Weekly report              | yes             | One report                                                                            |
| Day note                   | yes             | One note. The day-notes change adds it                                                |

"Sent by the app" follows from what the entry holds, so it can't disagree with it. A cookbook cover is only made when the user asks, so it says "You asked for a cookbook cover" instead.

## What is stored

New table `ai_sends`, one row per entry:

| Column                   | Holds                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `user_id`                | Whose data it was. Deleted with the account                                          |
| `request_id`, `occasion` | Together with the user, unique: a later AI request of the same event adds to its row |
| `sent`, `looked_up`      | Names from two fixed lists in `shared/`, such as `recent_food` or `groceries`        |
| `companies`              | Names from `AI_RECIPIENTS`                                                           |
| `message_id`             | The chat message, for the button. Set to null when the message goes                  |
| `created_at`             | When the first request left                                                          |

No words, photos, foods, figures or model output. It does show that, say, allergies were sent. It never
shows which ones.

## Where it is recorded

| Route out                  | Where                                                                        |
| -------------------------- | ---------------------------------------------------------------------------- |
| Every text and photo model | `aiChat` (`server/lib/ai-client.ts`), beside the permission check            |
| Pictures                   | `generateImage` (`server/lib/runware.ts`)                                    |
| Voice calls, transcription | `realtime-voice/place-call.ts`, `voice-transcription.ts`. Both are off today |

- **Whose data.** The signed-in user of the request, as the permission check finds it. The weekly report
  runs with nobody signed in, so it names the user itself. A request with no user writes nothing, and a
  test lists the features allowed to do that (scripts and shared recipe content).
- **When.** Just before the request leaves. A request that fails or is stopped was still sent, so it stays.
- **Which company.** Each route tried adds its companies: OpenRouter with the host it is pinned to, or
  Google when reached directly. If OpenRouter refuses a request, its host may be named without having
  received it. That is the safe way to be wrong.
- **What was in it.** Every AI feature must name its kinds in one table typed by `AiFeature`, so a new
  feature without them doesn't compile. The Coach's list is made from the same data as its prompt: with no
  allergies on the profile, allergies aren't listed. What the Coach looked up comes from the tools it ran,
  with a similar table by tool name.
- **One entry per chat turn.** A question can use several features (the finder, a substitution lookup), so the
  route marks the request as a Coach or recipe-chat turn and every send in it goes to that entry. Pictures keep
  their own.
- **The id is the server's own.** A caller can choose the request id, so grouping by it could merge two questions.
- **Layers.** `server/lib/` can't read storage, so the server installs the writer at start, as it does for
  the permission check.

### If saving an entry fails

The AI request still goes out and the fault is reported to us. Stopping would turn every AI feature off
over a log. So the screen doesn't promise "everything".

## Keeping and deleting

- 90 days, for active users too. **The other automatic deletions skip people who still use the app; this
  one must not**, like the reminders rule. The list also leaves out anything older than 90 days, so a late
  clean-up never shows.
- Deleted with the account, and included in the data export.
- No button to clear it: a list of what we did shouldn't have gaps people forget they made.
- Withdrawing the health-data consent leaves it: it names kinds, never values.

## Route

`GET /api/user/ai-sends?before=<cursor>`: signed in, its own rate limit, 50 rows, the user's own
rows only, checked in the SQL. The row holds everything the detail screen needs, so there is no second
route. The phone doesn't keep it offline.

## Privacy page

Needs the owner's OK. Under "How long we keep it":

> **What was sent to AI:** we keep a list of what kinds of data were sent to the AI companies above, and
> when, for 90 days, even while you use the app. It holds none of your words, photos or numbers. You can
> read it in Settings, under What was sent to AI.

The permission question doesn't change: nothing new is sent to anyone, so nobody is asked again.

## Build order

Small PRs, each with a failing test first and one review pass.

1. The table, storage, data export and the 90-day deletion. **A production database change, run or approved
   by the owner, before the merge.**
2. The recorder at the exits, with the features table, and the privacy page line. The log starts here.
3. The route.
4. The two screens and the Settings row. Needs an app update.
5. Day notes (Phase 5, step 11) add their own entry.

## Testing

- **Server:** another user's rows; a turn with several requests makes one row; a backup route adds its
  company; a failed and a stopped request are listed; permission off writes nothing; a failed write lets
  the reply through; the weekly report and a picture made after the reply carry the right user; every
  feature and tool has its kinds; an active user's rows go after 90 days.
- **App:** all states above, light and dark, largest text, VoiceOver and TalkBack labels (the "Sent by the
  app" mark is read out), a deleted message has no chat button.
- **By hand, free:** a stand-in AI on my own server, then compare what it received with the entry.
- **At the phone gate:** ask the Coach about groceries, scan a meal, then read both entries.

## Not in this

Approving each send or each session (still the owner's open question); showing the exact text; a log of
sends that aren't AI; anything on-device.
