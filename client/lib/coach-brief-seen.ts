import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "@/lib/logger";

/**
 * The last local date (YYYY-MM-DD) a full Coach opening brief was shown on
 * this device. The old Coach used it to open the day with a brief; nothing
 * shows that brief now, so only the sign-out clear (clearBriefSeen) still
 * runs, for a date an older version saved.
 */
export const COACH_BRIEF_SEEN_KEY = "@ocrecipes/coach_brief_seen_date";

// `undefined` = not read yet this session; `null` = read, nothing saved.
let cache: string | null | undefined;

export function getCachedLastBriefSeenDate(): string | null | undefined {
  return cache;
}

/** Reads the saved date once. A failed read stays unknown and is retried. */
export async function loadLastBriefSeenDate(): Promise<string | null> {
  if (cache !== undefined) return cache;
  try {
    const raw = await AsyncStorage.getItem(COACH_BRIEF_SEEN_KEY);
    // A mark made while the read was in flight is newer than the disk.
    if (cache === undefined) cache = raw;
    return cache;
  } catch {
    return cache ?? null;
  }
}

/** Records that today's full brief was shown. Never throws. */
export function markBriefSeen(localDate: string): void {
  cache = localDate;
  AsyncStorage.setItem(COACH_BRIEF_SEEN_KEY, localDate).catch((err: unknown) =>
    logger.warn("Failed to save the Coach brief date", err),
  );
}

/**
 * Forgets the date, in memory and on disk — part of the sign-out wipe
 * (clearDurableLocalState). Never throws; false when the disk clear failed.
 */
export async function clearBriefSeen(): Promise<boolean> {
  cache = null;
  try {
    await AsyncStorage.removeItem(COACH_BRIEF_SEEN_KEY);
    return true;
  } catch {
    return false;
  }
}
