/**
 * Coach v2 Phase 4: the frame of a save card in the new home. The controls
 * with Save; a green flash; then one line that says what was done, with Undo
 * or "Add again". A card that ran out is one line too. It folds with the
 * kit's `Morph`, which only cross-fades under Reduce Motion. (Today's Coach
 * keeps `WriteCardShell`.) Spec:
 * docs/superpowers/specs/2026-12-22-coach-v2-phase4-mini-apps-design.md, 4.
 */
import React, { useEffect, useRef, useState, type Ref } from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { InlineError } from "@/components/InlineError";
import { Button, KitText, Morph, Stack } from "@/components/kit";
import { stackCardRow } from "@/components/kit/display-utils";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { coachCardSurface } from "../coach-card-style";
import type { SaveCardView } from "./save-card-utils";

/** Long enough to read two or three words. */
const FLASH_MS = 1000;
// A fade is the reduced version, so it also runs under Reduce Motion.
const FLASH_IN = FadeIn.duration(150).reduceMotion(ReduceMotion.Never);

interface LineProps {
  icon: "check" | "rotate-ccw" | "clock";
  text: string;
  caption?: string;
  button?: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    /** What it acts on, for screen readers; default is the line's text. */
    about?: string;
  };
  error?: string | null;
  textRef: Ref<ViewInstance>;
}

function CardLine({ icon, text, caption, button, error, textRef }: LineProps) {
  const { theme } = useTheme();
  // Beside a button at the largest text sizes, words broke in the middle.
  const stacked = stackCardRow(useWindowDimensions().fontScale);
  return (
    <View style={styles.line}>
      <View style={[styles.row, stacked && styles.rowStacked]}>
        <View
          ref={textRef}
          accessible
          accessibilityLabel={caption ? `${text}. ${caption}` : text}
          style={[styles.words, stacked ? styles.wordsStacked : styles.fill]}
        >
          <Feather
            name={icon}
            size={16}
            color={
              icon === "check" ? theme.successOnSecondary : theme.textSecondary
            }
          />
          <View style={styles.shrink}>
            <ThemedText type="small">{text}</ThemedText>
            {caption ? <KitText variant="caption">{caption}</KitText> : null}
          </View>
        </View>
        {button ? (
          <Button
            variant="ghost"
            size="compact"
            onSecondary
            onPress={button.onPress}
            disabled={button.disabled}
            // Older cards in the chat can show the same button.
            accessibilityLabel={`${button.label}: ${button.about ?? text}`}
          >
            {button.label}
          </Button>
        ) : null}
      </View>
      {error ? <InlineError message={error} onSecondary /> : null}
    </View>
  );
}

interface Props {
  view: SaveCardView;
  /** "3 dinners for your plan"; a meal photo's estimate heads itself. */
  title?: string;
  /** "Saved to your plan", on the green flash. */
  savedWords: string;
  /** "3 dinners added to your plan". */
  receipt: string;
  /** Undefined once Undo is over. */
  onUndo?: () => void;
  undoError: string | null;
  undoneWords: string;
  /** Undefined when the card can't open again. */
  onAddAgain?: () => void;
  /** What the card holds: "Large eggs · Breakfast". */
  summary: string;
  closedWords: string;
  askAgain?: { onPress: () => void; disabled: boolean };
  saving: boolean;
  canSave: boolean;
  buttonLabel: string;
  error: string | null;
  /** The last save had no answer: it may have been saved. */
  unsure: boolean;
  /** The last save failed and may work now: Save reads "Try again". */
  retry: boolean;
  onSave: () => void;
  /** The card's controls. */
  children: React.ReactNode;
}

