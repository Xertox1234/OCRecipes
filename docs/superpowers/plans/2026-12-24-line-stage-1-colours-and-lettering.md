# Line stage 1: colours and lettering — implementation plan

> **For agentic workers:** the repo's `CLAUDE.md` decides process: TDD on the one test file you are
> writing, one review pass per PR plus one confirmation, the reviewer roster in `docs/AI_WORKFLOW.md`.
> Steps use checkbox (`- [ ]`) syntax.

**Goal:** The whole app turns white or near-black with one accent colour the user picks from seven, in
Familjen Grotesk.

**Architecture:** One new file builds fourteen ready-made themes (seven colours × light and dark).
`useTheme()` returns one of them, so most files follow without a change. Fills are split into three roles,
because a light accent such as lemon can't do every job orange did.

**Tech stack:** Expo SDK 58, React Native, TypeScript, Vitest, AsyncStorage, `@expo-google-fonts`.

**Spec:** `docs/superpowers/specs/2026-12-24-line-redesign-design.md`, sections 1, 2, 7 (steps 1 to 5), 8.

## Global constraints

- Colour values come from the spec's two tables, character for character.
- Text pairs reach 4.5:1; marks that carry meaning with no text on them reach 3:1.
- Never change with the accent: errors, warnings, success, allergy badges, macro and calorie colours,
  Nutri-Score, Google's button, photo scrims, cookbook covers.
- No layout or text-size change in this stage. Settings are free: no plan check.
- Never edit `ios/` or `android/`. No app update or build is started by an agent.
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

`AppTheme` is today's token shape plus `onAccent`, `control`, `onControl`, `accentWash` (strings) and
`linkLooksLikeText` (boolean). `Colors` stays exported from `theme.ts` with the same shape, equal to the
orange pair, so the 17 direct importers still compile.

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
expect(contrast(t.onControl, t.control)).toBeGreaterThanOrEqual(3);
expect(contrast(t.text, t.accentWash)).toBeGreaterThanOrEqual(4.5);
```

      Also: `themeFor("light", "orange")` is the same object twice and equals `Colors.light`;
      `linkLooksLikeText` is true only for lemon light and black in both schemes; `isAccentId("pink")` and
      `isAccentId(null)` are false; `error`, `success`, `warning`, `proteinAccent`, `badgeErrorText` are
      identical across all seven sets.

- [ ] **Step 2: Watch it fail.** `npx vitest run client/constants/__tests__/accents.test.ts` → cannot
      resolve `../accents`.
- [ ] **Step 3: Implement.** Values from the spec. Derived tokens:
  - `linkOnSecondary`, `tabIconSelected` = `link`. `focusRing` = `control`.
  - `linkTintSolid` = `link` at 4% over `backgroundRoot`, opaque. `focusFill` = `link` + `0f`.
  - `linkPressed` = `link` mixed 25% toward `text`; where `linkLooksLikeText`, toward `backgroundRoot`.
  - `onControl` = `backgroundRoot`.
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
      is `theme.backgroundRoot`; disabled keeps those colours at the opacity `Button` uses today. In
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
expect(switchColors(t, false).thumbColor).toBe("#FFFFFF");
```

- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement,** keeping today's off track (`textSecondary` at 0.3). Use it in all seven
      switches, on both platforms. Move the listed marks to `control`; a tick drawn inside a filled box stays
      in the accent role.
- [ ] **Step 4: Watch it pass,** and run the kit's `input-parts.test.tsx` and `composed-parts.test.tsx`.
- [ ] **Step 5: Commit** `fix(theme): bars, dots and switches stay visible in light accents`.

### Task 4: Words on accent fills, the camera, and a guard

**Interfaces — produces:** `useCameraTheme(): AppTheme` = `themeFor("dark", useTheme().accent ?? DEFAULT_ACCENT)`.
It reads `useTheme()` so the many tests that mock that hook keep working. (`accent` arrives in Task 5; until
then it is undefined and gives orange.)

