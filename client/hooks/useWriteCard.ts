import {
  onlineManager,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { OfflineError } from "@/lib/api-error";
import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import { writeCardRefreshKeys } from "@/lib/write-card-refresh";
import { COACH_TIMELINE_KEY } from "@/hooks/useCoachTimeline";
import { COACH_DAYS_KEY } from "@/lib/query-keys";
import type {
  WriteCardKind,
  WriteCardStatus,
} from "@shared/schemas/coach-write-cards";

/** Refuses before sending: the card can then say that nothing changed. */
function assertOnline(): void {
  if (!onlineManager.isOnline()) throw new OfflineError();
}

/**
 * Resolves at the next full read of the Coach home's timeline, even one that
 * says the same as before: the data is then the same object, so comparing the
 * card would miss it. Not a page of older messages, nor a change made by hand.
 */
function nextTimelineRead(queryClient: QueryClient): Promise<void> {
  return new Promise((resolve) => {
    const stop = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      const { queryKey, state } = event.query;
      // The newest messages only, not a stretch of the past.
      if (queryKey[0] !== COACH_TIMELINE_KEY[0] || queryKey.length > 1) return;
      if (event.action.manual || state.fetchMeta?.fetchMore) return;
      stop();
      resolve();
    });
  });
}

/**
 * Save and Undo for one Coach write card (spec 2026-11-09). The server saves
 * from the card it stored; this sends only the user's edits. On success the
 * chat's messages are refetched so every card shows its current state, and
 * each kind also refreshes what the rest of the app reads its data from
 * (`writeCardRefreshKeys`).
 */
export function useWriteCard(cardId: string, kind?: WriteCardKind) {
  const queryClient = useQueryClient();

  // The chat's messages query is keyed `/api/chat/conversations/<id>/messages`
  // (one string), so a prefix key would miss it.
  // Resolves to whether the new Coach home's timeline was really read.
  const refresh = async (): Promise<boolean> => {
    for (const queryKey of writeCardRefreshKeys(kind)) {
      void queryClient.invalidateQueries({ queryKey });
    }
    void queryClient.invalidateQueries({ queryKey: COACH_DAYS_KEY });
    // The new Coach home (coachV2) reads cards from the timeline.
    // Every page, not just the newest: the live card can sit on a reply far
    // back in the timeline.
    const timeline = queryClient.invalidateQueries({
      queryKey: [...COACH_TIMELINE_KEY],
    });
    void queryClient.invalidateQueries({
      predicate: (q) =>
        typeof q.queryKey[0] === "string" &&
        q.queryKey[0].startsWith("/api/chat/conversations/") &&
        q.queryKey[0].endsWith("/messages"),
    });
    await timeline;
    // Only a read that worked clears the mark; a failed or offline one
    // resolves too.
    return (
      queryClient.getQueryState(COACH_TIMELINE_KEY)?.isInvalidated === false
    );
  };

  // Refreshes, and resolves once the chat was really read: now, or at a later
  // read when this one fails. Outside React, as the card can scroll away.
  const reread = async (): Promise<void> => {
    if (!(await refresh())) await nextTimelineRead(queryClient);
  };

  async function save(
    edits: Record<string, unknown>,
  ): Promise<{ receipt: string }> {
    assertOnline();
    const res = await apiRequest(
      "POST",
      `/api/coach/cards/${cardId}/save`,
      { edits },
      { headers: { "X-Timezone": getDeviceTimezone() } },
    );
    const body = (await res.json()) as { receipt: string };
    void refresh();
    return { receipt: body.receipt };
  }

  async function undo(): Promise<{
    status: Extract<WriteCardStatus, "live" | "expired">;
  }> {
    assertOnline();
    const res = await apiRequest(
      "POST",
      `/api/coach/cards/${cardId}/undo`,
      undefined,
      // The server closes a card whose day ended before the undo.
      { headers: { "X-Timezone": getDeviceTimezone() } },
    );
    const body = (await res.json()) as { status: "live" | "expired" };
    void refresh();
    return body;
  }

  return { save, undo, refresh, reread };
}
