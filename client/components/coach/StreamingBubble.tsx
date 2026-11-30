import React, { memo, useSyncExternalStore } from "react";
import { View } from "react-native";
import { LayoutAnimationConfig } from "react-native-reanimated";
import { ChatBubble } from "@/components/ChatBubble";
import BlockRenderer from "@/components/coach/blocks";
import { CoachStatusRow } from "@/components/coach/CoachStatusRow";
import { blockEntranceDelays } from "@/components/coach/blocks/block-entrance";
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { StreamTextStore } from "@/hooks/useCoachStream";
import type { WriteCardEdits } from "@shared/schemas/coach-write-cards";

interface StreamingBubbleProps {
  streamingContent: string;
  statusText: string;
  isStreaming: boolean;
  streamBlocks: CoachBlock[];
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
  onBlockAction,
  onQuickReply,
  ttsSpeak,
  isSpeaking,
  speakingMessageId,
  writeCardEdits,
  onWriteCardEdit,
}: StreamingBubbleProps) {
  const entryDelays = blockEntranceDelays(streamBlocks);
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
        {streamBlocks.map((block, i) => (
          <BlockRenderer
            key={`stream-block-${i}`}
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
        ))}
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
}: Omit<StreamingBubbleProps, "streamingContent" | "statusText"> & {
  textStore: StreamTextStore;
  statusOverride: string | null;
}) {
  const { content, status } = useSyncExternalStore(
    textStore.subscribe,
    textStore.get,
    textStore.get,
  );
  return (
    <StreamingBubble
      {...rest}
      streamingContent={content}
      statusText={statusOverride ?? status}
    />
  );
});

export default StreamingBubble;
