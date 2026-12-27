import {
  BULLET_REGEX,
  NUMBERED_REGEX,
  stripImageLines,
} from "@shared/lib/markdown-text";

/** Shortened words whose full stop doesn't end a sentence. */
const SHORTENED =
  /(?:^|[\s(])(?:e\.g|i\.e|vs|approx|tbsp|tsp|oz|lb|dr|mr|mrs|ms)\.$/i;

/** These too, before a number: "max. 2 cups", but "cook for 30 min. Then". */
const SHORTENED_BEFORE_NUMBER = /(?:^|[\s(])(?:max|min)\.$/i;

/** What may stand between a sentence's last mark and the space after it. */
const CLOSERS = /["'”’)\]*]/;

/** A list begun in the middle of a line, or what may yet turn into one. */
const LIST_IN_LINE = /^(?:(?:[-*]|\d+\.)(?:\s|$)|\d+$)/;

const HEADING_REGEX = /^\s*#{1,6}(\s|$)/;

/** Bold, italics or a link's words begun and not yet closed. */
function hasOpenMark(text: string): boolean {
  const withoutBold = text.split("**");
  if (withoutBold.length % 2 === 0) return true;
  if (withoutBold.join("").split("*").length % 2 === 0) return true;
  return text.lastIndexOf("[") > text.lastIndexOf("]");
}

/**
 * A reply's first sentence and the rest, as markdown. The newest reply draws
 * the first bigger, also while it is still arriving: once `rest` has words,
 * `lead` never changes. A reply that opens with a list or a heading has none.
 */
export function splitLead(markdown: string): { lead: string; rest: string } {
  const text = stripImageLines(markdown).join("\n").trim();
  const lineEnd = text.indexOf("\n");
  const line = lineEnd === -1 ? text : text.slice(0, lineEnd);
  if (
    BULLET_REGEX.test(line) ||
    NUMBERED_REGEX.test(line) ||
    HEADING_REGEX.test(line)
  ) {
    return { lead: "", rest: text };
  }

  for (let i = 0; i < line.length; i++) {
    if (!".!?".includes(line[i])) continue;
    let end = i + 1;
    while (end < line.length && CLOSERS.test(line[end])) end++;
    if (line[end] !== " ") continue;
    const next = line.slice(end).trimStart()[0];
    // "7 p.m. today": a small letter carries the sentence on.
    if (next === undefined || /\p{Ll}/u.test(next)) continue;
    const upTo = line.slice(0, i + 1);
    if (SHORTENED.test(upTo)) continue;
    if (/\d/.test(next) && SHORTENED_BEFORE_NUMBER.test(upTo)) continue;
    if (hasOpenMark(line.slice(0, end))) continue;
    // On its own the rest would be drawn as a list, which the line is not.
    if (LIST_IN_LINE.test(line.slice(end).trimStart())) break;
    return { lead: line.slice(0, end), rest: text.slice(end).trimStart() };
  }
  return { lead: line.trimEnd(), rest: text.slice(line.length).trimStart() };
}
