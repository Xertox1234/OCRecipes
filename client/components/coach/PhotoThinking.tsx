/**
 * Coach v2 (Phase 3, PR 2): what the home shows while a photo or barcode is
 * on its way: the step the Coach is on, over a skeleton of the card that is
 * coming. Screen readers hear the step through the skeleton's label (the
 * screen announces the start once), so the visible line is hidden from them.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase3-showoff-design.md
 */
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { KitText, SkeletonCard } from "@/components/kit";
import { Spacing } from "@/constants/theme";
import type { CoachSendKind } from "./coach-photo-utils";
import { photoThinkingStep } from "./coach-thinking-utils";

const TICK_MS = 500;

export function PhotoThinking({ kind }: { kind: CoachSendKind }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(
      () => setElapsed(Date.now() - startedAt),
      TICK_MS,
    );
    return () => clearInterval(timer);
  }, []);
  const step = photoThinkingStep(kind, elapsed);
  return (
    <View style={styles.root}>
      <StepLine step={step} />
      <SkeletonCard label={step} tiles={kind === "photo"} />
    </View>
  );
}

/** The step in words, for the eye: the card under it says the same. */
export function StepLine({ step }: { step: string }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <KitText variant="secondary">{step}</KitText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.xs },
});
