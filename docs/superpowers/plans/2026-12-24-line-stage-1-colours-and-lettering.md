# Line stage 1: colours, lettering and logo — implementation plan

> **For agentic workers:** the repo's `CLAUDE.md` decides process: TDD on the one test file you are
> writing, one review pass per PR plus one confirmation, the reviewer roster in `docs/AI_WORKFLOW.md`.
> Steps use checkbox (`- [ ]`) syntax.

**Goal:** The whole app turns white or near-black with one accent colour the user picks from seven, in
Familjen Grotesk, and opens with its own mark.

**Architecture:** One new file builds fourteen ready-made themes (seven colours × light and dark).
`useTheme()` returns one of them, so most files follow without a change. Fills are split into three roles,
because a light accent such as lemon can't do every job orange did.

**Tech stack:** Expo SDK 58, React Native, TypeScript, Vitest, AsyncStorage, `@expo-google-fonts`.

**Spec:** `docs/superpowers/specs/2026-12-24-line-redesign-design.md`, sections 1, 2, 4, 8 (stage 1), 9.

## Global constraints

- Colour values come from the spec's two tables, character for character.
- Text pairs reach 4.5:1; marks that carry meaning with no text on them reach 3:1.
- Never change with the accent: errors, warnings, success, allergy badges, macro and calorie colours
  (numbers and charts; a ring or bar of progress to the goal is a mark, so it does follow), Nutri-Score, Google's
  button, photo scrims, cookbook covers (their cloth was `accentSolid`: pin it to `#B5451C` with white ink).
- No layout or text-size change in this stage. Settings are free: no plan check.
- Never edit `ios/` or `android/`. No app update or build is started by an agent.
- The logo's orange is fixed. It never follows the accent.
- Tasks 1 to 4 are one PR: between them, white words would sit on the lighter dark-mode orange.

## The three fill roles

Every filled shape takes exactly one role. This table decides all of Tasks 2 to 4.

| Role            | Tokens                     | Used for                                                                                                                         |
| --------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Main button** | `text` + `backgroundRoot`  | A filled button with a word on it that does the screen's or card's action                                                        |
| **Accent**      | `accentSolid` + `onAccent` | Mic, send, floating and round icon buttons, selected chips and days, count badges, step numbers, user bubble, toasts and banners |
| **Mark**        | `control` + `onControl`    | Anything with no words on it: progress bars, rings, dots, slider fills, switch tracks, the border of a ticked box                |

Measured: lemon, pistachio and lilac fills are 1.41 to 1.73:1 on white, so a bar drawn in `accentSolid`
would nearly vanish. White switch knobs are 1.10 to 2.08:1 on the dark-mode tracks of every set but orange.

## Review focus

1. A switch that is on, in dark mode, in the lemon or black set: the knob must still be visible (Task 3).
2. A saved colour the app doesn't know (older or newer version): orange, not a blank screen (Task 5).
3. Storage that fails or is slow: the app still opens, in orange (Task 5).
4. The camera, which is always dark: it uses the dark version of the chosen colour, never the light one (Task 4).
5. A disabled main button: it must look disabled, and not like a grey chip (Task 2).
6. The opening when something goes wrong: a crash, no network, or an animation that never ends. The app still shows
   (Task 10).

## Files

| File                                                                 | Job                                                        |
| -------------------------------------------------------------------- | ---------------------------------------------------------- |
| Create `client/constants/accents.ts`                                 | The seven sets, names, the `AccentId` type, theme building |
| Modify `client/constants/theme.ts`                                   | Neutral values; `Colors` becomes the orange pair           |
| Create `client/hooks/useCameraTheme.ts`                              | The dark theme in the chosen colour, for camera screens    |
| Create `client/constants/__tests__/accents.test.ts`                  | Contrast for all fourteen themes                           |
| Create `client/constants/__tests__/fill-role-guard.test.ts`          | Stops white words on accent fills coming back              |
| Create `client/components/profile/ColourPicker.tsx`                  | The swatches                                               |
| Modify `client/context/ThemeContext.tsx`, `client/hooks/useTheme.ts` | Hold, save and serve the choice                            |
| Create `client/constants/logo.ts`                                    | The mark's shapes and colours, used by everything below    |
| Create `client/components/Logo.tsx`                                  | The mark with the name beside it                           |
| Rewrite `scripts/generate-app-assets.ts`                             | Draws the icon and splash files from `logo.ts`             |
| Create `client/components/Opening.tsx`, `opening-utils.ts`           | The moving opening                                         |

