/**
 * Turns the raw text a Coach model wrote into the text a user may see
 * (coach chat audit 2026-11-24, bundle A). Two things in a raw reply are not
 * prose:
 *
 * - the `coach_blocks` fence, whose JSON array becomes cards. Models close it
 *   wrongly (``` ``> ``` was seen live) or get cut off inside it, so the array
 *   is read by counting brackets, not by finding a perfect closing fence;
 * - the model's own citation markup, wrapped in private-use characters
 *   (U+E200 … U+E201), which draws as boxes and stray words.
 */

const FENCE_OPEN = "```coach_blocks";

/**
 * Index just past the JSON array that starts at `start` (which must be `[`),
 * or -1 when the text ends before the array closes. String-aware: brackets
 * and quotes inside JSON strings do not count. One pass, no backtracking.
 */
function arrayEnd(content: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < content.length; i++) {
    const ch = content[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** Whitespace, then what a model writes to close a fence: 1-3 backticks, maybe `>`. */
const CLOSER = /^[ \t\r\n]*`{1,3}>?/;
/** A blank line: where fence leftovers end and prose starts again. */
const BLANK_LINE = /\n[ \t]*\r?\n/;
/**
 * A closer that ends a line: alone on it, or glued to the JSON it closes
 * (`}```, `]```). Not after other text: "Use `olive oil`" is prose.
 */
const CLOSER_LINE = /(?:(?:^|\n)[ \t]*|[}\]])`{1,3}>?[ \t]*(?=\r?\n|$)/;

function skipSpace(content: string, i: number): number {
  while (i < content.length && /\s/.test(content[i])) i++;
  return i;
}

/**
 * Index just past a closer line after `from`, or -1. Only a closer before the
 * next blank line and the next opener counts: past those the text is prose
 * again (or another fence), so a later code block is never taken for one.
 */
function closerLineEnd(content: string, from: number): number {
  const rest = content.slice(from);
  let limit = rest.length;
  const blank = rest.search(BLANK_LINE);
  if (blank !== -1) limit = blank;
  const nextOpen = rest.indexOf(FENCE_OPEN);
  if (nextOpen !== -1 && nextOpen < limit) limit = nextOpen;
  const m = CLOSER_LINE.exec(rest.slice(0, limit));
  return m ? from + m.index + m[0].length : -1;
}

export interface ExtractedFences {
  /** The reply without its fences. Not trimmed. */
  text: string;
  /** The raw JSON array of each fence, in order. Not parsed. */
  arrays: string[];
  /** True when a fence was cut off before its array closed. */
  truncated: boolean;
}

/**
 * The one fence scanner. `streaming` is for a reply still being written: it
 * also holds back a tail that may yet turn out to be fence syntax (the start
 * of an opener, or the whitespace before a closer), so the text it returns
 * only ever grows as the reply grows.
 */
function scanFences(content: string, streaming: boolean): ExtractedFences {
  const arrays: string[] = [];
  let text = "";
  let truncated = false;
  let pos = 0;
  while (pos < content.length) {
    const open = content.indexOf(FENCE_OPEN, pos);
    if (open === -1) {
      let tail = content.slice(pos);
      if (streaming) {
        const max = Math.min(FENCE_OPEN.length - 1, tail.length);
        for (let n = max; n > 0; n--) {
          if (FENCE_OPEN.startsWith(tail.slice(tail.length - n))) {
            tail = tail.slice(0, tail.length - n);
            break;
          }
        }
      }
      text += tail;
      break;
    }
    text += content.slice(pos, open);
    const start = skipSpace(content, open + FENCE_OPEN.length);
    if (content[start] !== "[") {
      // No array: skip the fence to its closer line, keeping the prose after
      // it. With no closer it is half-written, dropped to the end.
      const close = closerLineEnd(content, start);
      if (close === -1) {
        truncated = true;
        break;
      }
      pos = close;
      continue;
    }
    let end = arrayEnd(content, start);
    if (end === -1) {
      truncated = true;
      break;
    }
    arrays.push(content.slice(start, end));
    // More arrays back to back in the same fence are cards too. Not across a
    // blank line: there "[Note] ..." starts prose.
    const nextArray = (from: number): number => {
      const next = skipSpace(content, from);
      return content[next] === "[" &&
        !BLANK_LINE.test(content.slice(from, next))
        ? next
        : -1;
    };
    for (let next = nextArray(end); next !== -1; ) {
      const e = arrayEnd(content, next);
      if (e === -1) {
        truncated = true;
        return { text, arrays, truncated };
      }
      arrays.push(content.slice(next, e));
      end = e;
      next = nextArray(end);
    }
    const closer = CLOSER.exec(content.slice(end, end + 16));
    if (closer) {
      pos = end + closer[0].length;
      continue;
    }
    // Leftovers, then a closer line: all of it is fence, not prose.
    const close = closerLineEnd(content, end);
    if (close !== -1) {
      pos = close;
      continue;
    }
    // No closer yet. While streaming, until a blank line follows the array
    // the rest may still turn out to be fence leftovers.
    const rest = content.slice(end);
    if (streaming && (/^[ \t\r\n]*$/.test(rest) || !BLANK_LINE.test(rest))) {
      break;
    }
    pos = end;
  }
  return { text, arrays, truncated };
}

