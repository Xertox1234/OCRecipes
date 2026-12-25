# Line stage 2: controls and motion — implementation plan

> **For agentic workers:** the repo's `CLAUDE.md` decides process: TDD on the one test file you are
> writing, one review pass per PR plus one confirmation, the reviewer roster in `docs/AI_WORKFLOW.md`.
> Steps use checkbox (`- [ ]`) syntax.

**Goal:** Every shared control moves and feels the way the owner picked, proven on both phones before a screen
depends on it.

**Architecture:** Everything lives in `client/components/kit/` and is shown in the Kit Gallery. The sums (how far,
how fast, what it snaps to) are plain functions with tests; the parts only draw them.
**PRs 1 to 4 change nothing people see:** a part that is live today is left alone, and its new version is built beside it. PR 5
puts them in the app, after both phones and the owner have said yes.

**Tech stack:** Reanimated 4.7, Gesture Handler 3.3, `react-native-svg` 15.16, all installed. Nothing new.

**Spec:** `docs/superpowers/specs/2026-12-24-line-redesign-design.md`, sections 3, 6, 9.
**Numbers and limits:** `docs/superpowers/specs/2026-12-25-line-parts.md`. **Needs:** stage 1, PRs 1 to 3.

## Global constraints

- Motion only through `kitAnimate` and `KIT_SPRINGS`; haptics only through `useKitHaptics`. No part sets its own.
- Drag code runs on the UI thread. It reports to React only when the snapped value changes.
- Reduce Motion: no travel, growing or running line. Words, colours and numbers still change. Haptics off.
- Every drag has a tap that does the same, and one plain name for a screen reader.
- Targets at least 44 by 44, drag handles 56. Nothing overshoots but the slider line.
- Colours by role: `control` and `onControl` for marks, `accentSolid` and `onAccent` for chips and the mic,
  `text` and `backgroundRoot` for main buttons.
- No Coach card file changes in this stage: another session is still working in them, and cards take the new parts in
  stage 4. Buttons inside cards do press differently after PR 5, because they are the shared `Button`.

## Review focus

1. A slider inside a scrolling chat: an up-and-down drag must scroll, not change the amount (Task 7).
2. A new value arriving from outside in the middle of a drag must not move the handle (Task 7).
3. Log pressed twice, or thrown while the first save is still on its way: one log, not two (Task 8).
4. The save fails after the handle has crossed: it slides back and says so (Task 8).
5. Numbers over 999, going down through zero, or with a decimal: the rolling number stays right, and a screen
   reader hears the number once, not each digit (Task 3).

## Files

| File in `client/components/kit/`                                             | Job                                                       |
| ---------------------------------------------------------------------------- | --------------------------------------------------------- |
| Modify `../../constants/kit-motion.ts`, `motion.ts`                          | `string` in, `celebrate` out                              |
| Create `../../hooks/usePressFeel.ts`                                         | Sink and tip toward the thumb                             |
| Create `line-shapes.ts`                                                      | The drawings, and turning each into 96 points             |
| Create `LineDrawing.tsx`                                                     | One stroke that changes shape and runs                    |
| Create `RollingNumber.tsx`, `rolling-number-utils.ts`                        | Digits that roll                                          |
| Modify `Toggle.tsx`                                                          | Our own switch. Only the Kit Gallery uses this file today |
| Create `CheckCircle.tsx`, `Heart.tsx`, `Tabs.tsx`                            | Tick, heart, sliding choice                               |
| Create `CountStepper.tsx`                                                    | Beside `Stepper`, which `ComposedCard` uses               |
| Create `StringSlider.tsx`, `slider-line-utils.ts`                            | Beside `PortionRuler` (live) and `Slider` (Gallery only)  |
| Create `SlideToLog.tsx`, `slide-to-log-utils.ts`                             | Throw to log, slide back to undo                          |
| Create `WaitingLine.tsx`                                                     | A drawing with words beside it                            |
| Create `ExpandCard.tsx`, `expand-card-utils.ts`                              | Row, parts, buttons                                       |
| Modify `client/screens/KitGalleryScreen.tsx`                                 | Every part, in every state                                |
| PR 5 only: `Button.tsx`, the text fields, five switches, `SearchFilterSheet` | The parts reach the app                                   |

