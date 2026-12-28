# Line stage 3b: the pill, and jobs that go on

**Goal:** Leave a page while the app is working and the work goes on. A small pill at the top says what is being done, says when it is ready, and opens the result.

**Architecture:** One list of jobs lives outside the pages (`client/lib/jobs.ts`), so closing a page doesn't stop its job. The shared page layout (`contentWidthScreenLayout`) draws the pill at the top of whichever page is in front, so the page moves down for it. No server change.

**Tech stack:** Expo SDK 58, React Native 0.88, Reanimated 4.7, TanStack Query, Vitest. JavaScript only: runtime stays 5.4.0.

**Specs:** `docs/superpowers/specs/2026-12-24-line-redesign-design.md` ("Waiting, and roaming while you wait") and `docs/superpowers/specs/2026-12-25-line-parts.md` (WaitingLine).

## Global constraints

- Never invent progress. If nothing is reported, say what the job is and run the plain line.
- The pill is `text` colour with `backgroundRoot` words; its line uses `control` of the opposite theme. It covers nothing.
- Motion through `kitAnimate`, haptics through `useKitHaptics`. Reduce Motion: the drawing is still, only the words change.
- Targets at least 44. Failure words are fixed text, never a server's message.
- AI cost: once a picture has arrived, the server reads it and counts the try whether or not the phone waits. Neither
  `server/routes/photos.ts` nor `server/routes/receipt.ts` stops when the phone hangs up. The one difference: leaving while the picture is
  still uploading costs nothing today, and will now be read and counted.
- One result, one message: the pill replaces the three "ready" messages in `MainTabNavigator.tsx`.

## What is true today

| Job                       | When you leave                                         | Where its result is kept     |
| ------------------------- | ------------------------------------------------------ | ---------------------------- |
| Coach reply               | Goes on                                                | In the chat                  |
| Recipe from a photo       | Goes on                                                | In Saved items               |
| Recipe draft for the plan | Goes on                                                | On the phone, until reviewed |
| Reading a food photo      | Stops, and the picture is deleted (`usePhotoAnalysis`) | Nowhere                      |
| Reading a receipt         | Stops (`useReceiptScan`)                               | Nowhere                      |

The server forgets a food photo's reading 30 minutes after it is made (`SESSION_TIMEOUT`). After that it can still be seen
and logged; only its follow-up questions no longer work, and the log has no confidence score.
It keeps three unlogged readings per person and frees one only when it is logged or 30 minutes old. That is so today too, so going on adds no new
limit: a fourth photo gets today's "Too many scans in progress". It reads one receipt at a time per person.

## Review focus

1. Signing out while a photo is being read: the next person must see no pill, no result and no picture.
2. Two jobs finish while you are away: both can be opened, neither is lost.
3. The job finishes in the moment the page closes: one pill or one page, never both, never neither.
4. The picture is deleted exactly once, after the job is finished with and not before. If the app is closed in the middle, the next start deletes it.
5. A photo result opened after 31 minutes: it shows, it can be logged, and it asks no follow-up questions, because the server would refuse the answers.

---

## PR 1: the pill, with the jobs that already go on

### Task 0: Two leftovers from the side menu (#2615)

- [ ] In "All black" (light) a lit word in the menu is hard to see: its colour is the text's, and the patch is almost the grey behind it. Give it a
      cue that shows, such as a heavier font, in the colour choices where a link looks like text (`linkLooksLikeText`). Look at all seven, light and dark.
- [ ] Failing-first check of the `scrolls ||` part of `CoachDrawer`'s `onActivate`: with 1200 of words, a touch that moves 9 across and 11 down
      marks nothing and opens nothing. Take the part out once to see the test fail.

### Task 1: Try the place first (nothing is merged from this)

- [ ] Draw a plain pill row at the top of `contentWidthScreenLayout`, only on the page in front. Where a page has no header the row takes
      the status bar's space, and the page inside is told its top inset is 0.
- [ ] Look on the iPhone simulator and the Android emulator at: the chat, Recipes, a recipe, Settings, Meal Analysis, search, the calendar, the menu open,
      and Today, Plan and Grocery opened over the chat.
