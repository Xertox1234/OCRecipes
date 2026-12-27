/**
 * Coach v2 home: the exchange in flight, drawn under the timeline. The
 * question at once, then the reply as it streams, held until the saved copy
 * arrives in the timeline. It subscribes to the live text itself, so a
 * token redraws this and not the screen (audit 2026-12-19, M10).
 */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ChatBubble } from "@/components/ChatBubble";
import { PhotoThinking, StepLine } from "@/components/coach/PhotoThinking";
import type { CoachSendKind } from "@/components/coach/coach-photo-utils";
import { KitText, SkeletonCard } from "@/components/kit";
import { SkeletonBox } from "@/components/SkeletonLoader";
import { pendingCardOutline } from "@/constants/animations";
import { BorderRadius, Spacing } from "@/constants/theme";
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
  const { content, status, pendingSlots } = useStreamText(textStore);
  const words = isStreaming ? content : (pendingReply ?? "");
  const step = status || "Your Coach is thinking";
  return (
    <View style={styles.live}>
      {questionSaved ? null : (
        <ChatBubble role="user" content={sentText} animateEntry />
      )}
      {photoKind !== null ? (
        <PhotoThinking kind={photoKind} />
      ) : isStreaming ? (
        content.trim().length > 0 ? (
          <>
            <ChatBubble role="assistant" content={content} animateEntry />
            {/* A step taken after the first words. */}
            {status ? <KitText variant="secondary">{status}</KitText> : null}
          </>
        ) : (
          <View style={styles.step}>
            <StepLine step={step} />
            <SkeletonCard label={step} />
          </View>
        )
      ) : pendingReply !== null ? (
        pendingReply.trim().length > 0 ? (
          <ChatBubble role="assistant" content={pendingReply} />
        ) : (
          // Only a card came: it is drawn from the saved copy.
          <SkeletonCard label="Your Coach is thinking" />
        )
      ) : null}
      {/* Cards reach the app before their reply is typed out: their places
          are held until the saved copy draws them. */}
      {photoKind === null && words.trim().length > 0
        ? pendingSlots.map((slot, i) =>
            slot === null || slot === "trail" ? null : (
              <View
                key={i}
                testID="pending-card-outline"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <SkeletonBox
                  height={pendingCardOutline.heights[slot]}
                  borderRadius={BorderRadius.sm}
                />
              </View>
            ),
          )
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  live: { gap: Spacing.sm },
  step: { gap: Spacing.xs },
});
