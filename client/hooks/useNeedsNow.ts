import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { ComposedPlace } from "@/lib/composed-uses";
import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import {
  composedNeedsNowSchema,
  type ComposedNeedsNow,
  type ComposedNeedsRequest,
} from "@shared/schemas/composed-tap";

const PATH = "/api/coach/composed/needs";
/** The counter has come to rest: a run of taps asks once. */
const REST_MS = 500;

/**
 * What is there and what to buy for another number of people, read once the
 * counter rests. Undefined until then and when it can't be read: the card
 * then shows the amounts alone. `people` null: nothing to ask.
 */
export function useNeedsNow(
  { messageId, blockIndex }: ComposedPlace,
  people: number | null,
): ComposedNeedsNow | undefined {
  const [rested, setRested] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setRested(people), REST_MS);
    return () => clearTimeout(timer);
  }, [people]);
  // Each number has its own answer, so a late one can't be another's.
  const { data } = useQuery({
    // Under the pantry's key: whatever changes the pantry refreshes this too.
    queryKey: ["/api/pantry", "needs", messageId, blockIndex, people],
    queryFn: async () => {
      const body: ComposedNeedsRequest = {
        messageId,
        blockIndex,
        people: people!,
      };
      const res = await apiRequest("POST", PATH, body, {
        headers: { "X-Timezone": getDeviceTimezone() },
      });
      return composedNeedsNowSchema.parse(await res.json());
    },
    enabled: people !== null && rested === people,
    staleTime: 60_000,
    retry: false,
    meta: { silentError: true },
  });
  return people === null ? undefined : data;
}
