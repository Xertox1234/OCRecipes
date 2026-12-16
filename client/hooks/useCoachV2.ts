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
  setEnabled: (on: boolean) => Promise<void>;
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
      queryClient.setQueryData(KEY, on);
      await setCoachV2Enabled(on);
    },
    [queryClient],
  );
  const enabled = data ?? false;
  return useMemo(() => ({ enabled, setEnabled }), [enabled, setEnabled]);
}
