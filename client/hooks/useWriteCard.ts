import {
  onlineManager,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { OfflineError } from "@/lib/api-error";
import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import { writeCardRefreshKeys } from "@/lib/write-card-refresh";
import {
  COACH_TIMELINE_KEY,
  TIMELINE_PAGE_SIZE,
  refreshCoachTimeline,
} from "@/hooks/useCoachTimeline";
import type {
  TimelineMessage,
  TimelinePage,
} from "@/components/coach/timeline-utils";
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

/** Picks out the message the card is in. */
type HoldsCard = (message: TimelineMessage) => boolean;

const holdsWriteCard =
  (cardId: string): HoldsCard =>
  (m) => {
    const blocks = (m.metadata as { blocks?: unknown } | null | undefined)
      ?.blocks;
    return (
      Array.isArray(blocks) &&
      blocks.some((b: { cardId?: unknown } | null) => b?.cardId === cardId)
    );
  };

/**
 * The card's reply is so new that reading the newest page reads it again.
 * Half a page, so it stays in that read unless more than 25 messages arrived.
 */
function cardIsRecent(queryClient: QueryClient, holds: HoldsCard): boolean {
  const cached =
    queryClient.getQueryData<InfiniteData<TimelinePage>>(COACH_TIMELINE_KEY);
  const newest = cached?.pages[0]?.messages ?? [];
  return newest.slice(0, TIMELINE_PAGE_SIZE / 2).some(holds);
}

/**
 * Reads the card's new state into the timeline; false when it was not read.
 * A recent card needs the newest page only. An older one can sit on any page,
 * so every loaded page is refetched, as it is when that one read fails.
 */
async function refreshCardTimeline(
  queryClient: QueryClient,
  holds: HoldsCard,
): Promise<boolean> {
  if (cardIsRecent(queryClient, holds)) {
    void queryClient.invalidateQueries({
      queryKey: [...COACH_TIMELINE_KEY, "past"],
    });
    if (await refreshCoachTimeline(queryClient)) return true;
  }
  await queryClient.invalidateQueries({ queryKey: [...COACH_TIMELINE_KEY] });
  // Only a read that worked clears the mark; a failed or offline one
  // resolves too.
  return queryClient.getQueryState(COACH_TIMELINE_KEY)?.isInvalidated === false;
}

/**
 * After a card saved or undid something: what the rest of the app reads it
 * from, the calendar's days, and the chat. Resolves to whether the new Coach
 * home's timeline was really read.
 */
export async function refreshAfterSave(
  queryClient: QueryClient,
  kind: WriteCardKind | undefined,
  holds: HoldsCard,
): Promise<boolean> {
  for (const queryKey of writeCardRefreshKeys(kind)) {
    void queryClient.invalidateQueries({ queryKey });
  }
  void queryClient.invalidateQueries({ queryKey: COACH_DAYS_KEY });
  // The new Coach home (coachV2) reads cards from the timeline.
  const timeline = refreshCardTimeline(queryClient, holds);
  // The chat's messages query is keyed `/api/chat/conversations/<id>/messages`
  // (one string), so a prefix key would miss it.
  void queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === "string" &&
      q.queryKey[0].startsWith("/api/chat/conversations/") &&
      q.queryKey[0].endsWith("/messages"),
  });
  return timeline;
}

/**
 * The same, and resolves once the chat was really read: now, or at a later
 * read when this one fails. Outside React, as the card can scroll away.
 */
export async function rereadAfterSave(
  queryClient: QueryClient,
  kind: WriteCardKind | undefined,
  holds: HoldsCard,
): Promise<void> {
  if (!(await refreshAfterSave(queryClient, kind, holds))) {
    await nextTimelineRead(queryClient);
  }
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

  const refresh = () =>
    refreshAfterSave(queryClient, kind, holdsWriteCard(cardId));

  const reread = () =>
    rereadAfterSave(queryClient, kind, holdsWriteCard(cardId));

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
