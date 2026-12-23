import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { isCoachV2Enabled, setCoachV2Enabled } from "@/lib/coach-v2-storage";

const KEY = ["local", "coach-v2-enabled"] as const;

/**
 * The `coachV2` switch (per device). `enabled` is false until the saved
 * value is read, so today's app never waits on it.
 */
export function useCoachV2(): {
  enabled: boolean;
  /** Resolves false when the save failed; the switch is then put back. */
  setEnabled: (on: boolean) => Promise<boolean>;
} {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: isCoachV2Enabled,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const setEnabled = useCallback(
    async (on: boolean) => {
      // The first read can still be under way, and would write over the choice.
      await queryClient.cancelQueries({ queryKey: KEY });
      const previous = queryClient.getQueryData<boolean>(KEY) ?? false;
      queryClient.setQueryData(KEY, on);
      const saved = await setCoachV2Enabled(on);
      if (!saved) {
        queryClient.setQueryData(KEY, previous);
        // It may never have been read, so ask what is really saved.
        void queryClient.invalidateQueries({ queryKey: KEY });
      }
      return saved;
    },
    [queryClient],
  );
  const enabled = data ?? false;
  return useMemo(() => ({ enabled, setEnabled }), [enabled, setEnabled]);
}