---

## PR 1: colours

### Task 1: The fourteen themes

**Interfaces — produces:**

```ts
// client/constants/accents.ts
export const ACCENT_IDS = [
  "orange",
  "lemon",
  "pistachio",
  "blueberry",
  "aubergine",
  "herb",
  "black",
] as const;
export type AccentId = (typeof ACCENT_IDS)[number];
export const DEFAULT_ACCENT: AccentId; // "orange"
export const ACCENT_NAMES: Record<AccentId, string>; // the spec's "Set" column
export function isAccentId(value: unknown): value is AccentId;
export function themeFor(scheme: "light" | "dark", accent: AccentId): AppTheme; // same object every call
```

`AppTheme` is today's token shape plus `onAccent`, `control`, `onControl`, `controlOff`, `accentWash` (strings) and
`linkLooksLikeText` (boolean). `Colors` stays exported from `theme.ts` with the same shape, equal to the
orange pair, so the 21 direct importers still compile.

- [ ] **Step 1: Write the failing test** `client/constants/__tests__/accents.test.ts`. Reuse the
      `contrast` helper already used by `theme.test.ts`. For each `AccentId` × scheme:

```ts
expect(contrast(t.onAccent, t.accentSolid)).toBeGreaterThanOrEqual(4.5);
for (const bg of [
  t.backgroundRoot,
  t.surface,
  t.backgroundSecondary,
  t.backgroundTertiary,
  t.accentWash,
  t.linkTintSolid,
])
  expect(contrast(t.link, bg)).toBeGreaterThanOrEqual(4.5);
for (const bg of [
  t.backgroundRoot,
  t.surface,
  t.backgroundSecondary,
  t.backgroundTertiary,
]) {
  expect(contrast(t.control, bg)).toBeGreaterThanOrEqual(3);
  expect(contrast(t.text, bg)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(t.textSecondary, bg)).toBeGreaterThanOrEqual(4.5);
}
for (const bg of [t.backgroundRoot, t.surface, t.backgroundSecondary])
  expect(contrast(t.controlOff, bg)).toBeGreaterThanOrEqual(3);
expect(contrast(t.onControl, t.control)).toBeGreaterThanOrEqual(3);
expect(contrast(t.text, t.accentWash)).toBeGreaterThanOrEqual(4.5);
```

      Also: `themeFor("light", "orange")` is the same object twice and equals `Colors.light`;
      `linkLooksLikeText` is true only for lemon and black, in both schemes; `isAccentId("pink")` and
      `isAccentId(null)` are false; `error`, `success`, `warning`, `proteinAccent`, `badgeErrorText` are
      identical across all seven sets.

- [ ] **Step 2: Watch it fail.** `npx vitest run client/constants/__tests__/accents.test.ts` → cannot
      resolve `../accents`.
- [ ] **Step 3: Implement.** Values from the spec. Derived tokens:
  - `linkOnSecondary`, `tabIconSelected` = `link`. `focusRing` = `control`.
  - `linkTintSolid` = `link` at 4% over `backgroundRoot`, opaque. `focusFill` = `link` + `0f`.
  - `linkPressed` = `link` mixed 25% toward `text`; where `linkLooksLikeText`, toward `backgroundRoot`.
  - `onControl` = `backgroundRoot`. `controlOff` = `#85878D` light, `#7A7C83` dark, in every set. No switch or
    field sits on `backgroundTertiary`, where it would miss 3:1 in light.
  - `tabIconDefault`, `badgeNeutralText` = `textSecondary`.
  - `CameraColors`: `exampleScrim` `rgba(10,10,11,0.94)`, `feedHold` `rgba(10,10,11,0.55)`,
    `helpSheetSurface` `#18181A`, `helpSheetDivider` `#303034`, `helpSheetHandle` `#55565C`, `textMuted`
    `#A0A2A9`. The cereal-box art keeps its colours.
  - Update the contrast figures in the comments beside every value that changed.
- [ ] **Step 4: Watch it pass,** then run `client/constants/__tests__/theme.test.ts`. The case "is needed:
      the old 0.1 tint fails" describes the cream page: delete it if it no longer holds. Any other failure
      is a real one.
- [ ] **Step 5: Commit** `feat(theme): white and near-black neutrals and seven accent sets`.

