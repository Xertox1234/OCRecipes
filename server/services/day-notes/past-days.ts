import { allowsLookingBack } from "@shared/lib/ai-sharing";
import type { DayNotesResponse } from "@shared/schemas/day-notes";
import { storage } from "../../storage";

/**
 * What "Past days" shows: the switch, every note kept, and which permission
 * the notes wait for, if any.
 */
export async function getPastDays(userId: string): Promise<DayNotesResponse> {
  const [saved, isPaused, ai] = await Promise.all([
    storage.getDayNotes(userId),
    storage.areCoachNotesPaused(userId),
    storage.getAiSharingStatus(userId),
  ]);
  const isAiAllowed = !!ai && allowsLookingBack(ai);
  return {
    ...saved,
    waitingFor: isPaused ? "health" : isAiAllowed ? null : "ai",
  };
}
