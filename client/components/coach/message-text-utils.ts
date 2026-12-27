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

/** A paragraph about a food being logged. */
const ABOUT_THE_LOG = /\b(?:logged|undo)\b/i;
/**
 * The day's total with that food in it: wrong once the food is out. By how
 * it is said, as any answer can hold a number and "today".
 */
const DAY_TOTAL =
  /^(?:that (?:brings|puts|makes|leaves) you|you['’]re (?:now )?at|you['’]ve (?:now )?had|(?:your|today['’]s) (?:daily |new )?total|total (?:for )?today|today you['’](?:re at|ve had)|your day (?:is|stands|comes))\b.*\d|^that['’]s\b.*\d.*\b(?:today|for the day|(?:kcal|calories) in total)\b|^you (?:now |still )?have\b.*\d.*\bleft (?:for )?today\b|\bso far\b.*\d|\d.*\bso far\b/i;

/**
 * A reply without the paragraphs that say a food was logged, for when it was
 * taken out again. Worded otherwise, that is the first one. The answer to
 * something else you asked stays, unless it shares their paragraph.
 */
export function withoutLogWords(markdown: string): string {
  const paragraphs = markdown.trim().split(/\n\s*\n/);
  const named = paragraphs.some((p) => ABOUT_THE_LOG.test(p));
  return paragraphs
    .filter((p, i) =>
      named ? !ABOUT_THE_LOG.test(p) && !DAY_TOTAL.test(p) : i > 0,
    )
    .join("\n\n");
}
