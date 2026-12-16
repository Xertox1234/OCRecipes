/**
 * Coach v2 card host (Phase 2, PR 5). Draws a Coach reply's cards in the
 * timeline with today's card bodies: in full on the newest reply, folded to
 * a one-line receipt on older ones (tap to open it again, read-only).
 *
 * The screen owns what must outlive a row (the list unmounts rows it
 * scrolls past): which quick replies were used. Write cards arrive
 * read-only (the home does not offer write cards to the Coach yet), so no
 * edits live here.
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";

import BlockRenderer from "@/components/coach/blocks";
import { Receipt } from "@/components/kit/Receipt";
import { receiptSpoken } from "@/components/kit/receipt-utils";
import { Spacing } from "@/constants/theme";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { blockReceipt, openWhenLive, shownWhenFolded } from "./card-host-utils";

export function CoachCardHost({
  messageId,
  blocks,
  content,
  live,
  replyInFlight,
  usedKeys,
  onAction,
  onQuickReply,
}: {
  messageId: number;
  blocks: readonly CoachBlock[];
  content: string;
  /** The newest Coach reply: its cards are open and act. */
  live: boolean;
  replyInFlight: boolean;
  usedKeys: ReadonlySet<string>;
  onAction: (action: Record<string, unknown>) => void;
  /** Sends the chip's message; the screen marks it used once it went. */
  onQuickReply: (message: string, blockKey: string) => void;
}) {
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());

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
    <View style={styles.cards}>
      {blocks.map((block, index) => {
        if (live && openWhenLive(block)) return card(block, index, true);
        if (!live && !shownWhenFolded(block)) return null;
        if (opened.has(index) && openWhenLive(block)) {
          return card(block, index, false);
        }
        return receipt(block, index);
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { gap: Spacing.sm, marginTop: Spacing.xs },
  receipt: { minHeight: 44, justifyContent: "center" },
});
