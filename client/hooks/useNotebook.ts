import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { DAY_NOTES_KEY } from "@/hooks/useDayNotes";
import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import { insightKey, sameTip } from "@shared/lib/coach-stats";
import type { CoachBlock } from "@shared/schemas/coach-blocks";

export interface NotebookEntry {
  id: number;
  userId: string;
  type: string;
  content: string;
  status: string;
  followUpDate: string | null;
  sourceConversationId: number | null;
  dedupeKey: string | null;
  /** Visible memory: set once the user saw it saved or confirmed it. */
  confirmedAt: string | null;
  /** Short second-person label for a commitment. */
  label: string | null;
  shownAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function useNotebookEntries(
  opts?: {
    type?: string;
    status?: string;
    page?: number;
  },
  enabled = true,
) {
  return useQuery<NotebookEntry[]>({
    enabled,
    queryKey: ["/api/coach/notebook", opts],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (opts?.type) params.set("type", opts.type);
      if (opts?.status) params.set("status", opts.status);
      if (opts?.page) params.set("page", String(opts.page));
      const query = params.toString();
      const res = await apiRequest(
        "GET",
        `/api/coach/notebook${query ? `?${query}` : ""}`,
      );
      return res.json();
    },
  });
}

/** A commitment the user accepted, matched the way the server does. */
export function isCommitmentAccepted(
  notes: readonly NotebookEntry[] | undefined,
  title: string,
): boolean {
  const key = insightKey(title);
  return !!notes?.some(
    (n) =>
      n.type === "commitment" &&
      (n.status === "active" || n.status === "completed") &&
      n.confirmedAt !== null &&
      sameTip(insightKey(n.content), key),
  );
}

const ACCEPT_COMMITMENT_KEY = ["accept-commitment"] as const;

/**
 * Whether a commitment among these cards was accepted, or is being accepted.
 * Also true until the notes are read: only they tell.
 */
export function useCommitmentKept(blocks: readonly CoachBlock[]): boolean {
  const titles = blocks.flatMap((b) =>
    b.type === "commitment_card" ? [b.title] : [],
  );
  const { data: notes } = useNotebookEntries(undefined, titles.length > 0);
  const accepting = useMutationState({
    filters: { mutationKey: ACCEPT_COMMITMENT_KEY },
    select: ({ state }) =>
      state.status === "pending" || state.status === "success"
        ? (state.variables as { title: string }).title
        : null,
  });
  return titles.some(
    (title) =>
      !notes || accepting.includes(title) || isCommitmentAccepted(notes, title),
  );
}

export function useCreateNotebookEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      type: string;
      content: string;
      followUpDate?: string | null;
    }) => {
      // X-Timezone is required here, not decorative: the server anchors
      // `followUpDate` (a calendar day) at local midnight in THIS zone, the
      // same basis the chat-extraction writer uses. `apiRequest` does not
      // add the header automatically, so omitting it silently anchors at
      // UTC midnight and the reminder fires early for UTC-negative users.
      const res = await apiRequest("POST", "/api/coach/notebook", data, {
        headers: { "X-Timezone": getDeviceTimezone() },
      });
      return (await res.json()) as NotebookEntry;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
    },
    // Its one call site (NotebookEntryScreen) already toasts on failure.
    meta: { silentError: true },
  });
}

/**
 * Accept on a commitment card: saves it as a confirmed commitment. `onError`
 * goes here, not to `mutate`: those callbacks are dropped once the card
 * unmounts, and the streamed card is replaced by the saved row.
 */
export function useAcceptCommitment(options: { onError?: () => void } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ACCEPT_COMMITMENT_KEY,
    mutationFn: async (card: { title: string; followUpDate: string }) => {
      // Same reason for the header as useCreateNotebookEntry.
      await apiRequest("POST", "/api/chat/commitments", card, {
        headers: { "X-Timezone": getDeviceTimezone() },
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
    },
    onError: options.onError,
    // The card toasts its own failure copy.
    meta: { silentError: true },
  });
}

export function useUpdateNotebookEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...updates
    }: {
      id: number;
      content?: string;
      type?: string;
      followUpDate?: string | null;
      status?: string;
    }) => {
      const res = await apiRequest(
        "PATCH",
        `/api/coach/notebook/${id}`,
        updates,
        // Same reason as useCreateNotebookEntry: the server anchors an edited
        // `followUpDate` in this zone.
        { headers: { "X-Timezone": getDeviceTimezone() } },
      );
      return (await res.json()) as NotebookEntry;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
    },
    // Every call site (NotebookEntryScreen x3, NotebookScreen) already
    // toasts on failure.
    meta: { silentError: true },
  });
}

export function useDeleteNotebookEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/coach/notebook/${id}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
    },
    // Its one call site (NotebookScreen) already toasts on failure.
    meta: { silentError: true },
  });
}

/** "Yes" on an unconfirmed memory (visible memory R3). */
export function useConfirmNotebookEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: number[]) => {
      await apiRequest("POST", "/api/coach/notebook/confirm", { ids });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
    },
    // The page toasts its own failure copy.
    meta: { silentError: true },
  });
}

/** "Remove": kept as rejected so the coach never re-saves it. */
export function useRejectNotebookEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: number[]) => {
      await apiRequest("POST", "/api/coach/notebook/reject", { ids });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
    },
    meta: { silentError: true },
  });
}

/** "Clear everything Coach knows": also its notes about past days. */
export function useClearNotebook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/coach/notebook");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/coach/notebook"] });
      void queryClient.invalidateQueries({ queryKey: DAY_NOTES_KEY });
    },
    meta: { silentError: true },
  });
}