The old `Slider`, `PortionRuler` (with `rulerTicks` and `valueFromRulerDrag`), `Stepper` and `CardStepper` stay with their
tests. When stage 4 has moved the last card off them, list them for the owner; don't delete them.

---

## PR 1: feel

### Task 1: Springs

- [ ] **Step 1: Failing test** in `__tests__/motion.test.ts`: `KIT_SPRINGS` has exactly `snappy`, `settle`, `morph`,
      `string`; `string` is `{ damping: 7, stiffness: 900, mass: 1 }`; every spring states `mass`; for all but `string`,
      `damping / (2 * Math.sqrt(stiffness * mass))` is at least 0.79, which is what keeps them from visibly overshooting.
      Update `client/constants/__tests__/kit-motion.test.ts` too: `NAMES` lists `string`, not `celebrate`, and `string` is
      the one spring allowed to bounce.
- [ ] **Step 2: Watch both fail.** `npx vitest run client/components/kit/__tests__/motion.test.ts client/constants/__tests__/kit-motion.test.ts`
- [ ] **Step 3: Implement.** Remove `celebrate` from the type, the values and `KitGalleryScreen`'s list; add `string`.
- [ ] **Step 4: Watch it pass. Commit** `feat(kit): the slider line's spring in, the bouncing one out`.

### Task 2: The press

**Interfaces — produces:**

```ts
// client/hooks/usePressFeel.ts
export function pressTilt(
  x: number,
  y: number,
  width: number,
  height: number,
): { rotateX: number; rotateY: number }; // degrees
export function usePressFeel(options?: { enabled?: boolean }): {
  animatedStyle: AnimatedStyle<ViewStyle>;
  onLayout: (e: LayoutChangeEvent) => void;
  onPressIn: (e: GestureResponderEvent) => void;
  onPressOut: () => void;
};
```

- [ ] **Step 1: Failing test** `client/hooks/__tests__/usePressFeel.test.ts`, for a 90 by 48 button:

```ts
expect(pressTilt(45, 24, 90, 48)).toEqual({ rotateX: 0, rotateY: 0 });
expect(pressTilt(90, 48, 90, 48)).toEqual({ rotateX: -9, rotateY: 9 });
expect(pressTilt(360, 24, 360, 48).rotateY).toBeCloseTo(2.25); // a wide button tips less
```

      Not enabled, or no layout yet: no change at all. Reduce Motion: opacity 0.7 while pressed, no scale or tilt.

- [ ] **Step 2: Watch it fail. Step 3: Implement.** Scale to 0.94 and tilt by `9 × min(1, 90 / width)` degrees left and
      right, 9 up and down, `perspective: 500`, spring `snappy`.
- [ ] **Step 4: Watch it pass.** Use it on the Kit Gallery's own `GalleryButton`, to feel it. `Button` waits for Task 12.
- [ ] **Step 5: Commit** `feat(kit): a press that sinks toward the thumb`.

### Task 3: Rolling numbers

**Interfaces — produces:**

```ts
export function rollingDigits(
  value: number,
  places: number,
): { digit: number; next: number; shift: number; hidden: boolean }[]; // most significant first
export function RollingNumber(props: {
  value: number;
  decimals?: number;
  type?: ThemedTextType;
  color?: string;
  spoken?: string;
}): JSX.Element;
```

- [ ] **Step 1: Failing test** `__tests__/rolling-number-utils.test.ts`: at 1170 the digits are 1, 1, 7, 0 with `shift` 0;
      at 199.5 the ones are half way from 9 to 0 and the tens and hundreds are half way too, but at 195 the tens are still; at 42 with four
      places the first two are `hidden`; negative values show as 0. In a render test: the text a screen reader gets is
      "1,170", once, and it is the target from the first frame, not a number on the way.
