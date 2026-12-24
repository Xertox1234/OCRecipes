/**
 * When this phone last showed "Your Coach is AI", and after which message.
 * Written down as it happens: the loaded part of the chat moves as people
 * write, and its times come from the server's clock, so it can't tell.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";

import { logger } from "@/lib/logger";

const KEY = "@ocrecipes/ai_notices";
/** Enough for a few days of scrolling back. */
const KEEP = 50;

const noticeSchema = z.object({
  /** The newest message at the time; null in a chat with none. */
  after: z.number().nullable(),
  /** This phone's clock. */
  at: z.number(),
});
export type ShownAiNotice = z.infer<typeof noticeSchema>;

/** Oldest first. A log that can't be read is empty: the notice shows again. */
export async function readAiNotices(): Promise<ShownAiNotice[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = z.array(noticeSchema).safeParse(JSON.parse(raw ?? "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** The log with one more. Shown again at the same place, it only moves on. */
export function withShownNotice(
  shown: readonly ShownAiNotice[],
  next: ShownAiNotice,
): ShownAiNotice[] {
  const before = shown.filter((n) => n.after !== next.after);
  return [...before, next].slice(-KEEP);
}

export function saveAiNotices(shown: readonly ShownAiNotice[]): void {
  AsyncStorage.setItem(KEY, JSON.stringify(shown)).catch((err: unknown) =>
    logger.warn("Failed to save the AI notices shown", err),
  );
}

/**
 * Sign-out sweep (clearDurableLocalState): the next person on this phone must
 * be told too. Never throws; false when the disk clear failed.
 */
export async function clearAiNotices(): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
