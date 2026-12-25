import { finderBlockFromMetadata } from "@shared/schemas/recipe-finder";
import { splitFinderText } from "@shared/lib/finder-fallback-text";
import { spokenMarkdown } from "@shared/lib/markdown-text";
import { searchWordsPattern } from "@shared/lib/chat-search";

/** What a saved reply's cards are fenced with, should one be left in its text. */
const CARD_FENCE = "```coach_blocks";

/**
 * The words of a message that its bubble shows. What the user typed is shown
 * as typed. A reply's markup is not shown, link addresses among it; and one
 * with a recipe search card is saved with that card in words too, for older
 * apps, which the bubble leaves out (`replyText` in the app).
 */
export function shownText({
  role,
  content,
  metadata,
}: {
  role: "user" | "assistant";
  content: string;
  metadata: unknown;
}): string {
  if (role === "user") return content;
  const text = content.split(CARD_FENCE, 1)[0];
  const finder = finderBlockFromMetadata(metadata);
  return spokenMarkdown(finder ? splitFinderText(text, finder).lead : text);
}

export function hasEveryWord(text: string, words: readonly string[]): boolean {
  return words.every((w) => searchWordsPattern([w]).test(text));
}

const BEFORE = 40;
const LENGTH = 160;

/** The first place whose stretch has the most of the words. */
function bestMatch(plain: string, words: readonly string[], length: number) {
  const found = [...plain.matchAll(searchWordsPattern(words))];
  let best = found[0];
  let most = 0;
  for (const [i, match] of found.entries()) {
    const end = match.index + length - BEFORE;
    const near = new Set<string>();
    for (let j = i; j < found.length; j++) {
      if (found[j].index + found[j][0].length > end) break;
      near.add(found[j][0].toLowerCase());
    }
    if (near.size > most) {
      most = near.size;
      best = match;
    }
  }
  return best;
}

/** A stretch of a message around the words found, on one line. */
export function searchSnippet(
  text: string,
  words: readonly string[],
  length = LENGTH,
): string {
  const plain = text.replace(/\s+/g, " ").trim();
  if (plain.length <= length) return plain;
  // No words is every place: the start, without a search.
  const found = words.length ? bestMatch(plain, words, length) : undefined;
  const at = found?.index ?? 0;
  // Whole words only where there is a space to cut at, the found one inside.
  const space = at <= BEFORE ? -1 : plain.indexOf(" ", at - BEFORE - 1);
  const start = at <= BEFORE ? 0 : space >= 0 && space < at ? space + 1 : at;
  let end = Math.min(plain.length, start + length);
  if (end < plain.length) {
    const cut = plain.lastIndexOf(" ", end);
    if (cut >= at + (found?.[0].length ?? 1)) end = cut;
  }
  return `${start > 0 ? "…" : ""}${plain.slice(start, end)}${end < plain.length ? "…" : ""}`;
}
