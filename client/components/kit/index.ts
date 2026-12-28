/**
 * The Coach v2 parts kit. Cards are built from these parts only; each part
 * takes its colours from today's theme and its motion and haptics from
 * `@/constants/kit-motion`. Spec:
 * docs/superpowers/specs/2026-12-16-coach-v2-phase1-kit-design.md
 */
export { Stack, Row, Section } from "./Layout";
export { KitText, type KitTextVariant } from "./KitText";
export { Stat, type StatAccent } from "./Stat";
export { RollingNumber } from "./RollingNumber";
export { Ring } from "./Ring";
export { MacroBar } from "./MacroBar";
export { Chart } from "./Chart";
export type { ChartPoint } from "./chart-utils";
export { ListRow } from "./ListRow";
export { Picture } from "./Picture";
// Today's Chip already has the kit's press, select fade, haptic and
// Reduce Motion behaviour, so the kit reuses it rather than redraws it.
export { Chip } from "@/components/Chip";
export { useKitHaptics } from "./useKitHaptics";
export { kitAnimate, useKitMotion } from "./motion";
export { Slider } from "./Slider";
export { StringSlider } from "./StringSlider";
export { LineDrawing } from "./LineDrawing";
export { JobPill } from "./JobPill";
export { SlideToLog, type SlideToLogState } from "./SlideToLog";
export { WaitingLine } from "./WaitingLine";
export type { LineShape } from "./line-shapes";
export { Stepper } from "./Stepper";
export { PortionRuler } from "./PortionRuler";
export { ChoiceChips, type Choice } from "./ChoiceChips";
export { PictureChoice, type PictureOption } from "./PictureChoice";
export { Toggle } from "./Toggle";
export { CheckCircle } from "./CheckCircle";
export { Heart } from "./Heart";
export { Tabs } from "./Tabs";
export { CountStepper } from "./CountStepper";
export { Morph } from "./Morph";
export { Receipt } from "./Receipt";
export { SkeletonCard } from "./Skeleton";
// Today's Button already has the press spring, loading state and the 44pt
// "compact" size every Coach card uses.
export { Button } from "@/components/Button";
export { ExpandCard, type ExpandCardPart } from "./ExpandCard";
export { useCardOpen } from "./card-memory";
