import React, { memo, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { LayoutAnimationConfig } from "react-native-reanimated";
import { ChatBubble } from "@/components/ChatBubble";
import BlockRenderer from "@/components/coach/blocks";
import { CoachStatusRow } from "@/components/coach/CoachStatusRow";
import { blockEntranceDelays } from "@/components/coach/blocks/block-entrance";
import { PendingCardOutline } from "@/components/coach/blocks/PendingCardOutline";
import {
  NO_PENDING_SLOTS,
  type PendingSlot,
} from "@/components/coach/blocks/pending-card-utils";
import { Spacing, Typography } from "@/constants/theme";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { StreamTextStore } from "@/hooks/useCoachStream";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";

interface StreamingBubbleProps {
  streamingContent: string;
  statusText: string;
  isStreaming: boolean;
  streamBlocks: CoachBlock[];
  /**
   * Coach roadmap C4: one slot per card the reply's `blocks` event brought
   * (`pendingSlots`), index for index with `streamBlocks` once those arrive.
   * Left out, the bubble draws no outlines.
   */
  pendingSlots?: readonly PendingSlot[];
  onBlockAction: (action: Record<string, unknown>) => void;
  onQuickReply: (message: string) => void;
  /** Read aloud (Coach Pro); left out, the bubble has no speak control. */
  ttsSpeak?: (messageId: number, text: string) => void;
  isSpeaking: boolean;
  speakingMessageId: number | null;
  /** Coach write cards: edits per card, and the setter (owned by the chat). */
  writeCardEdits?: Record<string, WriteCardEdits>;
  onWriteCardEdit?: (cardId: string, edits: WriteCardEdits) => void;
}

const StreamingBubble = memo(function StreamingBubble({
  streamingContent,
  statusText,
  isStreaming,
  streamBlocks,
  pendingSlots = NO_PENDING_SLOTS,
  onBlockAction,
  onQuickReply,
  ttsSpeak,
  isSpeaking,
  speakingMessageId,
  writeCardEdits,
  onWriteCardEdit,
}: StreamingBubbleProps) {
  const entryDelays = blockEntranceDelays(streamBlocks);
  const hasBlocks = streamBlocks.length > 0;
  // The cards are here and the text is still typing: hold their places.
  const holdingPlaces =
    !hasBlocks && isStreaming && !!streamingContent && pendingSlots.length > 0;
  // One wrapper per place, the same before and after the cards arrive, so
  // an outline stays mounted behind its card and fades out as it fades in.
  const places = hasBlocks
    ? streamBlocks.length
    : holdingPlaces
      ? pendingSlots.length
      : 0;
  return (
    <View>
      {isStreaming && streamingContent ? (
        <ChatBubble
          role="assistant"
          content={streamingContent}
          onSpeak={ttsSpeak ? () => ttsSpeak(-1, streamingContent) : undefined}
          isSpeaking={speakingMessageId === -1 && isSpeaking}
          animateEntry
        />
      ) : null}
      {/* The saved reply takes over from these in place, so their exit
          animations (the quick replies' fade) would leave a fading second
          row. skipExiting skips them only when this wrapper itself goes. */}
      <LayoutAnimationConfig skipExiting>
        {Array.from({ length: places }, (_, i) => {
          const slot = pendingSlots[i] ?? null;
          const block = hasBlocks ? streamBlocks[i] : undefined;
          return (
            <View key={`stream-block-${i}`}>
              {slot === "trail" ? (
                block ? null : (
                  <View
                    testID="pending-trail-space"
                    style={styles.trailSpace}
                  />
                )
              ) : slot ? (
                <PendingCardOutline
                  size={slot}
                  leaving={hasBlocks}
                  leaveDelayMs={entryDelays[i] ?? 0}
                />
              ) : null}
              {block ? (
                <BlockRenderer
                  block={block}
                  onAction={onBlockAction}
                  onQuickReply={onQuickReply}
                  writeCardEdits={
                    block.type === "write_card"
                      ? writeCardEdits?.[block.cardId]
                      : undefined
                  }
                  onWriteCardEdit={onWriteCardEdit}
                  animateEntry
                  entryDelayMs={entryDelays[i]}
                />
              ) : null}
            </View>
          );
        })}
      </LayoutAnimationConfig>
      {/* Under the partial reply too: a step that runs after text started
          (show-the-work spec 2026-11-09). The hook clears it otherwise. */}
      {isStreaming && statusText ? (
        <CoachStatusRow
          statusText={statusText}
          announceOnMount={!!streamingContent}
        />
      ) : null}
    </View>
  );
});

/**
 * The footer's bubble, subscribed to the live text: a tick re-renders only
 * this, not the chat screen (audit L36). `statusOverride` replaces the step
 * line (a photo or barcode on its way).
 */
export const LiveStreamingBubble = memo(function LiveStreamingBubble({
  textStore,
  statusOverride,
  ...rest
}: Omit<
  StreamingBubbleProps,
  "streamingContent" | "statusText" | "pendingSlots"
> & {
  textStore: StreamTextStore;
  statusOverride: string | null;
}) {
  const snapshot = useSyncExternalStore(
    textStore.subscribe,
    textStore.get,
    textStore.get,
  );
  const { content, status, pendingSlots } = snapshot;
  // A photo or barcode on its way has no stream of its own: the store still
  // holds the last reply's text and slots, which must not show under it.
  const photoOnItsWay = statusOverride !== null;
  return (
    <StreamingBubble
      {...rest}
      streamingContent={photoOnItsWay ? "" : content}
      pendingSlots={photoOnItsWay ? NO_PENDING_SLOTS : pendingSlots}
      statusText={statusOverride ?? status}
    />
  );
});

const styles = StyleSheet.create({
  // The trail's one caption line and its gap (CheckedTrail), so the card
  // under it does not land a line below its outline. A trail that wraps, or
  // a larger system font, makes the real line taller: near, not exact.
  trailSpace: { height: Typography.caption.lineHeight + Spacing.xs },
});

export default StreamingBubble;