- [ ] **Step 2: Watch it fail. Step 3: Implement.** Spring `settle`. A place is as wide as a "0" in the same type, so
      nothing beside it moves. Reduce Motion: the number changes at once. Large text: each digit's window grows with the
      type's own line height, not a fixed one.
- [ ] **Step 4: Watch it pass. Commit, review, open PR 1.**

---

## PR 2: solid controls

### Task 4: Switch, tick and heart

**Interfaces — produces:** `Toggle` keeps its props and may return a promise from `onChange`:
`(next: boolean) => void | Promise<void>`. `CheckCircle({ checked }: { checked: boolean })` draws only: its row is the
button. `Heart({ saved }: { saved: boolean })` also draws only.

- [ ] **Step 1: Failing tests** in `__tests__/input-parts.test.tsx`:
  - `Toggle` is one element, role `switch`, with its label, hint and checked state; pressing anywhere on the row calls
    `onChange` once; `confirm` going on, `tap` going off; disabled does neither. A promise that rejects puts it back.
  - Its track is `controlOff` or `control`, its knob `onControl`, in light and dark, and both reach 3:1 in lemon.
  - `CheckCircle`: `textSecondary` ring when empty, `control` fill with an `onControl` tick when done. Hidden from
    screen readers, because the row says it.
- [ ] **Step 2: Watch them fail. Step 3: Implement.** Switch 60 by 34 in a row at least 44 tall. The knob is 28, widens to
      34 while pressed, and slides with `settle`. The tick draws itself in 180 ms. The heart fills from its middle, `morph`.
- [ ] **Step 4: Watch them pass. Commit** `feat(kit): solid switch, tick and heart`.

### Task 5: Tabs, and the stepper's wall

**Interfaces — produces:**
`Tabs<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (next: T) => void })`,
two to four options. `CountStepper` takes the same props as today's `Stepper`.

- [ ] **Step 1: Failing tests:** `Tabs` is a `radiogroup` of `radio`s; pressing the chosen one does nothing; pressing
      another plays `detent` and calls `onChange` once. `CountStepper` at its maximum: the plus stays pressable, calls nothing,
      and plays `tap` twice, 90 ms apart; a screen reader still gets one adjustable control, and "increment" at the maximum
      does nothing.
- [ ] **Step 2: Watch them fail. Step 3: Implement.** The `Tabs` block is `control` with `onControl` words, 50 tall. Its front
      edge moves with `snappy` and its back edge with `settle`, so it stretches toward the choice. The stepper tips 3 degrees
      toward the wall and returns, `snappy`; its number is a `RollingNumber`.
- [ ] **Step 4: Watch them pass. Commit, review, open PR 2.**

---

## PR 3: the line

### Task 6: The drawing

**Interfaces — produces:**

```ts
// line-shapes.ts, each in a 100 by 58 box
export const LINE_SHAPES = {
  flat: "M4 30H96",
  jar: "M40 15V7H60V15H40C33 18 32 21 32 26V46C32 51 34 53 38 53H62C66 53 68 51 68 46V26C68 21 67 18 60 15",
  basket: "M34 24L50 5L66 24H88L79 52H21L12 24H66",
  pan: "M2 24H36C36 40 42 47 54 47H72C84 47 90 40 90 24H36",
  bowl: "M52 3C43 8 61 12 52 19C49 22 50 25 52 27H86C86 43 71 52 50 52C29 52 14 43 14 27H52",
  receipt: "M58 19H41H32V5H68V52L62 46L56 52L50 46L44 52L38 46L32 52V30H54",
  arrow: "M14 30H84L62 8L84 30L62 52",
  tick: "M28 31L44 47L74 13",
} as const;
export type LineShape = keyof typeof LINE_SHAPES;
export const LINE_POINTS = 96;
export function samplePath(d: string): number[]; // 192 numbers: x0, y0, x1, y1… evenly spaced along the stroke
export function shapeWeight(ms: number, index: number): number; // 0 to 1
// LineDrawing.tsx
export function LineDrawing(props: {
  shape: LineShape;
  running?: boolean;
  width: number;
  strokeWidth?: number;
  color?: string;
}): JSX.Element;
```

