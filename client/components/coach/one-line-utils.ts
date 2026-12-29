/**
 * The one line of the exchange in flight: what it is right now. It draws what
 * the Coach is doing, goes flat under the answer, and opens into the first
 * card. Never two at once: a step taken later is the same line drawing again.
 * Spec: docs/superpowers/specs/2026-12-25-line-parts.md, One line.
 */
import type { LineShape } from "@/components/kit";
import type { StreamTextSnapshot } from "@/hooks/useCoachStream";
import type { PendingSlot } from "./blocks/pending-card-utils";
import type { CoachSendKind } from "./coach-photo-utils";
import { photoThinkingStep } from "./coach-thinking-utils";
import { waitingShape } from "./waiting-shape-utils";

export type OneLineState =
  /** A drawing with the step beside it. */
  | { at: "waiting"; shape: LineShape; step: string }
  /** Flat, under the words. */
  | { at: "under" }
  /** The outline of the first card, and a place for the others. */
  | { at: "card"; slots: readonly PendingSlot[] };

export function oneLine({
  photoKind,
  isStreaming,
  content,
  status,
  tool,
  pendingSlots,
  pendingReply,
}: StreamTextSnapshot & {
  photoKind: CoachSendKind | null;
  isStreaming: boolean;
  pendingReply: string | null;
}): OneLineState | null {
  if (photoKind !== null) {
    return {
      at: "waiting",
      shape: "flat",
      step: photoThinkingStep(photoKind),
    };
  }
  if (!isStreaming && pendingReply === null) return null;
  const talking = (isStreaming ? content : (pendingReply ?? "")).trim() !== "";
  // The cards can be known before the first word: the words go above them.
  if (pendingSlots.length > 0 && (talking || !isStreaming)) {
    return { at: "card", slots: pendingSlots };
  }
  // The line itself says that it goes on.
  const step = isStreaming ? status.replace(/…+$/, "") : "";
  if (talking && !step) return { at: "under" };
  return {
    at: "waiting",
    shape: step ? waitingShape(tool) : "flat",
    step: step || "Thinking",
  };
}