/**
 * Splits a reply into prose and the JSON arrays of its `coach_blocks` fences.
 * A fence whose array never closes is dropped from its opener to the end of
 * the reply: it is half-written JSON, never prose.
 */
export function extractBlockFences(content: string): ExtractedFences {
  return scanFences(content, false);
}

/**
 * How the app's record of a reply's cards starts in the history the model
 * reads (coach-pro-chat/card-lines.ts builds the full heading from it). It
 * lives here so the reply text can cut a record the model copies.
 */
export const CARD_RECORD_OPENER = "[Cards shown with this reply";

/**
 * Removes a card record the model copied into its reply. A record is the
 * line the opener is on, plus each line after it that starts "- ". It is cut
 * from the opener through the newline that ends its last line (so a blank
 * line after it stays), or to the end of the text.
 *
 * For a reply still being written (`finished` false) it also holds back what
 * may yet be record: a tail that could grow into the opener, and an empty or
 * "-" last line after a record. The text it returns only ever grows.
 */
export function cutCardRecord(
  text: string,
  { finished = false }: { finished?: boolean } = {},
): string {
  let out = "";
  let pos = 0;
  for (;;) {
    const open = text.indexOf(CARD_RECORD_OPENER, pos);
    if (open === -1) {
      let tail = text.slice(pos);
      if (!finished) {
        const max = Math.min(CARD_RECORD_OPENER.length - 1, tail.length);
        for (let n = max; n > 0; n--) {
          if (CARD_RECORD_OPENER.startsWith(tail.slice(tail.length - n))) {
            tail = tail.slice(0, tail.length - n);
            break;
          }
        }
      }
      return out + tail;
    }
    out += text.slice(pos, open);
    let at = text.indexOf("\n", open);
    if (at === -1) return out;
    at += 1;
    while (text.startsWith("- ", at)) {
      const end = text.indexOf("\n", at);
      if (end === -1) return out;
      at = end + 1;
    }
    const rest = text.slice(at);
    if (!finished && (rest === "" || rest === "-")) return out;
    pos = at;
  }
}

/** The longest body a citation span is expected to have. */
const CITATION_MAX = 200;
/** A whole citation span: opener, a short body, closer. */
const CITATION_SPAN = new RegExp(
  `\\uE200[^\\uE200\\uE201]{0,${CITATION_MAX}}\\uE201`,
  "g",
);
/** The markup characters on their own (a span the model never closed). */
const CITATION_CHARS = /[\uE200-\uE2FF]/g;

/**
 * What takes a removed marker's place: a space when it sat between two
 * characters, nothing otherwise. The safety screen reads the raw reply, where
 * the marker splits "5" from "00"; joining them would show text it never saw.
 */
function gap(match: string, offset: number, whole: string): string {
  const left = whole[offset - 1];
  const right = whole[offset + match.length];
  return left && right && !/\s/.test(left) && !/\s/.test(right) ? " " : "";
}

/**
 * Removes the model's own citation markup. A closed span goes whole; an
 * unclosed opener (or a span longer than expected) loses only its marker
 * characters, so it cannot swallow the rest of the reply.
 */
export function stripCitationMarkers(text: string): string {
  return text.replace(CITATION_SPAN, gap).replace(CITATION_CHARS, gap);
}

/**
 * The part of a reply-in-progress that is safe to show now. It only ever
 * grows as `raw` grows, so the caller can send `visible.slice(alreadySent)`.
 * Once the reply has ended, `finished: true` gives the rest (see below).
 *
 * Held back: a fence until its array has closed (cards arrive in their own
 * event), a tail that may yet be fence syntax, and a citation span that has
 * just opened (until it closes or runs past the expected length).
 *
 * `finished: true` is for a reply that has ended: nothing more is coming, so
 * nothing is held back, and the text is the saved text before trimming. The
 * caller sends its `slice(alreadySent)` after the stream to flush the tail.
 */
export function streamVisibleText(
  raw: string,
  { finished = false }: { finished?: boolean } = {},
): string {
  if (finished) {
    return stripCitationMarkers(
      cutCardRecord(extractBlockFences(raw).text, { finished: true }),
    );
  }
  const text = cutCardRecord(scanFences(raw, true).text).replace(
    CITATION_SPAN,
    gap,
  );
  const opener = text.indexOf("\uE200");
  const justOpened =
    opener !== -1 &&
    text.indexOf("\uE201", opener) === -1 &&
    text.length - opener - 1 <= CITATION_MAX;
  return (justOpened ? text.slice(0, opener) : text).replace(
    CITATION_CHARS,
    gap,
  );
}
