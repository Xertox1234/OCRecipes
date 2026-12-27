import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useToast } from "@/context/ToastContext";
import { AI_SENDS_KEY } from "@/hooks/useAiSends";
import { SEARCH_KEY } from "@/hooks/useCoachSearch";
import { COACH_TIMELINE_KEY, MAIN_COACH_KEY } from "@/hooks/useCoachTimeline";
import { clearAllCoachRepliesUnread } from "@/hooks/useCoachUnreadReplies";
import { clearCardTaps } from "@/lib/coach-card-tap-store";
import { apiRequest } from "@/lib/query-client";
import { COACH_DAYS_KEY } from "@/lib/query-keys";
import { clearChatSearches } from "@/lib/recent-chat-searches";

/**
 * Deletes the whole Coach chat for good, here and on the server, and says how
 * it went. The toasts are here, not on the `mutate` call: that call's own
 * callbacks are dropped once its screen is closed.
 */
export function useDeleteCoachChat() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/chat/coach");
    },
    onSuccess: () => {
      clearCardTaps();
      clearAllCoachRepliesUnread(queryClient);
      void clearChatSearches();
      // Reset, not invalidated: a refresh is merged into the pages already
      // here, which would keep the deleted messages on screen.
      for (const queryKey of [
        MAIN_COACH_KEY,
        COACH_TIMELINE_KEY,
        COACH_DAYS_KEY,
        [SEARCH_KEY],
      ]) {
        void queryClient.resetQueries({ queryKey });
      }
      // Its entries stay, without their link to a message.
      void queryClient.invalidateQueries({ queryKey: AI_SENDS_KEY });
      void queryClient.invalidateQueries({
        queryKey: ["/api/chat/conversations"],
      });
      toast.success("Coach chat deleted");
    },
    onError: () => {
      toast.error("Couldn't delete the chat. Please try again.");
    },
    // Said just above.
    meta: { silentError: true },
  });
}
