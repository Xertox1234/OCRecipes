import { useEffect, useEffectEvent, useRef } from "react";

import { useAcknowledgeReminders } from "@/hooks/useAcknowledgeReminders";
import { type UnseenSave, useNotebookSaves } from "@/hooks/useNotebookSaves";
import { logger } from "@/lib/logger";

const NONE: UnseenSave[] = [];

/**
 * What the new Coach's chat tidies up as people use it (Phase 6, P3): the
 * "Saved to your notebook" popup, and the reminders waiting on the server.
 * The popup has no timer (WCAG 2.2.1): the next message, or leaving the
 * chat, keeps what it shows.
 */
export function useCoachHomeSaves({
  notebook,
  focused,
  sending,
}: {
  /** The person has the notebook (Coach Pro). */
  notebook: boolean;
  /** The chat is the page in front. */
  focused: boolean;
  /** A message is on its way, or being answered. */
  sending: boolean;
}): { saves: UnseenSave[]; undo: () => void } {
  const { saves, checkForSaves, confirm, undo } = useNotebookSaves();
  const { acknowledge } = useAcknowledgeReminders();

  // On opening, on coming back, and when a turn ends: the Coach writes in
  // the notebook after its reply.
  useEffect(() => {
    if (notebook && focused && !sending) checkForSaves();
  }, [notebook, focused, sending, checkForSaves]);

  const keep = useEffectEvent(confirm);
  useEffect(() => {
    if (sending || !focused) keep();
  }, [sending, focused]);

  const seen = useRef(false);
  const seeReminders = useEffectEvent(() => {
    if (seen.current) return;
    seen.current = true;
    acknowledge().catch((err: unknown) => {
      // The next message tries again.
      seen.current = false;
      logger.warn("[useCoachHomeSaves] acknowledge failed", err);
    });
  });
  useEffect(() => {
    if (sending) seeReminders();
  }, [sending]);

  return { saves: notebook ? saves : NONE, undo };
}