export function SaveCardFrame(props: Props) {
  const { theme } = useTheme();
  const { view, error } = props;

  // A save on this card flashes before it folds; one it mounted with doesn't.
  const [last, setLast] = useState(view);
  const [flashing, setFlashing] = useState(false);
  if (last !== view) {
    setLast(view);
    setFlashing(last === "open" && view === "saved");
  }
  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashing]);

  // The button that was pressed is gone after each change: the screen reader
  // follows to what took its place. Not when a card closes by itself.
  const openRef = useRef<ViewInstance>(null);
  const lineRef = useRef<ViewInstance>(null);
  const shown = flashing ? "flash" : view;
  const before = useRef(shown);
  const failed = error !== null;
  useEffect(() => {
    const was = before.current;
    before.current = shown;
    if (was === shown || shown === "flash") return;
    if (shown === "closed" && !failed) return;
    focusForScreenReader(shown === "open" ? openRef : lineRef);
  }, [shown, failed]);

  const line = () => {
    if (view === "saved") {
      return (
        <CardLine
          textRef={lineRef}
          icon="check"
          text={props.receipt}
          error={props.undoError}
          button={props.onUndo && { label: "Undo", onPress: props.onUndo }}
        />
      );
    }
    if (view === "undone") {
      return (
        <CardLine
          textRef={lineRef}
          icon="rotate-ccw"
          text={props.undoneWords}
          button={
            props.onAddAgain && {
              label: "Add again",
              onPress: props.onAddAgain,
              about: props.summary,
            }
          }
        />
      );
    }
    return (
      <CardLine
        textRef={lineRef}
        icon="clock"
        text={props.summary}
        caption={props.closedWords}
        button={props.askAgain && { label: "Ask again", ...props.askAgain }}
      />
    );
  };

  const open = view === "open" || flashing;
  const locked = props.saving || flashing;
  const label = props.retry ? "Try again" : props.buttonLabel;
  return (
    <Morph stage={open ? "open" : view} style={coachCardSurface(theme)}>
      {open ? (
        <View>
          <View
            ref={openRef}
            // Android flattens a bare View away, and then nothing can hold
            // the screen reader.
            collapsable={false}
            style={styles.open}
            accessibilityElementsHidden={flashing}
            importantForAccessibility={
              flashing ? "no-hide-descendants" : "auto"
            }
          >
            <Stack gap="md">
              {props.title ? (
                <View>
                  {error || props.unsure ? null : (
                    <KitText variant="caption">Not saved yet</KitText>
                  )}
                  <KitText variant="title">{props.title}</KitText>
                </View>
              ) : null}
              <View
                pointerEvents={locked ? "none" : "auto"}
                style={locked && styles.busy}
              >
                {props.children}
              </View>
              {error ? <InlineError message={error} onSecondary /> : null}
              <Button
                size="compact"
                onPress={props.onSave}
                // Still so under the flash, as it comes in.
                loading={locked}
                loadingText="Saving…"
                disabled={!props.canSave || locked}
                accessibilityLabel={
                  props.retry
                    ? `Try again: ${props.buttonLabel}`
                    : props.buttonLabel
                }
              >
                {label}
              </Button>
            </Stack>
          </View>
          {flashing ? (
            <Animated.View
              entering={FLASH_IN}
              style={[styles.flash, { backgroundColor: theme.successSolid }]}
              // The line that follows says it, and takes the screen reader.
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View style={styles.flashWords}>
                <View
                  style={[styles.tick, { backgroundColor: theme.buttonText }]}
                >
                  <Feather name="check" size={28} color={theme.successSolid} />
                </View>
                <ThemedText
                  type="h4"
                  style={[styles.flashText, { color: theme.buttonText }]}
                >
                  {props.savedWords}
                </ThemedText>
              </View>
            </Animated.View>
          ) : null}
        </View>
      ) : (
        line()
      )}
    </Morph>
  );
}

const styles = StyleSheet.create({
  open: { padding: Spacing.md },
  busy: { opacity: 0.6 },
  flash: {
    ...StyleSheet.absoluteFill,
    justifyContent: "flex-end",
  },
  // Centred in a short card. In one taller than the screen, near Save: its
  // middle can be scrolled out of sight.
  flashWords: {
    height: "100%",
    maxHeight: 300,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  tick: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  flashText: { textAlign: "center" },
  line: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 44,
  },
  rowStacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "center",
  },
  words: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  wordsStacked: { alignSelf: "stretch" },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
});
