/**
 * Coach v2 home: the exchange in flight, drawn under the timeline. The
 * question at once, then the reply as it streams, held until the saved copy
 * arrives in the timeline. It subscribes to the live text itself, so a
 * token redraws this and not the screen (audit 2026-12-19, M10).
 */
import React from "react";
import { View, type ViewInstance } from "react-native";

import { CoachWords, YourWords } from "@/components/coach/Messages";
import type { CoachSendKind } from "@/components/coach/coach-photo-utils";
import { oneLine } from "@/components/coach/one-line-utils";
import { OneLine } from "@/components/coach/OneLine";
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
  const live = useStreamText(textStore);
  const line = oneLine({ ...live, photoKind, isStreaming, pendingReply });
  const words =
    photoKind !== null ? "" : isStreaming ? live.content : (pendingReply ?? "");
  const talking = words.trim() !== "";
  return (
    <View>
      {questionSaved ? null : (
        <YourWords
          text={sentText}
          animateEntry
          lifting={lifting}
          wordsRef={wordsRef}
        />
      )}
      {/* A real view: the question above goes to the timeline part way, and
          the line must not glide for that. */}
      <View collapsable={false}>
        {talking ? (
          <CoachWords size="newest" text={words} animateEntry={isStreaming} />
        ) : null}
        {line ? <OneLine line={line} words={talking} /> : null}
      </View>
    </View>
  );
}
