import React, { useLayoutEffect, useRef } from "react";
import {
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { ThemedText } from "@/components/ThemedText";
import { Button } from "@/components/Button";
import { InlineError } from "@/components/InlineError";
import { useTheme } from "@/hooks/useTheme";
import { useAccessibility } from "@/hooks/useAccessibility";
import { BorderRadius, Spacing, withOpacity } from "@/constants/theme";
import { coachCardSurface } from "../coach-card-style";
import {
  collapseTimingConfig,
  contentRevealTimingConfig,
  expandTimingConfig,
  savedFlashInTimingConfig,
  savedFlashOutTimingConfig,
  savedTickDrawDelayMs,
  savedTickDrawTimingConfig,
} from "@/constants/animations";
import {
  receiptParts,
  savedMotion,
  stackCardRow,
  type CardUiState,
  type SavedMotion,
} from "./write-card-utils";

interface Props {
  state: CardUiState;
  /** The saved line ("✓ Logged to Breakfast · 226 cal"). */
  receipt?: string;
  /** Show Undo next to the receipt (only just after this device saved). */
  undoVisible: boolean;
  /** Fold to the receipt: a save made on this card, not one it mounted with. */
  fadeInSaved?: boolean;
  buttonLabel: string;
  /** False when the edits leave nothing to save (every count 0). */
  canSave: boolean;
  error: string | null;
  /** A failed Undo, shown under the receipt. */
  undoError?: string | null;
  onSave: () => void;
  onUndo: () => void;
  /** The card's controls; locked while saving. */
  children: React.ReactNode;
  /** One line for a locked card ("2 items · Breakfast"). */
  lockedSummary: string;
}

const LOCKED_LABEL: Record<"replaced" | "expired", string> = {
  replaced: "Replaced",
  expired: "Expired",
};

/** The frame's height when it follows its content. */
const AUTO = -1;
const FLASH_WIDTH = 2;
const TICK_SIZE = 16;
/** The tick's path length in its 16-unit box (4.95 + 9.92). */
const TICK_LENGTH = 15;
const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The receipt's tick. Drawn by the card, so it can draw itself on Save. */
function ReceiptTick(props: {
  progress: SharedValue<number>;
  color: string;
  size: number;
}) {
  const { progress } = props;
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: TICK_LENGTH * (1 - progress.get()),
  }));
  return (
    <View
      testID="receipt-tick"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={props.size} height={props.size} viewBox="0 0 16 16">
        <AnimatedPath
          d="M 3 8.5 L 6.5 12 L 13 4.5"
          stroke={props.color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          strokeDasharray={TICK_LENGTH}
          animatedProps={animatedProps}
        />
      </Svg>
    </View>
  );
}

/**
 * The frame every Coach write card shares (spec 2026-11-09): live controls
 * with one primary button; a one-line receipt once saved, with Undo for a
 * few seconds; an inline error that keeps the card editable; and a dimmed,
 * untappable card once a newer card replaced it.
 *
 * A save made on this card folds the frame down to the receipt in one move
 * (roadmap C3): the tick draws itself and the edge flashes once in the
 * success colour. Undo unfolds it, without the flash. With reduced motion
 * the card just changes.
 */
