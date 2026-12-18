# Coach v2, Phase 1: motion, haptics and the parts kit

Status: in build (2026-12-16). Owner-approved plan: "How we build the new Coach chat"
(https://claude.ai/artifact/BhgNVLTriAC2xyTcwSqFXQ), Phase 1. Ruling: OWNER_RULINGS.md,
"The Coach becomes the app" (2026-12-15). **Not a redesign**: every part uses today's
`theme.ts` colours, Poppins type, spacing and radii. Phase 1 adds motion and haptics only.

## Goal

A small kit of parts in `client/components/kit/` that every Coach v2 card (hero mini apps,
composed cards, receipts) is built from, plus one place that owns springs, haptics and
Reduce Motion. Gate: Will plays with a developer-only Kit Gallery on his phone and approves
how it looks and feels.

## Decisions

| Topic                | Decision                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reanimated           | Stay on 4.7.1 (Expo 58 pin). The plan's 4.8.1 upgrade waits for the next SDK.                                                                                                                                 |
| Chat list library    | Not part of Phase 1. FlashList v2 vs LegendList is decided by the Samsung test (PR #2368); the kit has no list dependency.                                                                                    |
| Morph spring         | `KIT_SPRINGS.morph` is provisional; tune it from the same test. Nothing else hardcodes it.                                                                                                                    |
| New native libraries | Skia, react-native-pulsar and @expo/ui each need a new dev build. They are added with the first part that needs them, not up front, so the gallery runs on Will's current dev client for as long as possible. |
| Haptics              | Through the existing `useHaptics` (Android system toggle respected, off under Reduce Motion, as today). Detents thinned to one per 40 ms.                                                                     |

## Layer 1: motion and haptics (`client/constants/kit-motion.ts`)

- Four named springs: `snappy` (presses, toggles), `settle` (cards and sheets landing),
  `morph` (preview to full view), `celebrate` (success pop, the only one that bounces).
  Each states damping, stiffness and mass.
- `resolveKitMotion(name, reducedMotion)`: the spring, or an instant change under Reduce
  Motion. `REDUCED_FADE_MS` (200) for parts that cross-fade instead.
- Named haptics: `tap`, `detent`, `confirm`, `success`, `warning`, `error`, mapped onto
  `useHaptics` by `useKitHaptics()`.
- `useKitMotion()` (reads Reduce Motion once) and `kitAnimate(target, name, reducedMotion)`
  in `client/components/kit/motion.ts`.

Rule: a kit part never imports `withSpring`, `expo-haptics` or `useReducedMotion` directly.

## Layer 2: the parts

Built in batches, each its own PR with `-utils.ts` logic under Vitest:

1. Kit Gallery (dev only, Settings in development builds) and display parts: Stack, Row,
   Section, KitText, Stat, MacroBar, Ring (wraps today's ProgressRing), Chip (today's).
2. Input parts: Slider and PortionRuler (Gesture Handler, no native module), Stepper
   (today's CardStepper), ChoiceChips, Toggle.
3. Feedback parts: Receipt, SkeletonCard, Button (today's, reused). ListRow, Image,
   Chart and DatePicker follow with the hero mini apps that first need them.

Every part ships with:

- Screen reader label and role; sliders, steppers and rulers expose adjustable actions
  (increment and decrement) and announce the value with its unit.
- 44pt minimum touch targets.
- Light and dark from `useTheme()`; no hardcoded colours (`check-hardcoded-colors.js`).
- A Reduce Motion path (instant or cross-fade) via `useKitMotion`.
- A gallery entry showing each state (default, pressed, disabled, loading, error, dark).

## Out of scope for Phase 1

The card host and morph (Phase 3), hero mini apps, composed cards, the new home, the drawer,
any server change, any paid AI call.

## Checks

Vitest for kit-motion, the hooks and each part's utils. `mobile-reviewer` on each PR. On a
phone: the gallery at the gate.
