/**
 * Coach v2 home: the exchange in flight, drawn under the timeline. The
 * question at once, then the reply as it streams, held until the saved copy
 * arrives in the timeline. It subscribes to the live text itself, so a
 * token redraws this and not the screen (audit 2026-12-19, M10).
 */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ChatBubble } from "@/components/ChatBubble";
import { PhotoThinking } from "@/components/coach/PhotoThinking";
import type { CoachSendKind } from "@/components/coach/coach-photo-utils";
import { SkeletonCard } from "@/components/kit";
import { Spacing } from "@/constants/theme";
import { type StreamTextStore, useStreamText } from "@/hooks/useCoachStream";

export function CoachLiveExchange({
  sentText,
  questionSaved,
  photoKind,
  isStreaming,
  textStore,
  pendingReply,
}: {
  sentText: string;
  /** The timeline already draws the question. */
  questionSaved: boolean;
  /** A photo or barcode on its way: its named steps replace the stream. */
  photoKind: CoachSendKind | null;
  isStreaming: boolean;
  textStore: StreamTextStore;
  /** The finished reply, shown until its saved copy is fetched. */
  pendingReply: string | null;
}) {
  const { content, status } = useStreamText(textStore);
  return (
    <View style={styles.live}>
      {questionSaved ? null : (
        <ChatBubble role="user" content={sentText} animateEntry />
      )}
      {photoKind !== null ? (
        <PhotoThinking kind={photoKind} />
      ) : isStreaming ? (
        content.trim().length > 0 ? (
          <ChatBubble role="assistant" content={content} animateEntry />
        ) : (
          <SkeletonCard label={status || "Your Coach is thinking"} />
        )
      ) : pendingReply !== null ? (
        pendingReply.trim().length > 0 ? (
          <ChatBubble role="assistant" content={pendingReply} />
        ) : (
          // Only a card came: it is drawn from the saved copy.
          <SkeletonCard label="Your Coach is thinking" />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ live: { gap: Spacing.sm } });
