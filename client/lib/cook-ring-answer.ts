import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "@ocrecipes/cook_ring_answer";

/**
 * What was said to "Ring when the phone is locked?" (CookRingNote). "asked":
 * the phone's own question was shown. Null: not answered here yet.
 */
export type CookRingAnswer = "asked" | "later" | null;

export async function readCookRingAnswer(): Promise<CookRingAnswer> {
  const saved = await AsyncStorage.getItem(KEY).catch(() => null);
  return saved === "asked" || saved === "later" ? saved : null;
}

export function saveCookRingAnswer(answer: "asked" | "later"): void {
  AsyncStorage.setItem(KEY, answer).catch(() => {});
}

/**
 * Sign-out sweep (clearDurableLocalState): the next person on this phone has
 * not answered. Never throws; false when the disk clear failed.
 */
export async function clearCookRingAnswer(): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
