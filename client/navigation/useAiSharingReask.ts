import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isAiSharingOutdated } from "@shared/lib/ai-sharing";

import { aiSharingQueryOptions } from "@/hooks/useAiSharing";
import { onAiSharingRequired } from "@/lib/ai-sharing-events";
import { navigationRef } from "@/navigation/navigationRef";
import { openAiSharing } from "@/navigation/openAiSharing";
import { shouldReask } from "@/navigation/ai-sharing-gate-utils";

function ask(): void {
  if (!navigationRef.isReady()) return;
  if (!shouldReask(navigationRef.getCurrentRoute()?.name)) return;
  openAiSharing();
}

/**
 * Opens the AI-sharing question when the server refuses an AI request because
 * sharing is off (privacy audit H3) — one listener for every AI feature,
 * instead of a check on each screen. Also opens it when the app starts, for
 * someone whose yes was to an older list than this app shows; closing it
 * without an answer keeps that yes, and the next start asks again.
 */
export function useAiSharingReask(enabled: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    return onAiSharingRequired(ask);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let left = false;
    // From the server, not the copy on the phone: it may have been answered
    // on another device, or be from before the version was kept.
    queryClient.fetchQuery({ ...aiSharingQueryOptions, staleTime: 0 }).then(
      (status) => {
        if (!left && isAiSharingOutdated(status)) ask();
      },
      // Unread: nothing newly named is sent without a yes, so it can wait.
      () => {},
    );
    return () => {
      left = true;
    };
  }, [enabled, queryClient]);
}
