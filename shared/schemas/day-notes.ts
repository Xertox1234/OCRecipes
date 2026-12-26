import { z } from "zod";

/** The Coach's notes about past days, for "What Coach knows". */
export const dayNotesResponseSchema = z.object({
  /** The user's own switch. */
  enabled: z.boolean(),
  /** What keeps new notes from being written although the switch is on. */
  waitingFor: z.enum(["health", "ai"]).nullable(),
  /** Newest first, one for a day, `YYYY-MM-DD`. */
  notes: z.array(z.object({ day: z.iso.date(), text: z.string() })),
});
export type DayNotesResponse = z.infer<typeof dayNotesResponseSchema>;