- [ ] Decide. Keep it if every page moves down and nothing is covered. If not, use the way messages are drawn today (`ToastHost`,
      above every window), which covers a strip of the page, and ask the owner first, because that breaks "covers nothing".

Camera pages skip this layout, so they show no pill. That is wanted: the pill waits until you leave the camera.

Windows drawn over the whole app are not pages either, so the pill waits under them: `PickerSheet`, `CenteredDialog`,
`RecipeGenerationModal`, `MealSuggestionsModal`, `UpgradeModal`. A job that ends meanwhile is still there when the window closes.

Today, Plan and Grocery over the chat are sheets (`CoachHomeSheet`), drawn above the page, so the page's pill is hidden under them. People roam
there most, so the sheet draws the same pill as its own first row, and only the sheet's shows while it is open. Task 1 tries this too.

### Task 2: The list of jobs

**Files:** create `client/lib/jobs.ts`; modify `client/hooks/auth-session.ts` (`clearDurableLocalState`).

```ts
export type JobKind = "reply" | "recipe" | "draft" | "photo" | "receipt";
export interface Job {
  id: string;
  kind: JobKind;
  state: "running" | "ready" | "failed";
  words: string;
  /** Its own page is in front, so the pill stays away. */
  watched: boolean;
  readyAt: number | null;
}
export function startJob(kind: JobKind, words: string): Job;
export function settleJob(
  id: string,
  state: "ready" | "failed",
  words: string,
): void;
export function watchJob(id: string): () => void;
export function dropJob(id: string): void;
export function clearJobs(): void;
export function useJobs(): readonly Job[];
/** What the pill shows, and how many more are waiting. */
export function pillFor(
  jobs: readonly Job[],
): { job: Job; more: number } | null;
```

- [ ] Failing tests: a watched job never reaches the pill; a ready job comes before a failed one, and a failed one before a running one;
      among equals the newest; `more` counts the rest; settling a dropped job does nothing; `clearJobs` empties the list and cancels
      what is running; signing out calls it.

### Task 3: The pill

**Files:** create `client/components/kit/JobPill.tsx`; modify `client/navigation/ContentWidthLayout.tsx`,
`client/components/coach/CoachHomeSheet.tsx`, `client/navigation/MainTabNavigator.tsx` and its test, which has a block for each of the three messages.
No E2E flow uses their words (searched 2026-12-27).

- [ ] Failing tests: running shows the words and a moving line; ready says so with one `success` haptic and one spoken message; a tap opens
      the result and the pill goes; a swipe up puts it away and the result stays where it is kept; "and 1 more" shows for two; only the page
      in front draws it, or the sheet when one is open, never both.
- [ ] Words: "Coach is answering" → "Your Coach answered". "Making your recipe" → "Your recipe is ready". "Making your draft" →
      "Your draft is ready".
- [ ] The reply, recipe and draft use it. The three `…ToastBridge` parts go. The dot on the menu stays.
- [ ] Look on both, light and dark, largest text, Reduce Motion. Review, open the PR.

**As built** (where it differs from the interface above; `client/lib/jobs.ts` is the truth):

- A job carries a typed `target` (what a tap opens, `client/navigation/openJob.ts`), an optional `cancel` that `clearJobs` calls, and an
  optional `topic`. A page watches a topic (`watchTopic(replyTopic(id))`), not a job, because it can open before its job exists.
- `startJob` takes one object; `settleJob(id, { state, words, target })` keeps the starting target when none is given.
- The page's row is `WithPagePill` and a sheet's is `SheetPill` (`client/navigation/PagePill.tsx`). A page under the pill is told that nothing
  is above it; what measures from the window asks `client/lib/page-place.ts`. Pages are clipped at their top edge.
- The jobs start and end in `useCoachStream`, `useGenerateRecipeInBackground` and `useRecipeGenerate`; signing out clears them in
  `client/hooks/auth-session.ts`.
- Failure words for a reply: "Your Coach couldn't answer", and "Connection lost. Open the chat" when the answer may have been saved.

## PR 2: reading a food photo goes on

**Files:** create `client/lib/photo-job.ts`; modify `client/hooks/usePhotoAnalysis.ts`, `client/screens/PhotoAnalysisScreen.tsx`.