export function WriteCardShell(props: Props) {
  const { theme } = useTheme();
  const { reducedMotion } = useAccessibility();
  const fontScale = useWindowDimensions().fontScale;
  // At the accessibility text sizes the receipt goes above Undo; beside it,
  // the receipt broke mid-word.
  const stacked = stackCardRow(fontScale);
  const { state } = props;
  const fadeInSaved = props.fadeInSaved !== false;

  // The frame's height: AUTO, or a number while it is held or moving.
  const height = useSharedValue(AUTO);
  const reveal = useSharedValue(1);
  const tick = useSharedValue(1);
  const flash = useSharedValue(0);
  // What the content last measured, the look before this one, and a move
  // waiting for the new content's size. Written in effects and handlers only.
  const measured = useRef(0);
  const prevState = useRef<CardUiState | null>(null);
  const pending = useRef<SavedMotion>("none");
  const moving = useRef<{ motion: SavedMotion; until: number }>({
    motion: "none",
    until: 0,
  });
  // Saving and saved hold the frame at its measured height, so the fold and
  // the unfold start from a height the UI thread already has (no jump).
  const held = useRef(false);

  useLayoutEffect(() => {
    const motion = savedMotion(prevState.current, state, {
      reducedMotion,
      fadeInSaved,
    });
    prevState.current = state;
    held.current = !reducedMotion && (state === "saving" || state === "saved");
    if (motion !== "none") {
      pending.current = motion;
      if (height.get() === AUTO && measured.current > 0) {
        height.set(measured.current);
      }
      reveal.set(0);
      reveal.set(withTiming(1, contentRevealTimingConfig));
      if (motion === "fold") {
        tick.set(0);
        tick.set(
          withDelay(
            savedTickDrawDelayMs,
            withTiming(1, savedTickDrawTimingConfig),
          ),
        );
        flash.set(
          withSequence(
            withTiming(1, savedFlashInTimingConfig),
            withTiming(0, savedFlashOutTimingConfig),
          ),
        );
      }
      return;
    }
    if (held.current) {
      if (measured.current > 0) height.set(measured.current);
    } else if (Date.now() >= moving.current.until) {
      // Not held and not mid-move: follow the content (an error line, a
      // locked card, reduced motion turned on).
      height.set(AUTO);
    }
  }, [state, reducedMotion, fadeInSaved, height, reveal, tick, flash]);

  const onContentLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height;
    measured.current = next;
    const stillMoving = Date.now() < moving.current.until;
    const motion =
      pending.current !== "none"
        ? pending.current
        : stillMoving
          ? moving.current.motion
          : "none";
    pending.current = "none";
    if (motion === "none") {
      if (held.current) height.set(next);
      return;
    }
    // A second size change mid-move (Undo arriving beside the receipt) heads
    // for the new size instead of cutting the move short.
    const config =
      motion === "fold" ? collapseTimingConfig : expandTimingConfig;
    moving.current = {
      motion,
      until: Date.now() + (config.duration ?? 0),
    };
    const release = motion === "unfold";
    height.set(
      withTiming(next, config, (finished) => {
        // The controls follow their content again once they are fully open.
        if (finished && release) height.set(AUTO);
      }),
    );
  };

  const frameStyle = useAnimatedStyle(() => {
    const h = height.get();
    return { height: h === AUTO ? ("auto" as const) : h };
  });
  const revealStyle = useAnimatedStyle(() => ({ opacity: reveal.get() }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.get() }));

  const frame = [styles.card, coachCardSurface(theme)];

  if (state === "replaced" || state === "expired") {
    return (
      <View
        style={[frame, styles.padded, styles.locked]}
        accessible
        accessibilityLabel={`${LOCKED_LABEL[state]} card: ${props.lockedSummary}`}
      >
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {props.lockedSummary}
        </ThemedText>
        <ThemedText
          type="caption"
          style={[styles.lockedTag, { color: theme.textSecondary }]}
        >
          {LOCKED_LABEL[state]}
        </ThemedText>
      </View>
    );
  }

  const saving = state === "saving";
  const receipt = receiptParts(props.receipt ?? "✓ Saved");

  return (
    <Animated.View style={[frame, styles.clip, frameStyle]}>
      <Animated.View
        style={[styles.padded, revealStyle]}
        onLayout={onContentLayout}
      >
        {state === "saved" ? (
          <>
            <View style={[styles.savedRow, stacked && styles.savedRowStacked]}>
              <View
                style={[
                  styles.receiptLine,
                  stacked ? styles.receiptStacked : styles.receipt,
                ]}
              >
                {receipt.hasTick ? (
                  <ReceiptTick
                    progress={tick}
                    color={theme.successOnSecondary}
                    size={TICK_SIZE * Math.min(Math.max(fontScale, 1), 2)}
                  />
                ) : null}
                {/* The live region is the receipt alone: on the row it would
                    make TalkBack re-read the receipt when Undo leaves. */}
                <ThemedText
                  type="small"
                  style={[
                    styles.receiptText,
                    { color: theme.successOnSecondary },
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  {receipt.text}
                </ThemedText>
              </View>
              {props.undoVisible ? (
                <Button
                  variant="ghost"
                  size="compact"
                  onSecondary
                  onPress={props.onUndo}
                  accessibilityLabel="Undo"
                >
                  Undo
                </Button>
              ) : null}
            </View>
            {props.undoError ? (
              <InlineError
                message={props.undoError}
                style={styles.error}
                onSecondary
              />
            ) : null}
          </>
        ) : (
          <>
            <View
              pointerEvents={saving ? "none" : "auto"}
              style={saving ? styles.busy : undefined}
            >
              {props.children}
            </View>
            {props.error ? (
              <InlineError
                message={props.error}
                style={styles.error}
                onSecondary
              />
            ) : null}
            <Button
              size="compact"
              onPress={props.onSave}
              loading={saving}
              loadingText="Saving…"
              disabled={!props.canSave || saving}
              accessibilityLabel={props.buttonLabel}
              style={styles.primary}
            >
              {props.buttonLabel}
            </Button>
          </>
        )}
      </Animated.View>
      {/* The hairline edge is too thin to show a colour change, so the flash
          is a ring over it (as the focus ring is on a field). */}
      <Animated.View
        pointerEvents="none"
        style={[styles.flash, { borderColor: theme.success }, flashStyle]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: Spacing.sm },
  clip: { overflow: "hidden" },
  padded: { padding: Spacing.md },
  flash: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: BorderRadius.sm,
    borderWidth: FLASH_WIDTH,
  },
  locked: { opacity: 0.6 },
  lockedTag: { marginTop: Spacing.xs },
  savedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  savedRowStacked: { flexDirection: "column", alignItems: "flex-start" },
  receiptLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  receipt: { flex: 1 },
  receiptStacked: { alignSelf: "stretch" },
  receiptText: { flexShrink: 1 },
  busy: { opacity: 0.6 },
  error: { marginTop: Spacing.sm },
  primary: { marginTop: Spacing.md },
});

/** Exported for the kind bodies: a divider between rows. */
export const rowDivider = (color: string) => ({
  borderBottomWidth: StyleSheet.hairlineWidth,
  borderBottomColor: withOpacity(color, 0.6),
});
