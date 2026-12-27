import { useEffect, useEffectEvent, useRef } from "react";

import { useAcknowledgeReminders } from "@/hooks/useAcknowledgeReminders";
import { type UnseenSave, useNotebookSaves } from "@/hooks/useNotebookSaves";
import { logger } from "@/lib/logger";

const NONE: UnseenSave[] = [];

/**
 * What the new Coach's chat tidies up as people use it (Phase 6, P3): the
 * "Saved to your notebook" popup, and the reminders waiting on the server.
 * The popup has no timer (WCAG 2.2.1): the next message, or leaving the
 * chat, keeps what it shows, once it could be seen.
 */
export function useCoachHomeSaves({
  notebook,
  focused,
  sending,
  covered,
}: {
  /** The person has the notebook (Coach Pro). */
  notebook: boolean;
  /** The chat is the page in front. */
  focused: boolean;
  /** A message is on its way, or being answered. */
  sending: boolean;
  /** A cooking step or the calendar is over the popup. */
  covered: boolean;
}): { saves: UnseenSave[]; undo: () => void } {
  const { saves, checkForSaves, confirm, undo } = useNotebookSaves();
  const { acknowledge } = useAcknowledgeReminders();

  // On opening, on coming back, and when a turn ends: the Coach writes in
  // the notebook after its reply.
  useEffect(() => {
    if (notebook && focused && !sending) checkForSaves();
  }, [notebook, focused, sending, checkForSaves]);

  // The saves last on screen, by identity: a new one makes a new list. Not
  // read off `covered` when keeping them, as sending docks the step and
  // leaving closes the calendar.
  const inView = useRef<UnseenSave[] | null>(null);
  const keep = useEffectEvent(() => {
    if (inView.current === saves) confirm();
  });
  useEffect(() => {
    if (sending || !focused) keep();
  }, [sending, focused]);
  // After the one above: a save that comes in as a message goes was not seen.
  useEffect(() => {
    if (focused && !covered) inView.current = saves;
  }, [focused, covered, saves]);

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