```ts
export interface PhotoJob {
  intent: PhotoIntent;
  result: PhotoAnalysisResponse | null;
  /** Fixed words for what went wrong. */
  error: string | null;
  /** Reading this same picture again can't work. */
  retake: boolean;
  /** Until when the server can still refine it. */
  askUntil: number;
}
/** A page about this picture is there; returns what to do when it closes. */
export function holdPhoto(imageUri: string, intent: PhotoIntent): () => void;
export function usePhotoJob(imageUri: string): PhotoJob | null;
export function retryPhoto(imageUri: string): void;
export function canStillAsk(photo: PhotoJob | null): boolean;
/** At start: pictures of an app that was closed in the middle. */
export function deleteLeftPictures(): Promise<void>;
```

Built this way instead of with `readPhoto` and `endPhotoJob`: the page only says that it is there and that it closed, and the job decides
what goes. The list of jobs got `forget` for a result put away unopened. `PhotoAnalysis` has `getId`, so each picture has its own page.
Try again after a failed log now logs again; it used to close the page.

The page calls `holdPhoto` and reads `usePhotoJob` instead of uploading by itself. The pill opens `PhotoAnalysis` with the same picture and intent, so the page finds the
job. Today the clean-up runs whenever another page covers this one, not only on closing; it moves to closing.

- [x] Failing tests: closing the page while it reads keeps the request and the picture; the pill opens the page with the result already
      there, and nothing is uploaded again; closing a page that shows its result drops the job and deletes the picture; a failure says
      "Couldn't read your photo" and opens the page with Try again, using the same picture; signing out cancels and deletes; opening another page
      over this one and coming back keeps the picture and the result; a picture left by a closed app is deleted at the next start; a result that
      lands after someone else signed in is thrown away (signing out ends every photo; not by the token, which a changed password renews).
- [x] A result nobody opens stays until it is opened, put away, or the app closes, as a receipt's does. From 30 minutes after it was made
      the page skips the follow-up questions; logging works as before. Failing test first for both.
- [x] The page keeps today's words for limits and errors.

## PR 3: reading a receipt goes on

**Files:** modify `client/hooks/useReceiptScan.ts`, `client/screens/ReceiptReviewScreen.tsx`.

- [x] Same tests as PR 2 for its request and its one to three pictures. A receipt's result doesn't expire on the server, so it stays until it
      is opened, put away, or the app closes.
- [x] If the quick list read on the phone was already showing and edited, leaving keeps today's behaviour: your edits are not saved. The
      pill then opens the AI's list.
- [x] A second receipt while one is being read: the page says "Your last receipt is still being read" and sends nothing. Built
      so that it is read by itself as soon as the first has ended, also when you leave: the pill says "Your receipt is next". With a
      quick list on screen the page says nothing, as while a first receipt is read.
- [x] A request that never answers ends after five minutes, or every later receipt would wait for it.
- [x] Once the quick list was added the reading stops, or its pill would offer the same food again.
- [x] Try again reads the same pictures. The page used to go back, and never deleted a receipt's pictures.
- [x] The E2E flow `e2e/flows/plan/receipt-upload.yaml` still passes.

## Not in this plan

- Jobs that finish after the app is closed. The design leaves that for later.
- `OfflineSag`, the slack line for being offline (stage 6). Until then a failure is words and Try again.

## Calls to check

1. The pill sits at the top of the page in front and pushes the page down. Camera pages, and windows over the whole app (a picker, a question), don't show it. Today, Plan and Grocery over the chat show it as their first row.
2. It stays until you open it or swipe it away. Today's messages leave after five seconds.
3. With two results waiting you see the newest and "and 1 more".
4. A food photo's result stays until you open it, swipe it away or close the app. (Corrected after approval: this said it is dropped after 25
   minutes because the server forgets it at 30. Review found that it can still be logged after that, so nothing is dropped.)
5. Signing out stops every job and deletes its pictures.
6. The three "ready" messages are deleted: `CoachReplyToastBridge`, `GeneratedRecipeToastBridge`, `RecipeDraftToastBridge`.
7. If you leave while a food photo is still uploading, it is now read and counts toward the day's tries. Today it is dropped and costs nothing.