- [ ] **Step 1: Failing test** `__tests__/line-shapes.test.ts`: every shape gives 192 finite numbers inside the box; the first and
      last points are the stroke's ends; for `flat` and `tick`, neighbouring points are the same distance apart to within
      5%; an unknown path command throws. `shapeWeight(0, 0)` is 0, `shapeWeight(200, 0)` is 1, `shapeWeight(200, 95)` is
      below 1 and `shapeWeight(470, 95)` is 1.
- [ ] **Step 2: Watch it fail. Step 3: Implement.** `samplePath` reads M, L, H, V and C, cuts each curve into 24 short
      lines, then walks the total length. Points are worked out once per shape and kept. `shapeWeight` is
      `smoothstep((ms - 2.8 × index) / 200)`: each point leaves 2.8 ms after the one before, so the line whips into place.
- [ ] **Step 4: Draw it.** One `Path` whose `d` comes from `useAnimatedProps`. While `running`, it is at 30% and a second copy
      with a dash of 26 in 100 runs along it, a full lap every 1.9 seconds. Not running: solid. Changing shape half way
      starts from where the points are. Reduce Motion: the new shape at once, and no second copy. Hidden from screen
      readers.
- [ ] **Step 5: Watch it pass. Commit** `feat(kit): one line that changes shape`.

### Task 7: The string slider

**Interfaces — produces:** `StringSlider` takes `Slider`'s props, plus `onCommit?: (value: number) => void`, called once when
the finger lifts, and `labels?: (value: number) => string | undefined` for words under some of the dots. `slider-line-utils.ts`:

```ts
export function rubber(over: number, room?: number): number; // sign × room × (1 − 1 / (|over| × 0.55 / room + 1)); room 60
export function stringPaths(
  x: number,
  bend: number,
  start: number,
  end: number,
  y: number,
): { filled: string; rest: string };
```

- [ ] **Step 1: Failing test** `__tests__/slider-line-utils.test.ts`: `rubber(0)` is 0; `rubber(-40)` is `-rubber(40)`;
      `rubber(10000, 46)` is under 46. `stringPaths(100, 0, 16, 300, 50)` starts at 16,50, both halves meet at 100,50 and
      end at 300,50; with a bend of 20 they meet at 100,70 and the ends don't move.
- [ ] **Step 2: Failing test** in a new `string-slider.test.tsx`. Copy today's `Slider` cases, then add: `onCommit` fires once
      with the last value; a new `value` during a drag doesn't move the handle; the control has one element, and speaks
      `format(value)`.
- [ ] **Step 3: Watch both fail. Step 4: Implement.** Handle 30, growing to 42 while held; line 5 thick; a dot under each step, or
      none when there are more than 13. The bend is `rubber(translationY, 46)`; letting go starts `string` at minus six times the
      bend per second. Past either end the handle follows by `rubber(over, 12)`. Keep today's
      `activeOffsetX: [-4, 4]` and `failOffsetY: [-12, 12]`: the chat keeps its up-and-down drags, so the bend only shows
      once a sideways drag has begun. Reduce Motion: the handle follows, the line stays straight.
- [ ] **Step 5: Beside the label** the value is a `RollingNumber` when `format` gives a plain number, otherwise text.
- [ ] **Step 6: Watch it pass. Commit** `feat(kit): the slider line bends and shivers`.

### Task 8: Slide to log

**Interfaces — produces:**

```ts
// slide-to-log-utils.ts
export function slideFinishes(
  x: number,
  velocityX: number,
  travel: number,
): boolean; // x + velocityX × 0.18 > travel / 2
// SlideToLog.tsx
export type SlideToLogState = "ready" | "saving" | "logged";
export function SlideToLog(props: {
  state: SlideToLogState;
  onLog: () => void;
  onUndo?: () => void; // absent once Undo is over
  label?: string; // "Slide to log"
  accessibilityLabel: string; // "Log Greek yoghurt, 150 calories"
}): JSX.Element;
```

