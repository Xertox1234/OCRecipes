/**
 * How the Coach chat's search reads what was typed (Coach v2 Phase 5). The
 * server finds by these words and the app marks them, so both read them here.
 */

/** The longest search, in characters. */
export const CHAT_SEARCH_MAX = 100;

const LETTER = /[\p{L}\p{N}]/gu;
/** Phones type a curly apostrophe where a reply may hold a straight one. */
export const APOSTROPHES = /['’]/g;

/** Signs around a word that are not part of it: quotes, brackets, stops. */
const AROUND = /^["'“”‘’«»()[\]{}]+|["'“”‘’«»()[\]{},.;:!?]+$/g;

/**
 * The words a search looks for: all must be there, in any order. Empty when
 * there is too little to look for (under two letters or digits).
 */
export function searchWords(typed: string): string[] {
  const words = typed
    .normalize("NFC")
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(AROUND, ""))
    .filter((w) => w.search(LETTER) >= 0);
  // "chick chicken": the longer one finds the shorter too.
  const kept = [...new Set(words)].filter(
    (w, _, all) => !all.some((other) => other !== w && other.includes(w)),
  );
  // Counted last: "a a" is one letter to look for.
  return (kept.join("").match(LETTER) ?? []).length < 2 ? [] : kept;
}

/** Finds any of the words, for marking them; ask only with words to find. */
export function searchWordsPattern(words: readonly string[]): RegExp {
  const parts = words.map((w) =>
    w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(APOSTROPHES, "['’]"),
  );
  return new RegExp(parts.join("|"), "giu");
}