### Task 2: Main buttons take the text colour

**Files:** `client/components/Button.tsx` (primary and default), `confirmation-modal-utils.ts` (not
destructive), and every hand-drawn main button. Find them with
`grep -rn "accentSolid" client --include='*.ts*' | grep -v __tests__` and sort each by the role table. These
hold at least one: `EmptyState`, `ErrorFallback`, `CameraPermissionGate`, `UpgradeModal`,
`MealSuggestionsModal`, `RecipeGenerationModal`, `RecipeTriedBar`, `ParsedFoodPreview`, `QuickLogDrawer`
(submit), `PickerSheet` (Create), `WizardShell`, `BeveragePickerSheet`, `MealPlanCard`, `RecipeCard` (coach), `ActionCard`,
`CommitmentCard`, `CoachCookPanel`, `RecipeAdjust`, `RecipeQuestions`, `RecipeExtractionReviewCard`,
`OnlineSearchCta`, and the screens `FavouriteRecipes`, `NotebookEntry`, `NutritionDetail`, `ReceiptReview`,
`ReceiptCapture`, `History`, `QuickLog`, `CookMode`, `BatchScan`, `BatchSummary`, `EditDietaryProfile`,
`GoalSetup`, `GroceryLists`, `GroceryList`, `Pantry`, `ReceiptMealPlan`, `RecipeImport`,
`RecipePhotoImport`, `RecipeTextImport`, `RecipeImportBrowser`, `RecipeAIGenerate`, `CookbookList`,
`DietType`, `Goals`.

- [ ] **Step 1: Failing test** in the existing Button test file, primary variant: fill is `theme.text`, label
      is `theme.backgroundRoot`; disabled is the same colours at 40%, in every variant. In `button-utils.test.ts`:
      `disabledLook` gives `"dim"` for a disabled primary button too, instead of today's grey fill. In
      `confirmation-modal-utils.test.ts`: the plain confirm is `text` on `backgroundRoot`; the destructive
      one stays `errorSolid` with `buttonText`.
- [ ] **Step 2: Watch both fail.**
- [ ] **Step 3: Implement,** then convert the hand-drawn ones: fill, label, icon and spinner together.
      Fixed whites on these buttons go too: `CookbookDetailScreen:532`, `RecipeImportScreen:477`,
      `RecipeImportBrowserScreen:50,446`, `CookbookListScreen:424`, `RecipePhotoImportScreen:225`,
      `RecipeTextImportScreen:204`, `RecipeExtractionReviewCard:279`. Check each one's fill first: a white
      label on `errorSolid` or `successSolid` stays white.
- [ ] **Step 4: Watch both pass.**
- [ ] **Step 5: Commit** `feat(theme): main buttons use the text colour`.

### Task 3: Marks use `control`

**Files:** `ProgressBar:62`, `CalorieBudgetBar:108`, `DayCalorieSummary:81`, `CalorieRing:76`,
`OnboardingProgressBar:47`, `ScanFlowStepIndicator:43`, `DateStrip:69`, `weekly-report-utils:90`,
`kit/Slider:154`, `kit/PortionRuler:185`, `HoldToTalk:320`, `KitGalleryScreen:110`; the ticked-box borders in
`GroceryListScreen:244`, `CookbookPickerModal:232`, `GroceryAmountPicker:103`; and all seven switches
(`kit/Toggle`, `CoachRemindersScreen`, `TwoStepCodeScreen`, `RealtimeVoiceTestScreen`,
`WeeklyReportsScreen`, `RemindersWriteCard`, `InlineSettings`).

**Interfaces — produces:** `switchColors(theme: AppTheme, on: boolean)` in
`client/components/switch-utils.ts`, returning `{ trackColor: { false: string; true: string }; thumbColor: string }`.

- [ ] **Step 1: Failing test** `client/components/__tests__/switch-utils.test.ts`, all fourteen themes:

```ts
const c = switchColors(t, true);
expect(c.trackColor.true).toBe(t.control);
expect(c.thumbColor).toBe(t.onControl);
expect(contrast(c.thumbColor, c.trackColor.true)).toBeGreaterThanOrEqual(3);
const off = switchColors(t, false);
expect(off.trackColor.false).toBe(t.controlOff);
expect(off.thumbColor).toBe(t.onControl);
expect(contrast(off.thumbColor, t.controlOff)).toBeGreaterThanOrEqual(3);
```

- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement.** The off track is `controlOff`; today's faint one can't be seen on white. Use it in all seven
      switches, on both platforms. Move the listed marks to `control`; a tick drawn inside a filled box stays
      in the accent role.
- [ ] **Step 4: Watch it pass,** and run the kit's `input-parts.test.tsx` and `composed-parts.test.tsx`.
- [ ] **Step 5: Commit** `fix(theme): bars, dots and switches stay visible in light accents`.

### Task 4: Words on accent fills, the camera, and a guard

**Interfaces — produces:** `useCameraTheme(): AppTheme` = `themeFor("dark", useTheme().accent ?? DEFAULT_ACCENT)`.
It reads `useTheme()` so the many tests that mock that hook keep working. This task adds
`accent: DEFAULT_ACCENT` to what `useTheme()` returns, so it type-checks; Task 5 makes it the chosen one. The
`??` is for tests whose mock leaves `accent` out.

- [ ] **Step 1: Failing guard test** `fill-role-guard.test.ts`, reading source like
      `status-text-colour-guard.test.ts`:
  - A file may use `theme.buttonText` (the token, not the 19 styles that share its name) only if it also uses
    `successSolid` or `errorSolid`, or is on a list with a reason. Two are known: `SwipeAction` (the caller
    passes the fill) and `ProfileCard` (a spinner over the photo). 78 files fail this today.
  - No `color: "#FFFFFF"` or `"#FFF"` outside an allowlist with a reason for each file: camera overlays,
    photo scrims in `CarouselRecipeCard`, the menu rating badges in `MenuScanResultScreen`.
  - No use of `Colors.light.` or `Colors.dark.` outside `client/constants/`, except
    `allergen-badge-utils.ts`, `example-art.tsx` and `ExampleCard.tsx` (fixed on purpose).
- [ ] **Step 2: Watch it fail** with the list of files to fix.
- [ ] **Step 3: Move every remaining `buttonText` on an accent fill to `onAccent`.** That covers
      `chip-utils` (tab and filled), selected days, badges, step numbers, `SendButton`, `ScanFAB`,
      `SpeedDial`, the mic, `RecipeChatScreen`'s bubble, `CoachCookDock`, toasts in `FrontLabelConfirmScreen`
      and `ReceiptReviewScreen`. Where a file mixes both fills, read each use: the guard can't tell them apart.
- [ ] **Step 4: Chips when words are plain black.** In `chip-utils.test.ts`: with `linkLooksLikeText`, an
      unselected `filled` chip has a 1px `control` border; in the other sets it has none, as today. A selected
      `filter` or `outline` chip becomes `accentSolid` with `onAccent`. Watch it fail, then implement.
- [ ] **Step 5: Links inside a sentence** are underlined when `linkLooksLikeText`. Find them with
      `grep -rnE 'type="link"|color: theme\.link\b' client --include='*.tsx'`; only links with words beside
      them in the same line of text, not rows or buttons.
- [ ] **Step 6: Camera.** `StepTabs`, `ManualBarcodeSheet`, `ProductChip` and `HelpSheet` (not `TipsCarousel`:
      it follows light and dark, so it stays on `useTheme()`) read `useCameraTheme()`; module-level constants and `StyleSheet` entries that used `Colors.dark.*`
      move into the component. `ProductChip:866` ink becomes `#101113`. `RootStackNavigator:302` uses
      `theme.control`.
- [ ] **Step 7: Run** the guard, `chip-utils`, `quick-replies-utils`, `badge-contrast`, `card-utils`,
      `text-input-utils`, `field-focus-utils`, `weekly-report-utils`, `CommitmentCard`, `OnboardingChrome` and
      `coach-text-style-guard` tests. Tests holding an old hex get the token instead of a new hex.
- [ ] **Step 8: Update `docs/rules/design-system.md`** with the role table, run
      `npm run build:copilot-instructions`, and commit both.
- [ ] **Step 9: Cards on white.** A card that was white on cream now needs its line: in `Card.tsx` and
      `card-utils.ts`, a `surface` card in light mode gets a 1px `border`. Test it in `card-utils.test.ts`.
      Then check hand-drawn `theme.surface` boxes (52 files use the token) on the simulator, not by reading.
