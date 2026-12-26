import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/lib/query-client";
import { getDeviceTimezone } from "@/lib/timezone";
import {
  type DayNotesResponse,
  dayNotesResponseSchema,
} from "@shared/schemas/day-notes";

const PATH = "/api/coach/day-notes";
/** Not a QUERY_KEYS entry: App.tsx writes those to the phone's disk. */
export const DAY_NOTES_KEY = [PATH] as const;

/** The Coach's notes about past days. Every plan can read them. */
export function useDayNotes() {
  return useQuery<DayNotesResponse>({
    queryKey: DAY_NOTES_KEY,
    queryFn: async () => {
      const res = await apiRequest("GET", PATH);
      return dayNotesResponseSchema.parse(await res.json());
    },
    // A note can have been written since the page was last open.
    staleTime: 0,
    meta: { silentError: true },
  });
}

/** Callbacks go here, not to `mutate`: a forgotten day's row unmounts. */
interface Options<T> {
  onSuccess?: (done: T) => void;
  onError?: () => void;
}

/** One change, shown once the server has it. */
function useDayNotesChange<T>(
  send: (change: T) => Promise<unknown>,
  apply: (saved: DayNotesResponse, change: T) => DayNotesResponse,
  { onSuccess, onError }: Options<T>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (change: T) => {
      await send(change);
    },
    onSuccess: async (_, change) => {
      // A read still under way holds what was there before.
      await queryClient.cancelQueries({ queryKey: DAY_NOTES_KEY });
      queryClient.setQueryData<DayNotesResponse>(
        DAY_NOTES_KEY,
        (saved) => saved && apply(saved, change),
      );
      onSuccess?.(change);
    },
    onError: () => {
      onError?.();
      void queryClient.invalidateQueries({ queryKey: DAY_NOTES_KEY });
    },
    // The page says it itself.
    meta: { silentError: true },
  });
}

export const useForgetDayNote = (options: Options<string> = {}) =>
  useDayNotesChange(
    (day: string) => apiRequest("DELETE", `${PATH}/${day}`),
    (saved, day) => ({
      ...saved,
      notes: saved.notes.filter((note) => note.day !== day),
    }),
    options,
  );

export const useForgetAllDayNotes = (options: Options<void> = {}) =>
  useDayNotesChange<void>(
    () => apiRequest("DELETE", PATH),
    (saved) => ({ ...saved, notes: [] }),
    options,
  );

export const useSwitchDayNotes = (options: Options<boolean> = {}) =>
  useDayNotesChange(
    (enabled: boolean) =>
      // Turned on again, the server counts from the phone's next day.
      apiRequest(
        "PUT",
        PATH,
        { enabled },
        { headers: { "X-Timezone": getDeviceTimezone() } },
      ),
    (saved, enabled) => ({ ...saved, enabled }),
    options,
  );
