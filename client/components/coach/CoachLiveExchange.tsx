/**
 * Coach v2 home: the exchange in flight, drawn under the timeline. The
 * question at once, then the reply as it streams, held until the saved copy
 * arrives in the timeline. It subscribes to the live text itself, so a
 * token redraws this and not the screen (audit 2026-12-19, M10).
 */
import React from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";

import { CoachWords, YourWords } from "@/components/coach/Messages";
import type { CoachSendKind } from "@/components/coach/coach-photo-utils";
import { photoThinkingStep } from "@/components/coach/coach-thinking-utils";
import { waitingShape } from "@/components/coach/waiting-shape-utils";
import { KitText, WaitingLine } from "@/components/kit";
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
  lifting = false,
  wordsRef,
}: {
  sentText: string;
  /** The timeline already draws the question. */
  questionSaved: boolean;
  /** A photo or barcode on its way, in place of the stream. */
  photoKind: CoachSendKind | null;
  isStreaming: boolean;
  textStore: StreamTextStore;
  /** The finished reply, shown until its saved copy is fetched. */
  pendingReply: string | null;
  /** For the question, see `YourWords`. */
  lifting?: boolean;
  wordsRef?: React.Ref<ViewInstance>;
}) {
  const { content, status, tool, pendingSlots } = useStreamText(textStore);
  const words = isStreaming ? content : (pendingReply ?? "");
  // The line itself says that it goes on.
  const step = status.replace(/…+$/, "");
  return (
    <View style={styles.live}>
      {questionSaved ? null : (
        <YourWords
          text={sentText}
          animateEntry
          lifting={lifting}
          wordsRef={wordsRef}
        />
      )}
      {photoKind !== null ? (
        <WaitingLine words={photoThinkingStep(photoKind)} shape="flat" quiet />
      ) : isStreaming ? (
        content.trim().length > 0 ? (
          <>
            <CoachWords size="newest" text={content} animateEntry />
            {/* A step taken after the first words. */}
            {step ? <KitText variant="secondary">{step}</KitText> : null}
          </>
        ) : (
          // The reply's own speech says the steps (useReplySpeech).
          <WaitingLine
            words={step || "Thinking"}
            shape={waitingShape(tool)}
            quiet
          />
        )
      ) : pendingReply !== null ? (
        pendingReply.trim().length > 0 ? (
          <CoachWords size="newest" text={pendingReply} />
        ) : (
          // Only a card came: it is drawn from the saved copy.
          <WaitingLine words="Thinking" shape="flat" quiet />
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
});