- [ ] **Step 10: Look.** iOS Simulator and Android emulator, light and dark, in orange, then in lemon by
      changing `DEFAULT_ACCENT` locally (don't commit that): Home, Coach (new and old), Plan, Groceries,
      Recipe, Scan, Profile, Settings, sign-in, a confirm box, a toast. Largest text on Home and Coach.
- [ ] **Step 11: Commit, review, open PR 1,** screenshots attached. Say in the PR that it must not reach
      phones half-merged.

---

## PR 2: the colour choice

### Task 5: Save and serve the colour

**Interfaces — produces:** `useThemePreference()` also returns `accent: AccentId` and
`setAccent(next: AccentId): Promise<void>`. `useTheme()` also returns `accent`, and its `theme` is
`themeFor(colorScheme, accent)`. Storage key: `@ocrecipes/accent`.

- [ ] **Step 1: Failing tests** in `ThemeContext.test.ts`: nothing saved gives `orange`; saved `herb` gives
      `herb` on the first render that shows children; saved `pink` gives `orange`; `getItem` rejecting gives
      `orange` and the children still render; `setAccent("lemon")` updates at once and writes the key; a
      failing `setItem` keeps lemon on screen; a failed read of one key doesn't lose the other. In
      `useTheme.test.ts`: without a provider the accent is `orange`; with one, `theme` is
      `themeFor("dark", "herb")`.
- [ ] **Step 2: Watch them fail.**
- [ ] **Step 3: Implement.** Read both keys in parallel in the existing effect, each with its own catch.
      The `ThemeContextType` in `useTheme.ts` is a hand copy: change both.
- [ ] **Step 4: Watch them pass.**
- [ ] **Step 5: Commit** `feat(theme): remember the chosen colour on the phone`.

### Task 6: The Colour row on Profile

**Interfaces — produces:** `ColourPicker({ value, onChange }: { value: AccentId; onChange: (id: AccentId) => void })`.
`InlineSettings` gains `accent` and `onAccentChange`; `ProfileScreen` passes them from `useThemePreference()`.

- [ ] **Step 1: Failing test** `client/components/profile/__tests__/ColourPicker.test.tsx`: a `radiogroup`
      labelled "Colour" with seven `radio`s, named by `ACCENT_NAMES`, orange first; only the chosen one is
      checked; its name shows as text; pressing "Herb green" calls `onChange("herb")` once and plays the
      `detent` haptic; pressing the chosen one does nothing. In `InlineSettings.test.tsx`: the row comes right
      after Appearance.
- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement.** Swatches are 32pt circles in 44pt targets, filled with that set's `accentSolid`
      in the current light or dark, with a small mic icon in its `onAccent`, and a 1px `border` line so white
      or black circles show. The chosen one has a 2px `text` ring with a 2px gap. They wrap at large text
      and on 375pt screens. No animation on the colour change itself; the press uses `usePressScale`.
- [ ] **Step 4: Watch it pass.**
- [ ] **Step 5: Look.** All seven on the Profile screen, the Coach chat and the Kit Gallery, light and dark.
      Pick one, close the app fully, reopen: no flash of orange. VoiceOver order in the simulator.
- [ ] **Step 6: Commit, review, open PR 2.**

---

## PR 3: lettering and the logo

### Task 7: Familjen Grotesk

- [ ] **Step 1: Install in the worktree,** never the main checkout:
      `npm install @expo-google-fonts/familjen-grotesk@0.4.2`. Remove `@expo-google-fonts/poppins`.
- [ ] **Step 2: Failing test** `client/constants/__tests__/font-guard.test.ts`: `FontFamily` is
      `FamiljenGrotesk_400Regular`, `_500Medium`, `_600SemiBold`, `_700Bold`; no file under `client/` outside
      `__tests__` contains `Poppins`.
- [ ] **Step 3: Watch it fail.**
- [ ] **Step 4: Implement** in `theme.ts` and `App.tsx`; fix the comments in `ErrorFallback`, `TextInput`,
      `CookbookCoverPlate`, `coach-text-style-guard` and `content-width-utils`.
- [ ] **Step 5: Watch it pass.**
- [ ] **Step 6: Look,** on both platforms, for text that is cut off or sits off-centre: buttons, chips, tab
      bar, badges, the calorie ring, number columns in the week and grocery rows, text fields. Then fractions
      (½ ¼ ¾), °, é, ñ and a recipe title in Cyrillic. Largest text on the same screens.
- [ ] **Step 7: Commit** `feat(theme): Familjen Grotesk replaces Poppins`.

### Task 8: The logo

**Interfaces — produces:**

```ts
// client/constants/logo.ts
export const LOGO_LINES: {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}[]; // the spec's two lines, in a 100 box
export const LOGO_BOWL: string; // the spec's path
export const LOGO_COLOURS: Record<
  "icon" | "iconDark" | "iconTinted" | "light" | "dark",
  { background: string | null; bowl: string; lines: string }
>;
// client/components/Logo.tsx
export function LogoMark(props: { size: number }): JSX.Element; // hidden from screen readers
export function Logo(): JSX.Element; // mark and name, one element, read as "OCRecipes"
```

`logo.ts` imports nothing, so the script in Task 9 can use it too.

- [ ] **Step 1: Failing test** `client/components/__tests__/Logo.test.tsx`: one element named "OCRecipes" with role `header`;
      the name is one text node, 24, `Lexend_600SemiBold`, in `theme.text`; the mark uses `LOGO_COLOURS.light` or `.dark` by
      scheme, and is the same with the accent set to `blueberry`. In `font-guard.test.ts`: `Lexend` appears only in
      `App.tsx` and `Logo.tsx`.
- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement.** `npm install @expo-google-fonts/lexend@0.4.1` in the worktree; load only
      `Lexend_600SemiBold`, from the package's own weight folder so the others aren't bundled. The gap between mark and
      name is 0.2 of the letter size. The mark is cropped to `viewBox="10 14 80 74"`. The name grows with the phone's text
      size and the mark grows with it.
- [ ] **Step 4: Use it** in `CoachDrawer` (in place of the plain "OCRecipes", keeping `titleRef` and focus as they are) and as
      the title on `LoginScreen`. Update their tests.
- [ ] **Step 5: Watch it pass. Look** at both, light and dark, largest text, 320 wide.
- [ ] **Step 6: Commit, review, open PR 3.**

---

## PR 4: icon and opening — **merge only when the owner is ready for a store build**

These need new native files. The PR also raises `runtimeVersion`, so an app update with the moving opening can't reach a
phone that still has the cream picture. From that merge on, app updates from `main` reach only the new build, so it waits
until the owner says they are building.

### Task 9: The icon files

- [ ] **Step 1: Failing test** `scripts/__tests__/generate-app-assets.test.ts`: `iconSvg("icon")` holds both lines, the bowl and its
      background; `"iconDark"` and `"iconTinted"` use their own colours; the Android picture has no background and every point
      of the drawing is within 33 of the middle in a 100 box; running the drawing twice gives the same bytes.
- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Rewrite `scripts/generate-app-assets.ts`.** Today it asks Runware for a food photo, and running it by mistake would
      paint over the logo. It now draws SVG from `logo.ts` with `sharp`: no network, no key, no cost. Files in
      `assets/images/`:

| File                          | Size | What                                                           |
| ----------------------------- | ---- | -------------------------------------------------------------- |
| `icon.png`                    | 1024 | `icon`, square corners, no see-through parts                   |
| `icon-dark.png`               | 1024 | `iconDark`, the same                                           |
| `icon-tinted.png`             | 1024 | `iconTinted`, the same                                         |
| `android-icon-foreground.png` | 1024 | Bowl and lines only, see-through behind, at 0.74               |
| `android-icon-monochrome.png` | 432  | The same in white                                              |
| `splash-icon.png`             | 1024 | Bowl and lines in `icon` colours, see-through behind, full box |
| `splash-icon-dark.png`        | 1024 | The same in `iconDark` colours                                 |
| `favicon.png`                 | 48   | `icon`                                                         |

- [ ] **Step 4: `app.json`.** `ios.icon` becomes `{ light, dark, tinted }`; `android.adaptiveIcon.backgroundColor` `#B5451C`;
      in the `expo-splash-screen` plugin `backgroundColor` `#B5451C`, `imageWidth` 200, `dark` with its own `image` and
      `backgroundColor` `#141312`. Raise `runtimeVersion` by one minor version.
      Android draws the splash picture at 200 in a 288 square and trims it to a circle 96 from the middle. The mark reaches 85, so
      nothing is cut; the test in Step 1 also checks that number.
- [ ] **Step 5: Watch it pass. Look** at each file at 1024 and at 60, on white and on black. Correct the four documents
      that name this script as a Runware or dynamic-import example (`grep -rln generate-app-assets docs`, leaving this plan out). Commit `feat(app): the Words icon and splash`.

### Task 10: The moving opening

**Interfaces — produces:**

```ts
// opening-utils.ts, seconds since the app took over
export const OPENING = {
  writeStart: 0.08,
  writeEnd: 0.56,
  loop: 0.6,
  dropStart: 0.7,
  dropEnd: 0.98,
  growStart: 1.06,
  growEnd: 1.41,
  homeStart: 1.26,
  homeEnd: 1.56,
} as const;
export function leaveAt(readyAt: number): number; // when the writing may stop
export type OpeningFrame = {
  topLine: number;
  secondLine: number;
  topDrop: number;
  secondDrop: number;
  dip: number;
  grow: number;
  fade: number;
}; // each 0 to 1
export function openingFrame(t: number, leave: number): OpeningFrame;
// Opening.tsx
export function Opening(props: {
  ready: boolean;
  pageColour: string;
  onDone: () => void;
}): JSX.Element;
```

- [ ] **Step 1: Failing test** `client/components/__tests__/opening-utils.test.ts`: ready at 0 or 0.5 leaves at 0.68, the end of
      the first round; ready at 0.9 leaves at 1.28, the end of the second; at `t = 0` both lines are full, nothing has
      dropped and `grow` is 0, which is exactly the still picture; at the end of a round both lines are full again; the
      second line drops before the first; `fade` is 1 at `leave + 0.88`.
- [ ] **Step 2: Failing test** `Opening.test.tsx`, with fake timers:
  - Until `ready`, `onDone` is not called at 5 seconds. **At 10 seconds it is called whatever happened,** so a crash
    or a lost connection shows the app or its error screen.
  - After `ready`, `onDone` is called once, even if the animation never reports back (a 3 second timer).
  - It stops catching touches as soon as the page is there, before the fade ends.
  - Reduce Motion: a 200 ms fade, and none of the rest.
  - A screen reader finds nothing in it, and can reach the page from the start of the fade.
- [ ] **Step 3: Watch both fail.**
- [ ] **Step 4: Implement.** One clock drives `openingFrame` on the UI thread; the bowl's dip uses `settle`. The mark is 200 wide in
      the middle of the whole window, like the native picture. Its colours follow the **phone's** light or dark, because
      the native picture does; the bowl grows into `pageColour`, which follows the app's own setting.
- [ ] **Step 5: Wire it in `App.tsx`.**
  - `SplashScreen.preventAutoHideAsync()` at the top of the file, outside any component, with its rejection ignored.
  - `Opening` sits beside the providers, not inside: `ThemeProvider` draws nothing until it has loaded. It
    calls `SplashScreen.hide()` from its first `onLayout`.
  - `ready` means the fonts loaded or failed, and a small `OpeningGate` inside the providers has seen
    `useAuthContext().isLoading` turn false. The gate also hands over `theme.backgroundRoot`.
  - The two `ActivityIndicator` screens this replaces go: the one in `App.tsx`, and `RootStackNavigator`'s `isLoading`
    one, which becomes an empty view in `backgroundRoot`.
  - A cold start only: coming back from the background doesn't mount it again.
- [ ] **Step 6: Watch both pass,** with `RootStackNavigator.test.tsx`. `App.tsx` has no test of its own; Step 7 covers its wiring.
- [ ] **Step 7: Look, on a release build.** A development build has its own splash and can't show this. Slow it down in a
      screen recording: the still picture and the first moving frame must match, on the iPhone and on the Samsung. Then: dark
      phone with a light app, no network, opened from a notification, Reduce Motion.
- [ ] **Step 8: Commit, review, open PR 4.** Leave it open for the owner's word.

---

## After PRs 1 to 3

- One app update for PRs 1 to 3, when the owner asks for it. The owner runs it. The icon and opening come with the next
  store build. The splash stays cream until then.
- Phone check on the iPhone and the Samsung: Home, the chat, a recipe, the scanner in each colour, a switch
  in dark lemon, the biggest text size.
- Then stage 2: `docs/superpowers/plans/2026-12-25-line-stage-2-controls-and-motion.md`. It doesn't wait for PR 4.

## Not in this plan

Chat layout, message sizes, the new card, new mini apps, the website. Avatar colours, which come with the family screen in
stage 6: they need a new column on the server.