- [ ] **Step 1: Failing guard test** `fill-role-guard.test.ts`, reading source like
      `status-text-colour-guard.test.ts`:
  - A file may use `theme.buttonText` (the token, not the 19 styles that share its name) only if it also uses
    `successSolid` or `errorSolid`, or is on a list with a reason. Two are known: `SwipeAction` (the caller
    passes the fill) and `ProfileCard` (a spinner over the photo). 80 files fail this today.
  - No `color: "#FFFFFF"` or `"#FFF"` outside an allowlist with a reason for each file: camera overlays,
    photo scrims in `CarouselRecipeCard`, the menu rating badges in `MenuScanResultScreen`.
  - No use of `Colors.light.` or `Colors.dark.` outside `client/constants/`, except
    `allergen-badge-utils.ts` and `example-art.tsx` (fixed on purpose).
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
- [ ] **Step 6: Camera.** `StepTabs`, `ManualBarcodeSheet`, `ProductChip`, `HelpSheet` and `TipsCarousel`
      read `useCameraTheme()`; module-level constants and `StyleSheet` entries that used `Colors.dark.*`
      move into the component. `ProductChip:866` ink becomes `#101113`. `RootStackNavigator:302` uses
      `theme.control`.
- [ ] **Step 7: Run** the guard, `chip-utils`, `quick-replies-utils`, `badge-contrast`, `card-utils`,
      `text-input-utils`, `field-focus-utils`, `weekly-report-utils`, `CommitmentCard`, `OnboardingChrome` and
      `coach-text-style-guard` tests. Tests holding an old hex get the token instead of a new hex.
- [ ] **Step 8: Update `docs/rules/design-system.md`** with the role table, run
      `npm run build:copilot-instructions`, and commit both.
- [ ] **Step 9: Cards on white.** A card that was white on cream now needs its line: in `Card.tsx` and
      `card-utils.ts`, a `surface` card in light mode gets a 1px `border`. Test it in `card-utils.test.ts`.
      Then check hand-drawn `theme.surface` boxes (82 files name the token) on the simulator, not by reading.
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
      `tap` haptic; pressing the chosen one does nothing. In `InlineSettings.test.tsx`: the row comes right
      after Appearance.
- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement.** Swatches are 32pt circles in 44pt targets, filled with that set's `accentSolid`
      in the current light or dark, with a small mic icon in its `onAccent`, and a 1px `border` line so white
      or black circles show. The chosen one has a 2px `control` ring with a 2px gap. They wrap at large text
      and on 375pt screens. No animation on the colour change itself; the press uses `usePressScale`.
- [ ] **Step 4: Watch it pass.**
- [ ] **Step 5: Look.** All seven on the Profile screen, the Coach chat and the Kit Gallery, light and dark.
      Pick one, close the app fully, reopen: no flash of orange. VoiceOver order in the simulator.
- [ ] **Step 6: Commit, review, open PR 2.**

---

## PR 3: lettering, and the opening screen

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

### Task 8: Splash and icon background

- [ ] **Step 1:** In `app.json`: `adaptiveIcon.backgroundColor` and the splash `backgroundColor` become
      `#FFFFFF`; the splash `dark.backgroundColor` becomes `#0A0A0B`.
- [ ] **Step 2:** Check that `splash-icon.png` and `android-icon-foreground.png` still read on white and on
      near-black. If one doesn't, stop and show the owner: a new icon is outside this design.
- [ ] **Step 3:** Leave `runtimeVersion` at its fixed value (`5.3.0` today). It is set by hand, so this change
      doesn't stop app updates reaching today's phones; they keep the cream splash until the next build.
- [ ] **Step 4: Commit, review, open PR 3.**

---

## After the three PRs

- One app update for all of stage 1, when the owner asks for it. The owner runs it.
- Phone check on the iPhone and the Samsung: Home, the chat, a recipe, the scanner in each colour, a switch
  in dark lemon, the biggest text size.
- Then the plan for stage 2, the chat. Its first step is the missing Report button on replies.

## Not in this plan

Chat layout, message sizes, the new card, new mini apps, the website, a new icon.