The parent owns the state, so today's write-card session keeps deciding what was saved.

- [ ] **Step 1: Failing tests.** Sums, travel 200: at 101 with no speed, true; at 99, false; at 40 with 400 a second, true
      (a flick); at 160 with −400, false. In a render test:
  - It is one `button` with `accessibilityLabel`. A screen reader's press calls `onLog` once.
  - The first plain tap nudges the handle and the words become "Tap again to log" for 3 seconds; a tap in that time
    calls `onLog`. After it, the words go back.
  - In `saving` nothing calls `onLog` again.
  - `saving` to `ready` puts the handle back. `logged` with `onUndo` reads "Slide back to undo", and its press calls
    `onUndo`. `logged` without it reads "Logged" and can't be moved.
  - `success` plays when it becomes `logged`, not when the finger lifts.
- [ ] **Step 2: Watch them fail. Step 3: Implement.** Handle 56 in a 64 tall rail, `settle`, keeping the throw's speed.
      `LineDrawing` in the handle goes from `arrow` to `tick` on `logged`. The rail fills with `accentWash`; the handle is
      `control` with an `onControl` line. Same drag limits as the slider, so a chat still scrolls.
- [ ] **Step 4: Watch them pass. Commit** `feat(kit): slide to log`.

### Task 9: Waiting

**Interfaces — produces:** `WaitingLine({ words, shape }: { words: string; shape: LineShape })`.

- [ ] **Step 1: Failing test:** it shows `words`; a change of words is announced politely, once; the drawing is hidden from
      screen readers; Reduce Motion still changes the words.
- [ ] **Step 2: Watch it fail. Step 3: Implement** on `LineDrawing`, 96 wide, words 14 in `textSecondary` under it. Which words and
      shapes come from the server's reports, and the pill, belong to stage 3.
- [ ] **Step 4: Watch it pass. Commit, review, open PR 3.**

---

## PR 4: the card

### Task 10: `ExpandCard`

**Interfaces — produces:**

```ts
export interface ExpandCardPart {
  id: string;
  title: string;
  count?: string;
  content: React.ReactNode;
  state?: "ready" | "loading" | "failed";
  onRetry?: () => void;
}
export type OpenState = { rowOpen: boolean; partId: string | null };
export type OpenAction = { type: "row" } | { type: "part"; id: string };
export function nextOpen(state: OpenState, action: OpenAction): OpenState;
export function savesAreSeen(
  needed: string[],
  seen: ReadonlySet<string>,
): boolean;
export function ExpandCard(props: {
  title: string;
  detail?: string;
  picture?: React.ReactNode; // 60 round, given by the caller
  parts: ExpandCardPart[];
  actions?: React.ReactNode; // always visible, under the outline
  /** Parts that must have been open before `actions` show, for a card that saves something. */
  needsSeen?: string[];
  startsOpenAt?: string;
  onOpenChange?: () => void; // the chat keeps the card in view
}): JSX.Element;
```

- [ ] **Step 1: Failing test** `__tests__/expand-card-utils.test.ts`: opening the row shows headings with every part closed; opening a
      part closes the other; pressing the open part closes it; closing the row closes the part; `savesAreSeen(["a", "b"], new Set(["a"]))`
      is false, with both it is true, and with nothing needed it is true.
- [ ] **Step 2: Failing test** `__tests__/expand-card.test.tsx`: row and headings are buttons that say expanded or collapsed; with
      `needsSeen`, no action shows until those parts have been open, and it stays once shown, even after closing by hand;
      `startsOpenAt` opens there on the first draw, with no animation; a `failed` part shows "This didn't load. Try again" and calls its own
      `onRetry` while other parts still open; `loading` shows `Skeleton` in that part only; focus goes into a part when it
      opens and back to its heading when it closes.
