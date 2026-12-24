import { finderBlockFromMetadata } from "@shared/schemas/recipe-finder";
import { splitFinderText } from "@shared/lib/finder-fallback-text";
import { searchWordsPattern } from "@shared/lib/chat-search";

/** What a saved reply's cards are fenced with, should one be left in its text. */
const CARD_FENCE = "```coach_blocks";

/**
 * The words of a message that its bubble shows. A reply with a recipe search
 * card is saved with that card in words too, for older apps; the bubble leaves
 * those out (`replyText` in the app), so a search must not find them.
 */
export function shownText(content: string, metadata: unknown): string {
  const text = content.split(CARD_FENCE, 1)[0];
  const finder = finderBlockFromMetadata(metadata);
  return finder ? splitFinderText(text, finder).lead : text;
}

export function hasEveryWord(text: string, words: readonly string[]): boolean {
  return words.every((w) => searchWordsPattern([w]).test(text));
}

const BEFORE = 40;
const LENGTH = 160;

/** A stretch of a message around the first word found, on one line. */
export function searchSnippet(text: string, words: readonly string[]): string {
  const plain = text
    .replace(/^\s*(?:#{1,6}|[-*>])\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= LENGTH) return plain;
  const found = searchWordsPattern(words).exec(plain);
  const at = found?.index ?? 0;
  // Whole words only where there is a space to cut at, the found one inside.
  const space = at <= BEFORE ? -1 : plain.indexOf(" ", at - BEFORE - 1);
  const start = at <= BEFORE ? 0 : space >= 0 && space < at ? space + 1 : at;
  let end = Math.min(plain.length, start + LENGTH);
  if (end < plain.length) {
    const cut = plain.lastIndexOf(" ", end);
    if (cut >= at + (found?.[0].length ?? 1)) end = cut;
  }
  return `${start > 0 ? "…" : ""}${plain.slice(start, end)}${end < plain.length ? "…" : ""}`;
}
