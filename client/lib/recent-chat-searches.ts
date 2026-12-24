/**
 * The last searches of the Coach chat, on this phone only: never sent, and
 * cleared at sign-out.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";

import { logger } from "@/lib/logger";
import { searchWords } from "@shared/lib/chat-search";

const KEY = "@ocrecipes/chat_searches";
const KEEP = 5;

/** Kept with whose they are: a sign-out whose clearing failed leaves them. */
const chatSearchesOnPhoneSchema = z.object({
  userId: z.string(),
  searches: z.array(z.string()),
});

/** Newest first; none but this user's own. */
export async function readChatSearches(
  userId: string | null,
): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = chatSearchesOnPhoneSchema.safeParse(
      JSON.parse(raw ?? "null"),
    );
    return saved.success && saved.data.userId === userId
      ? saved.data.searches
      : [];
  } catch {
    return [];
  }
}

/** The list with one more at the front. */
export function withChatSearch(
  recent: readonly string[],
  typed: string,
): string[] {
  const text = typed.trim();
  if (searchWords(text).length === 0) return [...recent];
  const others = recent.filter((r) => r.toLowerCase() !== text.toLowerCase());
  return [text, ...others].slice(0, KEEP);
}

export function saveChatSearches(
  userId: string | null,
  searches: readonly string[],
): void {
  if (userId === null) return;
  AsyncStorage.setItem(KEY, JSON.stringify({ userId, searches })).catch(
    (err: unknown) =>
      logger.warn("Failed to save the recent chat searches", err),
  );
}

/**
 * Sign-out sweep (clearDurableLocalState). Never throws; false when the disk
 * clear failed.
 */
export async function clearChatSearches(): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
