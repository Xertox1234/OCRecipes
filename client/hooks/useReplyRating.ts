import { useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import {
  nextRatingStep,
  patchFeedbackInCaches,
} from "@/components/coach/reply-feedback-utils";
import {
  readChatMessageFeedback,
  type ChatMessageFeedbackRating,
  type ChatMessageFeedbackReason,
} from "@shared/constants/chat-message-feedback";

const ERROR_TEXT = "Couldn't save your rating. Please try again.";

export interface ReplyRating {
  rating: ChatMessageFeedbackRating | null;
  /** The thumbs-down reasons are showing. */
  reasonsOpen: boolean;
  sending: boolean;
  error: string | null;
  /** Tap a thumb: sets it, or takes it back when it is already chosen. */
  rate: (tapped: ChatMessageFeedbackRating) => Promise<void>;
  chooseReason: (reason: ChatMessageFeedbackReason) => Promise<void>;
  closeReasons: () => void;
}

/**
 * Thumbs on a saved Coach reply (Coach v2 step 1). One state for the buttons
 * under the reply and the reply row's screen-reader actions. The rating shows
 * at once and goes back if the send fails; a saved one is written into the
 * cached message lists, so it is still there after the chat re-renders.
 */
export function useReplyRating({
  conversationId,
  messageId,
  metadata,
}: {
  conversationId: number;
  messageId: number;
  metadata: unknown;
}): ReplyRating {
  const queryClient = useQueryClient();
  const savedRating = readChatMessageFeedback(metadata)?.rating ?? null;
  const [rating, setRating] = useState<ChatMessageFeedbackRating | null>(
    savedRating,
  );
  // A rating that reaches the reply from elsewhere (a refetch, the other
  // message list) replaces the one shown. Adjusted during render, not in an
  // effect, so there is no frame with the old thumb.
  const [lastSaved, setLastSaved] = useState(savedRating);
  if (lastSaved !== savedRating) {
    setLastSaved(savedRating);
    setRating(savedRating);
  }
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read synchronously: two fast taps land before `sending` re-renders.
  const inFlight = useRef(false);
  const url = `/api/chat/messages/${messageId}/feedback`;

  const save = async (
    body:
      | { rating: "up" }
      | { rating: "down"; reason?: ChatMessageFeedbackReason }
      | null,
  ): Promise<boolean> => {
    // No try/finally: it would opt this hook out of React Compiler.
    const result = await (
      body
        ? apiRequest("PUT", url, body).then(
            // Undefined: saved, but the answer can't be read.
            async (res) =>
              readChatMessageFeedback(await res.json()) ?? undefined,
          )
        : apiRequest("DELETE", url).then(() => null)
    ).then(
      (feedback) => ({ ok: true as const, feedback }),
      () => ({ ok: false as const, feedback: null }),
    );
    // An unreadable answer is not written in: the next read brings the rating.
    if (result.ok && result.feedback !== undefined)
      patchFeedbackInCaches(
        queryClient,
        conversationId,
        messageId,
        result.feedback,
      );
    return result.ok;
  };

  const run = async (
    next: ChatMessageFeedbackRating | null,
    body: Parameters<typeof save>[0],
    done: string,
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const before = rating;
    setRating(next);
    setSending(true);
    setError(null);
    const ok = await save(body);
    inFlight.current = false;
    setSending(false);
    if (ok) {
      AccessibilityInfo.announceForAccessibility(done);
      return;
    }
    setRating(before);
    setReasonsOpen(false);
    // InlineError announces itself.
    setError(ERROR_TEXT);
  };

  // A tap while a rating is still saving is ignored before it touches the
  // reasons menu, so the menu always matches the rating being saved.
  const rate = async (tapped: ChatMessageFeedbackRating) => {
    if (inFlight.current) return;
    if (nextRatingStep(rating, tapped) === "clear") {
      setReasonsOpen(false);
      await run(null, null, "Rating removed.");
      return;
    }
    if (tapped === "up") {
      setReasonsOpen(false);
      await run("up", { rating: "up" }, "Rated helpful.");
      return;
    }
    setReasonsOpen(true);
    await run(
      "down",
      { rating: "down" },
      "Rated not helpful. You can choose a reason.",
    );
  };

  const chooseReason = async (reason: ChatMessageFeedbackReason) => {
    if (inFlight.current) return;
    setReasonsOpen(false);
    await run("down", { rating: "down", reason }, "Thanks. Reason saved.");
  };

  return {
    rating,
    reasonsOpen,
    sending,
    error,
    rate,
    chooseReason,
    closeReasons: () => setReasonsOpen(false),
  };
}
