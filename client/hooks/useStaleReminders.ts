import { useEffect, useEffectEvent } from "react";
import { AppState } from "react-native";

import { useNotebookEntries } from "@/hooks/useNotebook";
import { useNotebookNotifications } from "@/hooks/useNotebookNotifications";
import { logger } from "@/lib/logger";

const OPEN_COMMITMENTS = { type: "commitment", status: "active" };

/**
 * Cancels this phone's own reminders for commitments no longer open: the
 * Coach, or another phone, can finish or forget one. Looked at when the list
 * changes; the server is asked for it again when the app comes back. A list that isn't known (offline, or
 * refused) cancels nothing.
 */
export function useStaleReminders(notebook: boolean): void {
  const { cancelStaleReminders } = useNotebookNotifications();
  const { data, refetch } = useNotebookEntries(OPEN_COMMITMENTS, notebook);

  const clean = useEffectEvent(() => {
    if (!notebook || !data) return;
    cancelStaleReminders(data.map((e) => e.id)).catch((err: unknown) =>
      logger.error("Failed to cancel stale reminders", err),
    );
  });
  useEffect(() => clean(), [notebook, data]);
  const askAgain = useEffectEvent(() => {
    if (notebook) void refetch();
  });
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") askAgain();
    });
    return () => sub.remove();
  }, []);
}
