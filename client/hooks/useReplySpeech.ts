/**
 * Coach v2 home: what a screen reader hears of a reply on its way. That
 * waiting has begun, each step, and the answer: sentence by sentence as it is
 * written on an iPhone, once and whole on Android.
 */
import { useEffect, useEffectEvent, useRef } from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { announcedOffset } from "@/components/coach/coach-chat-utils";
import {
  THINKING_STATUS,
  type StreamTextSnapshot,
  type StreamTextStore,
} from "@/hooks/useCoachStream";

/** Everything up to the last sentence with more words after it. */
const WHOLE_SENTENCES = /^[\s\S]*[.?!](?=\s)/;

function announce(words: string) {
  // VoiceOver drops what it is saying for the next one, unless told to wait.
  if (Platform.OS === "ios") {
    AccessibilityInfo.announceForAccessibilityWithOptions(words, {
      queue: true,
    });
  } else {
    AccessibilityInfo.announceForAccessibility(words);
  }
}

export function useReplySpeech(
  textStore: StreamTextStore,
  /**
   * The chat is the page in front. Over another page nothing is read: "Coach
   * replied" says it there.
   */
  focused: boolean,
) {
  const under = useRef(false);
  const saidText = useRef("");
  const saidStep = useRef("");

  const onText = useEffectEvent(({ content, status }: StreamTextSnapshot) => {
    if (!under.current || !focused) return;
    if (status !== saidStep.current) {
      saidStep.current = status;
      if (status && status !== THINKING_STATUS) announce(status);
    }
    if (Platform.OS !== "ios") return;
    const from = announcedOffset(content, saidText.current);
    const ready = WHOLE_SENTENCES.exec(content.slice(from))?.[0];
    // A list's "1." is not a sentence: it waits for its words.
    if (!ready || !/\p{L}/u.test(ready)) return;
    saidText.current = content.slice(0, from + ready.length);
    announce(ready.trim());
  });
  useEffect(
    () => textStore.subscribe(() => onText(textStore.get())),
    [textStore],
  );

  return {
    /** `quiet`: something else is said at the start. */
    begin: ({ quiet = false }: { quiet?: boolean } = {}) => {
      under.current = true;
      saidText.current = "";
      saidStep.current = "";
      if (!quiet) announce("Your Coach is thinking");
    },
    /** It failed: its error speaks for itself. */
    stop: () => {
      under.current = false;
    },
    /** What is left to say, in one announcement. */
    finish: (
      text: string,
      { logged, cards }: { logged?: string | null; cards?: boolean } = {},
    ) => {
      under.current = false;
      if (!focused) return;
      const rest = text.slice(announcedOffset(text, saidText.current)).trim();
      // A card on its own shows nothing a screen reader would notice.
      const alone =
        !text.trim() && !logged && cards ? "Your Coach sent a card" : null;
      const words = [rest, logged, alone].filter(Boolean).join(" ");
      if (words) announce(words);
    },
  };
}
