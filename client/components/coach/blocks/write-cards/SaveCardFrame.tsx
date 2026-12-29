/**
 * Coach v2 Phase 4, redrawn in Line stage 4: the frame of a save card. It
 * arrives as one row and opens a part at a time (`ExpandCard`), with Save, or
 * the slide for food, under it once everything it saves was seen. A save
 * folds it to one line: green for a second, then what was done, with Undo or
 * "Add again". A card that ran out is one line too. It folds with the kit's
 * `Morph`, which only cross-fades under Reduce Motion. (The old Coach's
 * frame is `WriteCardShell`.) Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Tasks 5 and 6.
 */
import React, { useContext, useEffect, useRef, useState } from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";
import { Feather } from "@expo/vector-icons";

import { InlineError } from "@/components/InlineError";
import {
  Button,
  ExpandCard,
  KitText,
  Morph,
  RollingNumber,
  SlideToLog,
  Stack,
  type ExpandCardPart,
} from "@/components/kit";
import type { CardStart } from "@/components/kit/card-memory";
import { MORPH_SHOWN_MS } from "@/components/kit/motion";
import { ThemedText } from "@/components/ThemedText";
import { BorderRadius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { CardPressContext } from "../../card-press-context";
import { CardLine } from "../CardLine";
import { coachCardSurface } from "../coach-card-style";
import { slideState } from "./save-card-parts";
import type { SaveCardView } from "./save-card-utils";

/** Long enough to read two or three words. */
const FLASH_MS = 1000;
/** The tick on the handle, which can still be slid back. */
const HOLD_MS = 600;

/**
 * After a save made on this card: its tick on the handle, then green on the
 * line. A tick slid back waits for the answer, still as a card.
 */
type Phase = "hold" | "undoing" | "flash" | null;

interface Props {
  view: SaveCardView;
  /** Remembers what is open and what was seen, wherever the card is drawn. */
  cardKey: string;
  /** What it would save, in words. */
  row: { title: string; detail: string };
  parts: ExpandCardPart[];
  start: CardStart;
  /** Parts that have to be seen before Save shows. */
  needsSeen: string[];
  /** Only logging food slides. */
  save: "button" | "slide";
  /** The words on the slide. */
  slideLabel?: string;
  /** Under the slide: "Just curious". */
  beside?: { label: string; onPress: () => void };
  /** "Saved to your plan", on the green line. */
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
  /** What Save says; for a slide, what a screen reader hears. */
  buttonLabel: string;
  error: string | null;
  /** The last save had no answer: it may have been saved. */
  unsure: boolean;
  /**
   * The last save failed and may work now: Save reads "Try again". A slide
   * keeps its words, and says it to a screen reader.
   */
  retry: boolean;
  onSave: () => void;
}

export function SaveCardFrame(props: Props) {
  const { theme } = useTheme();
  const { view, error, onUndo, askAgain } = props;
  const onPressed = useContext(CardPressContext);

  // A save on this card shows it before it folds; one it mounted with doesn't.
  const [last, setLast] = useState(view);
  const [phase, setPhase] = useState<Phase>(null);
  // A finger on the handle: it must not go from under it.
  const [sliding, setSliding] = useState(false);
  if (last !== view) {
    setLast(view);
    // A handle taken away mid-slide may never say it was let go.
    setSliding(false);
    setPhase(
      last !== "open" || view !== "saved"
        ? null
        : props.save === "slide"
          ? "hold"
          : "flash",
    );
  } else if (phase === "undoing" && props.undoError !== null) {
    // Not taken back: its line says so, and has Undo if it may still work.
    setPhase(null);
  }
  useEffect(() => {
    if (phase !== "flash" && (phase !== "hold" || sliding)) return;
    const timer = setTimeout(
      () => setPhase(phase === "hold" ? "flash" : null),
      phase === "hold" ? HOLD_MS : FLASH_MS,
    );
    return () => clearTimeout(timer);
  }, [phase, sliding]);

  // What was pressed is gone after each change: the screen reader follows to
  // what took its place. Not when a card closes by itself.
  const rowRef = useRef<ViewInstance>(null);
  const lineRef = useRef<ViewInstance>(null);
  const shown = phase === "flash" ? "flash" : phase ? "open" : view;
  const before = useRef(shown);
  const focusTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(focusTimer.current), []);
  const failed = error !== null;
  useEffect(() => {
    const was = before.current;
    before.current = shown;
    if (was === shown || shown === "flash") return;
    clearTimeout(focusTimer.current);
    if (shown === "closed" && !failed) return;
    // TalkBack ignores a view that is still fading in.
    focusTimer.current = setTimeout(
      () => focusForScreenReader(shown === "open" ? rowRef : lineRef),
      MORPH_SHOWN_MS,
    );
  }, [shown, failed]);

  const line = () => {
    if (view === "saved") {
      return (
        <CardLine
          textRef={lineRef}
          icon="check"
          text={props.receipt}
          error={props.undoError}
          button={onUndo && { label: "Undo", onPress: onUndo }}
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
        button={
          askAgain && {
            label: "Ask again",
            disabled: askAgain.disabled,
            onPress: () => {
              // That button goes once the question went; the line stays.
              focusForScreenReader(lineRef);
              askAgain.onPress();
            },
          }
        }
      />
    );
  };

  const card = () => {
    const locked = props.saving || phase !== null;
    const { title, detail } = props.row;
    const about = props.retry
      ? `Try again: ${props.buttonLabel}`
      : props.buttonLabel;
    return (
      <ExpandCard
        title={title}
        wholeTitle
        detail={detail ? <RowDetail text={detail} /> : undefined}
        spoken={[title, ...detail.split("\n")].filter(Boolean).join(", ")}
        parts={props.parts}
        cardKey={props.cardKey}
        start={props.start}
        needsSeen={props.needsSeen}
        locked={locked}
        rowRef={rowRef}
        onOpenChange={onPressed ?? undefined}
        aboveActions={
          error ? (
            <InlineError message={error} />
          ) : locked ? (
            // Keeps the line's place, so the card doesn't hop as it saves.
            <View
              testID="save-card-line-space"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <KitText variant="caption"> </KitText>
            </View>
          ) : props.unsure ? null : (
            <KitText variant="caption">Not saved yet</KitText>
          )
        }
        actions={
          props.save === "slide" ? (
            <Stack gap="xs">
              <SlideToLog
                state={slideState({
                  view,
                  saving: props.saving,
                  holding: phase === "hold",
                })}
                onLog={props.onSave}
                onUndo={
                  onUndo &&
                  (() => {
                    setPhase("undoing");
                    onUndo();
                  })
                }
                onSliding={setSliding}
                disabled={!props.canSave || phase === "undoing"}
                label={props.slideLabel}
                accessibilityLabel={about}
              />
              {props.beside ? (
                <Button
                  variant="ghost"
                  size="compact"
                  onPress={props.beside.onPress}
                  disabled={locked}
                >
                  {props.beside.label}
                </Button>
              ) : null}
            </Stack>
          ) : (
            <Button
              size="compact"
              onPress={props.onSave}
              loading={locked}
              loadingText="Saving…"
              disabled={!props.canSave || locked}
              accessibilityLabel={about}
            >
              {props.retry ? "Try again" : props.buttonLabel}
            </Button>
          )
        }
      />
    );
  };

  return (
    <Morph
      stage={shown}
      // The open card has an outline of its own.
      style={shown === "open" ? undefined : coachCardSurface(theme)}
    >
      {shown === "open" ? (
        card()
      ) : shown === "flash" ? (
        <View
          style={[styles.flash, { backgroundColor: theme.successSolid }]}
          // The line that follows says it, and takes the screen reader.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={[styles.tick, { backgroundColor: theme.buttonText }]}>
            <Feather name="check" size={16} color={theme.successSolid} />
          </View>
          <ThemedText
            type="small"
            style={[styles.flashText, { color: theme.buttonText }]}
          >
            {props.savedWords}
          </ThemedText>
        </View>
      ) : (
        line()
      )}
    </Morph>
  );
}

/** The row's second line. A number it starts with rolls to its new value. */
function RowDetail({ text }: { text: string }) {
  const { theme } = useTheme();
  const [, number, rest] = /^([\d,]*)([\s\S]*)$/.exec(text) ?? ["", "", text];
  const words = (
    <ThemedText
      type="small"
      style={[styles.detailWords, { color: theme.textSecondary }]}
    >
      {number ? rest.trimStart() : text}
    </ThemedText>
  );
  if (!number) return words;
  return (
    <View
      style={styles.detail}
      // The row says it whole; TalkBack would stop here again for the number.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <RollingNumber
        type="small"
        value={Number(number.replace(/,/g, ""))}
        color={theme.textSecondary}
      />
      {words}
    </View>
  );
}

const styles = StyleSheet.create({
  detail: { flexDirection: "row", columnGap: Spacing.xs },
  detailWords: { flexShrink: 1 },
  flash: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 52,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  flashText: { flexShrink: 1 },
});
