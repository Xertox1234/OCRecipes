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
 * The day's total with that food in it: wrong once the food is out. By how a
 * sentence says it, as any answer can hold a number and "today".
 */
const DAY_TOTALS = [
  /^that (?:brings|puts|makes|leaves) you(?:r (?:\w+ )?(?:total|day))?\b.*\d/i,
  /^(?:today )?you(?:['’]re| are) (?:now )?at\b.*\d/i,
  /^(?:today )?you(?:['’]ve| have) (?:now )?(?:had|eaten)\b.*\d/i,
  /^you (?:now |still )?have\b.*\d.*\bleft (?:for )?today\b/i,
  /^(?:(?:your|today['’]s|daily|new|running) )+total\b(?! \w+ time).*\d/i,
  /^total (?:for )?today\b.*\d/i,
  /^your day (?:is|stands|comes)\b.*\d/i,
  /^that['’]s\b.*\d.*\b(?:today|for the day|(?:kcal|calories) in total)\b/i,
];
/** The number may be in the next sentence: "Your day so far. 1,200 kcal." */
const SO_FAR = /\bso far\b.*\d|\d.*\bso far\b/i;
const LEAD_IN = /^(?:[-•] )?(?:(?:great|nice|okay|ok|now|and|so(?! far)),? )*/i;

function saysDayTotal(paragraph: string): boolean {
  return paragraph
    .replace(/[*_]/g, "")
    .split("\n")
    .some(
      (line) =>
        SO_FAR.test(line) ||
        sentences(line).some((sentence) => {
          const said = sentence.trim().replace(LEAD_IN, "");
          return DAY_TOTALS.some((total) => total.test(said));
        }),
    );
}

/** A line's sentences. "approx. 600" doesn't end one. */
function sentences(line: string): string[] {
  const found: string[] = [];
  for (const part of line.split(/(?<=[.!?]) +/)) {
    const before = found.at(-1);
    if (before !== undefined && SHORTENED.test(before)) {
      found[found.length - 1] = `${before} ${part}`;
    } else found.push(part);
  }
  return found;
}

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
      named ? !ABOUT_THE_LOG.test(p) && !saysDayTotal(p) : i > 0,
    )
    .join("\n\n");
}
