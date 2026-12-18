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
import React, { useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";

import BlockRenderer from "@/components/coach/blocks";
import { Morph } from "@/components/kit/Morph";
import { morphTransitions, useKitMotion } from "@/components/kit/motion";
import { Receipt } from "@/components/kit/Receipt";
import { receiptSpoken } from "@/components/kit/receipt-utils";
import { Spacing } from "@/constants/theme";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import { blockReceipt, openWhenLive, shownWhenFolded } from "./card-host-utils";

export function CoachCardHost({
  messageId,
  blocks,
  content,
  live,
  liveCardId,
  replyInFlight,
  usedKeys,
  onAction,
  onQuickReply,
  cardEdits,
  onWriteCardEdit,
}: {
  messageId: number;
  blocks: readonly CoachBlock[];
  content: string;
  /** The newest Coach reply: its cards are open and act. */
  live: boolean;
  /** The live write card, wherever it is: it acts even on an older reply. */
  liveCardId: string | null;
  replyInFlight: boolean;
  usedKeys: ReadonlySet<string>;
  onAction: (action: Record<string, unknown>) => void;
  /** Sends the chip's message; the screen marks it used once it went. */
  onQuickReply: (message: string, blockKey: string) => void;
  /** The user's edits to write cards, by card id. */
  cardEdits: Readonly<Record<string, WriteCardEdits>>;
  onWriteCardEdit: (cardId: string, edits: WriteCardEdits) => void;
}) {
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const { reducedMotion } = useKitMotion();

  if (blocks.length === 0) return null;

  const card = (block: CoachBlock, index: number, active: boolean) => {
    const key = `${messageId}-${index}`;
    return (
      <BlockRenderer
        key={key}
        block={block}
        blockKey={key}
        messageId={messageId}
        blockIndex={index}
        messageContent={content}
        isActive={active}
        isUsed={usedKeys.has(key)}
        replyInFlight={replyInFlight}
        onAction={active ? onAction : undefined}
        onQuickReply={
          active ? (message) => onQuickReply(message, key) : undefined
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
        heroCards
      />
    );
  };

  const receipt = (block: CoachBlock, index: number) => {
    const parts = blockReceipt(block);
    const canOpen = openWhenLive(block);
    return (
      <Pressable
        key={`${messageId}-${index}`}
        disabled={!canOpen}
        onPress={() => {
          setOpened((prev) => new Set(prev).add(index));
          AccessibilityInfo.announceForAccessibility("Card opened");
        }}
        accessibilityRole={canOpen ? "button" : "text"}
        accessibilityLabel={receiptSpoken(parts)}
        accessibilityHint={canOpen ? "Opens the card, read-only" : undefined}
        accessibilityState={canOpen ? { expanded: false } : undefined}
        style={styles.receipt}
      >
        <Receipt
          {...parts}
          nested
          tone={
            block.type === "write_card" && block.status === "saved"
              ? "done"
              : "info"
          }
        />
      </Pressable>
    );
  };

  return (
    // The column moves too, so cards below a morphing one travel with it.
    <Animated.View
      layout={morphTransitions(reducedMotion).layout}
      style={styles.cards}
    >
      {blocks.map((block, index) => {
        const slot = (stage: "card" | "receipt", node: React.ReactNode) => (
          // One slot per block: when it folds to a receipt or opens again,
          // it morphs in place instead of jumping.
          <Morph key={`${messageId}-${index}`} stage={stage}>
            {node}
          </Morph>
        );
        if (block.type === "write_card" && block.cardId === liveCardId) {
          return slot("card", card(block, index, true));
        }
        if (live && openWhenLive(block)) {
          return slot("card", card(block, index, true));
        }
        if (!live && !shownWhenFolded(block)) return null;
        if (opened.has(index) && openWhenLive(block)) {
          return slot("card", card(block, index, false));
        }
        return slot("receipt", receipt(block, index));
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cards: { gap: Spacing.sm, marginTop: Spacing.xs },
  receipt: { minHeight: 44, justifyContent: "center" },
});