- [ ] **Step 3: Watch both fail. Step 4: Implement.** Outline `border`, radius 16, no fill or shadow. Row: title 16/600, two lines at most;
      detail 14. Parts open with `settle`, their rows 34 ms apart, twelve at most and the rest at once; the arrow turns
      with `snappy`. A part's content is only mounted while open. Large text follows `stackCardRow`. Reduce Motion: at
      once.
- [ ] **Step 5: Watch them pass. Commit** `feat(kit): the card that opens a part at a time`.

### Task 11: Kit Gallery, and both phones

- [ ] **Step 1: Every part in the gallery,** in every state its tests name: ready, held, off, disabled, saving, failed, logged, end
      of range, long words. One long scrolling list, with a slider and a slide to log in the middle of it.
- [ ] **Step 2: Look** on the iOS Simulator and the Android emulator: light and dark, orange, lemon and black, 320 wide, largest text,
      Reduce Motion. VoiceOver and TalkBack: log, undo, change an amount, open a part.
- [ ] **Step 3: Commit, review, open PR 4.**
- [ ] **Step 4: Both phones,** on a development build, no app update needed. Read the UI thread's frame rate from the performance
      monitor. **Passes when:**
  - the slider, the flick and the waiting line hold the phone's own rate, with no visible stutter, on the Samsung;
  - 20 up-and-down drags that begin on the slider scroll the page, and none changes the amount;
  - 20 short flicks to log, and none is missed or doubled.
- [ ] **Step 5: The owner tries it** on their own phone. What feels wrong is changed here, in one place, before PR 5. If the
      Samsung drops frames, first cut the drawing's points from 96 to 48, then stop the running copy's dash.

---

## PR 5: into the app — **after the owner's yes to Task 11**

This one is seen everywhere at once.

### Task 12: Every button

- [ ] **Step 1: Failing tests** in `Button.test.tsx`: one `tap` per press, none when disabled or loading; `loading` shows
      `loadingText`, or the button's own words when there is none, beside a running `LineDrawing` with `shape="flat"`, and no
      `ActivityIndicator`; it still says it is busy. A 2.5 ring in `control` shows after `onFocus`, which a phone only sends
      for a real keyboard, and goes on blur or on a press.
- [ ] **Step 2: Watch them fail. Step 3: Implement,** with `usePressFeel` in place of `usePressScale`.
- [ ] **Step 4: One haptic, not two.** Find `Button`s whose `onPress` also plays a light impact
      (`grep -rn "impact(" client --include='*.tsx'`, then read the handler) and remove that second one. Success, warning
      and medium haptics stay.
- [ ] **Step 5: Watch them pass,** with the tests of every file changed in Step 4. Commit `feat(ui): buttons sink toward the thumb`.

### Task 13: Fields, switches and one slider

- [ ] **Step 1: Failing test** in `field-focus-utils.test.ts`: at rest the outline is `controlOff`; while typing it is `control`,
      2.5 thick, drawn without moving the words; wrong is `error` with its sign and words. `FocusTextInput`, `FocusField` and
      `FocusBottomSheetTextInput` all follow it.
- [ ] **Step 2: Watch it fail. Step 3: Implement.** No field changes size here; the 52 height comes with each screen.
- [ ] **Step 4: Swap in** `Toggle` on `InlineSettings`, `CoachRemindersScreen`, `RealtimeVoiceTestScreen`, `TwoStepCodeScreen`
      and `WeeklyReportsScreen`, and `StringSlider` in `SearchFilterSheet`. Same labels, same saving. `RemindersWriteCard`
      waits for stage 4.
- [ ] **Step 5: Watch it pass. Look** at each on both platforms, light and dark, largest text. Commit, review, open PR 5.

---

## Not in this plan

Sending, the mic, the pill and jobs that go on (stage 3). Today's Coach cards moving onto `ExpandCard` (stage 4). The cooking thread
and the fuse (stage 5). Page changes, growing cards, the hill, the scan frame, offline and the win line (stage 6). Sound.
