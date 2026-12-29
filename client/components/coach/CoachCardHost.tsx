/**
 * Coach v2 card host (Phase 2, PR 5). Draws a Coach reply's cards in the
 * timeline with today's card bodies: in full on the newest reply, folded to
 * a one-line receipt on older ones (tap to open it again, read-only).
 *
 * The screen owns what must outlive a row (the list unmounts rows it
 * scrolls past): which quick replies were used and the edits to write
 * cards. Write cards on older replies arrive locked (`timelineCards`).
 * Folding and opening morph in place (`Morph`, Phase 3).
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { memo, useContext, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ViewInstance,
} from "react-native";

import BlockRenderer, { type FinderContext } from "@/components/coach/blocks";
import { CardLanding } from "@/components/coach/CardLanding";
import { outlineFor } from "@/components/coach/blocks/pending-card-utils";
import { CardPressContext } from "@/components/coach/card-press-context";
import type { AdjustChoicesStore } from "@/components/recipe-finder/recipe-offer-utils";
import { Morph } from "@/components/kit/Morph";
import { MORPH_SHOWN_MS } from "@/components/kit/motion";
import { Receipt } from "@/components/kit/Receipt";
import { receiptSpoken } from "@/components/kit/receipt-utils";
import { Spacing } from "@/constants/theme";
import { focusForScreenReader } from "@/lib/a11y-focus";
import { recordCardTap } from "@/lib/coach-card-tap-store";
import { useTappedPlaces } from "@/lib/composed-uses";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { CardTapControl } from "@shared/schemas/coach-card-taps";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import { isFinderBlockType } from "@shared/schemas/recipe-finder";
import {
  blockReceipt,
  drawsOwnLine,
  hasFinderCard,
  isCard,
  isClosedSaveCard,
  sameCardState,
  shownWhenFolded,
} from "./card-host-utils";

function noteCardTap(
  messageId: number,
  blockIndex: number,
  control: CardTapControl,
  itemIndex?: number,
): void {
  recordCardTap({
    messageId,
    blockIndex,
    control,
    ...(itemIndex !== undefined && { itemIndex }),
  });
}

function CoachCardHostInner({
  messageId,
  blocks,
  places,
  content,
  live,
  liveCardId,
  replyInFlight,
  usedKeys,
  onAction,
  onQuickReply,
  cardEdits,
  onWriteCardEdit,
  finder,
  finderPaused,
  adjustChoices,
  askText = null,
  saidOn,
  landing = false,
}: {
  messageId: number;
  blocks: readonly CoachBlock[];
  /**
   * Each block's place in the stored message, where that is not its own
   * index: the server counts the cards this app can't read (`storedPlaces`).
   */
  places?: readonly number[];
  content: string;
  /** The newest Coach reply: its cards are open and act. */
  live: boolean;
  /** The live write card, wherever it is: it acts even on an older reply. */
  liveCardId: string | null;
  replyInFlight: boolean;
  usedKeys: ReadonlySet<string>;
  onAction: (action: Record<string, unknown>) => void;
  /** Sends the chip's message; the screen marks it used once it went. */
  onQuickReply: (message: string, blockKey: string) => void | Promise<boolean>;
  /** The user's edits to write cards, by card id. */
  cardEdits: Readonly<Record<string, WriteCardEdits>>;
  onWriteCardEdit: (cardId: string, edits: WriteCardEdits) => void;
  /** The screen's handlers for the recipe search cards. */
  finder: FinderContext;
  /** A voice call is on: the search cards' buttons are off until it ends. */
  finderPaused: boolean;
  /** What was picked on the adjust cards, by search. */
  adjustChoices: AdjustChoicesStore;
  /** The question this reply answered, for a closed card's "Ask again". */
  askText?: string | null;
  /** The local day of the reply, "2026-12-28". */
  saidOn?: string;
  /** Its answer was on its way a moment ago. Read as the cards are first
   *  drawn, so a change of it redraws nothing. */
  landing?: boolean;
}) {
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  // The receipt a screen reader was on is replaced by the card: follow it.
  const [justOpened, setJustOpened] = useState<number | null>(null);
  // To its row, which TalkBack can land on; a card without one, as a whole.
  const openedRef = useRef<ViewInstance>(null);
  const openedRowRef = useRef<ViewInstance>(null);
  const onPressed = useContext(CardPressContext);
  // Stays while a line in it becomes a card, so the chat can hold on to it.
  const cardsRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (justOpened === null) return;
    const timer = setTimeout(
      () =>
        focusForScreenReader(openedRowRef.current ? openedRowRef : openedRef),
      MORPH_SHOWN_MS,
    );
    return () => clearTimeout(timer);
  }, [justOpened]);

  // Tapped while the Coach answered: it stays open and acts until the next
  // message, for its Undo, or to try again after a failure.
  const tappedPlaces = useTappedPlaces(messageId);
  const isTapped = (block: CoachBlock, index: number) =>
    block.type === "composed_card" &&
    tappedPlaces.has(places?.[index] ?? index);

  const isLiveCard = (block: CoachBlock) =>
    block.type === "write_card" && block.cardId === liveCardId;
  // Nothing to draw takes no space either.
  if (
    !blocks.some(
      (b) => (live && isCard(b)) || isLiveCard(b) || shownWhenFolded(b),
    )
  ) {
    return null;
  }

  const card = (block: CoachBlock, index: number, active: boolean) => {
    const key = `${messageId}-${index}`;
    const askKey = `${key}:again`;
    return (
      <BlockRenderer
        key={key}
        block={block}
        blockKey={key}
        messageId={messageId}
        blockIndex={places?.[index] ?? index}
        messageContent={content}
        saidOn={saidOn}
        // A search button is one use: off as soon as an answer is on its way.
        isActive={
          active &&
          !((replyInFlight || finderPaused) && isFinderBlockType(block.type))
        }
        finder={finder}
        adjustChoices={adjustChoices}
        isUsed={usedKeys.has(key)}
        usedKeys={usedKeys}
        replyInFlight={replyInFlight}
        onAction={active ? onAction : undefined}
        // Reading a recipe's page changes nothing: an older card does it too.
        onOpenPage={onAction}
        rowRef={index === justOpened ? openedRowRef : undefined}
        // Told to the Coach with the next message (roadmap C2).
        onCardTap={active ? noteCardTap : undefined}
        onQuickReply={
          // A card with several asks (the recipe card) names its own key.
          active ? (message, k) => onQuickReply(message, k ?? key) : undefined
        }
        // Only a live card's local edits: a saved card shows what was saved.
        writeCardEdits={
          block.type === "write_card" && block.status === "live"
            ? cardEdits[block.cardId]
            : undefined
        }
        onWriteCardEdit={
          active && block.type === "write_card" ? onWriteCardEdit : undefined
        }
        askAgain={
          isClosedSaveCard(block) && askText !== null && !usedKeys.has(askKey)
            ? {
                onPress: () => void onQuickReply(askText, askKey),
                disabled: replyInFlight || finderPaused,
              }
            : undefined
        }
      />
    );
  };

  const receipt = (block: CoachBlock, index: number) => {
    const parts = blockReceipt(block);
    return (
      <Pressable
        key={`${messageId}-${index}`}
        onPress={() => {
          const cards = cardsRef.current;
          if (cards) onPressed?.(cards, cards);
          setOpened((prev) => new Set(prev).add(index));
          setJustOpened(index);
          // iOS reads the card as focus lands on it (below); said aloud as
          // well, the two would cut each other off.
          if (Platform.OS !== "ios") {
            AccessibilityInfo.announceForAccessibility("Card opened");
          }
        }}
        accessibilityRole="button"
        accessibilityLabel={receiptSpoken(parts)}
        // An old list of ideas can still make one of them.
        accessibilityHint={
          block.type === "recipe_results"
            ? "Opens the card"
            : "Opens the card, read-only"
        }
        accessibilityState={{ expanded: false }}
        style={styles.receipt}
      >
        <Receipt {...parts} nested tone="info" />
      </Pressable>
    );
  };

  return (
    // A real view, without a layout animation of its own: the words above
    // shrink when a newer reply comes, and each card (`Morph`) would glide to
    // its new place over what is under it. Flattened, this would not hold them.
    <View ref={cardsRef} collapsable={false} style={styles.cards}>
      {blocks.map((block, index) => {
        if (!isCard(block)) return null;
        const slot = (stage: "card" | "receipt", node: React.ReactNode) => (
          // One slot per block: when it folds to a receipt or opens again,
          // it morphs in place instead of jumping.
          <Morph key={`${messageId}-${index}`} stage={stage}>
            <CardLanding from={landing ? outlineFor(block) : null}>
              {node}
            </CardLanding>
          </Morph>
        );
        if (isLiveCard(block)) {
          return slot("card", card(block, index, true));
        }
        if (live || isTapped(block, index)) {
          return slot("card", card(block, index, true));
        }
        if (drawsOwnLine(block)) {
          return slot("card", card(block, index, false));
        }
        if (!shownWhenFolded(block)) return null;
        if (opened.has(index)) {
          return slot(
            "card",
            // collapsable={false}: Android would flatten a bare View away
            // and leave the ref with no native view to focus.
            <View
              ref={index === justOpened ? openedRef : undefined}
              collapsable={false}
            >
              {card(block, index, false)}
            </View>,
          );
        }
        return slot("receipt", receipt(block, index));
      })}
    </View>
  );
}

/**
 * Redrawn only for a change that reaches this reply: the screen's card
 * state is one object for every row, and a tap on any card replaces it.
 */
export const CoachCardHost = memo(
  CoachCardHostInner,
  (prev, next) =>
    prev.content === next.content &&
    prev.live === next.live &&
    prev.liveCardId === next.liveCardId &&
    prev.replyInFlight === next.replyInFlight &&
    prev.onAction === next.onAction &&
    prev.onQuickReply === next.onQuickReply &&
    prev.onWriteCardEdit === next.onWriteCardEdit &&
    prev.adjustChoices === next.adjustChoices &&
    prev.askText === next.askText &&
    prev.saidOn === next.saidOn &&
    // Only a reply with a search card draws from the finder; "Ask again"
    // waits for a voice call too.
    (prev.finder === next.finder || !hasFinderCard(next.blocks)) &&
    (prev.finderPaused === next.finderPaused ||
      !next.blocks.some(
        (b) => isFinderBlockType(b.type) || isClosedSaveCard(b),
      )) &&
    sameCardState(prev, next),
);

const styles = StyleSheet.create({
  // The space below matches a bubble's: the next message follows directly.
  cards: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  receipt: { minHeight: 44, justifyContent: "center" },
});
