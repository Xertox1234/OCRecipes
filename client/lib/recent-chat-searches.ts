/**
 * The last searches of the Coach chat, on this phone only: never sent, and
 * cleared at sign-out.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";

import { getDurableOwner } from "@/lib/durable-owner";
import { logger } from "@/lib/logger";
import { searchWords } from "@shared/lib/chat-search";

const KEY = "@ocrecipes/chat_searches";
const KEEP = 5;

/**
 * Newest first. None unless this phone's saved data is known to be this
 * user's: a sign-out whose clearing failed leaves the last one's behind.
 */
export async function readChatSearches(
  userId: string | null,
): Promise<string[]> {
  try {
    const [raw, owner] = await Promise.all([
      AsyncStorage.getItem(KEY),
      getDurableOwner(),
    ]);
    if (userId === null || owner !== userId) return [];
    const parsed = z.array(z.string()).safeParse(JSON.parse(raw ?? "[]"));
    return parsed.success ? parsed.data : [];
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

export function saveChatSearches(recent: readonly string[]): void {
  AsyncStorage.setItem(KEY, JSON.stringify(recent)).catch((err: unknown) =>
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
