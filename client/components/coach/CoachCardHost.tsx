/**
 * Coach v2 card host (Phase 2, PR 5). Draws a Coach reply's cards in the
 * timeline with today's card bodies: in full on the newest reply, folded to
 * a one-line receipt on older ones (tap to open it again, read-only).
 * Spec: docs/superpowers/specs/2026-12-16-coach-v2-phase2-home-design.md
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import BlockRenderer from "@/components/coach/blocks";
import { Receipt } from "@/components/kit/Receipt";
import { receiptSpoken } from "@/components/kit/receipt-utils";
import { filterValidBlocks } from "@/components/coach/coach-chat-utils";
import { Spacing } from "@/constants/theme";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";
import { blockReceipt, shownWhenFolded } from "./card-host-utils";

function blocksOf(metadata: unknown): CoachBlock[] {
  const raw = (metadata as { blocks?: unknown } | null | undefined)?.blocks;
  return Array.isArray(raw) ? filterValidBlocks(raw) : [];
}

export function CoachCardHost({
  messageId,
  metadata,
  content,
  live,
  replyInFlight,
  onAction,
  onQuickReply,
}: {
  messageId: number;
  metadata: unknown;
  content: string;
  /** The newest Coach reply: its cards are open and act. */
  live: boolean;
  replyInFlight: boolean;
  onAction: (action: Record<string, unknown>) => void;
  onQuickReply: (message: string) => void;
}) {
  const blocks = useMemo(() => blocksOf(metadata), [metadata]);
  const [edits, setEdits] = useState<Record<string, WriteCardEdits>>({});
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set());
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
        isUsed={used.has(key)}
        replyInFlight={replyInFlight}
        onAction={active ? onAction : undefined}
        onQuickReply={
          active
            ? (message, blockKey) => {
                if (blockKey) setUsed((prev) => new Set(prev).add(blockKey));
                onQuickReply(message);
              }
            : undefined
        }
        writeCardEdits={
          block.type === "write_card" ? edits[block.cardId] : undefined
        }
        onWriteCardEdit={
          active
            ? (cardId, e) => setEdits((prev) => ({ ...prev, [cardId]: e }))
            : undefined
        }
      />
    );
  };

  if (live) {
    return (
      <View style={styles.cards}>{blocks.map((b, i) => card(b, i, true))}</View>
    );
  }

  return (
    <View style={styles.cards}>
      {blocks.map((block, index) => {
        if (!shownWhenFolded(block)) return null;
        if (opened.has(index)) return card(block, index, false);
        return (
          <Pressable
            key={`${messageId}-${index}`}
            onPress={() => setOpened((prev) => new Set(prev).add(index))}
            accessibilityRole="button"
            accessibilityLabel={receiptSpoken(blockReceipt(block))}
            accessibilityHint="Opens the card"
            style={styles.receipt}
          >
            <Receipt
              {...blockReceipt(block)}
              tone={
                block.type === "write_card" && block.status === "saved"
                  ? "done"
                  : "info"
              }
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { gap: Spacing.sm, marginTop: Spacing.xs },
  receipt: { minHeight: 44, justifyContent: "center" },
});
