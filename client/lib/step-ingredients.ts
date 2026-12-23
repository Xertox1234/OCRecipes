/**
 * Which of a recipe's ingredients a cooking step names. Steps are plain text
 * ("Add the beans, tomatoes and stock"), so names are matched by their words.
 */

const set = (list: string): ReadonlySet<string> => new Set(list.split(" "));

/** What it is like, or how it is prepared. */
const LIKE = set(
  "a an the of fresh freshly dried frozen raw ripe cooked large medium small extra virgin " +
    "boneless skinless lean chopped diced sliced minced grated shredded crushed " +
    "ground peeled melted softened unsalted salted organic whole",
);
/** The part or piece of it: "garlic cloves". */
const PART = set(
  "clove breast thigh fillet leaf stalk sprig stick piece slice",
);
/** None of these say what the ingredient is. */
const NOT_THE_NAME = new Set([...LIKE, ...PART, "half", "can", "tin", "cup"]);

/** Words that need the noun after "or": "chicken or vegetable stock". */
const COLOUR = set("red green yellow white black brown");
const STOCK = set("chicken beef vegetable veg fish turkey lamb veal mushroom");
const SHARED_NOUN: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["stock", STOCK],
  ["broth", STOCK],
  [
    "oil",
    set("olive vegetable canola sunflower rapeseed coconut avocado sesame"),
  ],
]);

/** One form for one and many. Only ever compared with itself. */
function singular(word: string): string {
  // Chilli, chili and chile, and their plurals.
  if (/^chill?(i|ie|e)s?$/.test(word)) return "chili";
  if (/^(lea|loa)ves$/.test(word)) return word.replace("ves", "f");
  if (/ies?$/.test(word) && word.length > 4) return word.replace(/ies?$/, "y");
  if (/(o|sh|ch|x|ss)es$/.test(word)) return word.slice(0, -2);
  return /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}

/** "Half and half" is one thing, however it is written. */
const tidy = (text: string): string =>
  text
    .toLowerCase()
    .replace(/\bhalf[\s-]*(?:and\b|[&/])[\s-]*half\b/g, "halfandhalf");

const words = (text: string): string[] =>
  (tidy(text).match(/[\p{L}\p{M}]+/gu) ?? []).map(singular);

/** Also the marks that part the words: "garlic, cloves" is two things. */
const stepWords = (text: string): string[] =>
  (tidy(text).match(/[\p{L}\p{M}]+|[,;.]/gu) ?? []).map(singular);

/** The names one ingredient goes by: "salt and pepper" is two. */
function namesOf(raw: string): string[][] {
  const segments = tidy(raw)
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(?:bone|skin)[\s-](?:in|on)\b/g, " ")
    .replace(/\s(?:to taste|as needed|for\s).*$/, "")
    .split(",");
  // "Garlic, minced", but also "boneless, skinless chicken breasts".
  const name =
    segments.find((s) => words(s).some((w) => !LIKE.has(w))) ?? segments[0];
  const parts = name
    .split(/\s+(?:and|or)\s+|\s*[&/]\s*/)
    .map((part) => words(part).filter((w) => !NOT_THE_NAME.has(w)))
    .filter((part) => part.length > 0);
  const noun = parts.at(-1)?.at(-1);
  // Only such words ("ground cloves"): the name is the last of them.
  if (!noun) return [words(name).slice(-1)].filter((part) => part.length > 0);
  return parts.map((part) =>
    part.length === 1 &&
    part[0] !== noun &&
    (COLOUR.has(part[0]) || SHARED_NOUN.get(noun)?.has(part[0]))
      ? [...part, noun]
      : part,
  );
}

/**
 * Whether the words are in the step, one after the other; then uses them up,
 * with the part named after them ("garlic cloves").
 */
function takePhrase(step: (string | null)[], phrase: string[]): boolean {
  let found = false;
  for (let i = 0; i + phrase.length <= step.length; i++) {
    if (!phrase.every((word, j) => step[i + j] === word)) continue;
    let end = i + phrase.length;
    while (PART.has(step[end] ?? "")) end++;
    step.fill(null, i, end);
    found = true;
  }
  return found;
}

export function stepIngredients(
  stepText: string,
  ingredients: readonly { name: string; line: string }[],
): string[] {
  const step: (string | null)[] = stepWords(stepText);
  const names = ingredients.flatMap(({ name }, index) =>
    namesOf(name).map((phrase) => ({ index, phrase })),
  );
  const matched = new Set<number>();

  // Whole names first, the longest before the rest, each using up its words:
  // "chicken stock" is not also the chicken. A name that is only a part
  // (cloves) goes last, after the garlic took its own.
  const whole = new Map<string, { phrase: string[]; indexes: number[] }>();
  for (const { index, phrase } of names) {
    const key = phrase.join(" ");
    const entry = whole.get(key) ?? { phrase, indexes: [] };
    entry.indexes.push(index);
    whole.set(key, entry);
  }
  const rank = (phrase: string[]) =>
    NOT_THE_NAME.has(phrase[0]) ? 0 : phrase.length;
  for (const { phrase, indexes } of [...whole.values()].sort(
    (a, b) => rank(b.phrase) - rank(a.phrase),
  )) {
    if (takePhrase(step, phrase)) indexes.forEach((i) => matched.add(i));
  }

  // Then by the last word alone: "the beans" for kidney beans.
  for (const { index, phrase } of names) {
    if (step.includes(phrase[phrase.length - 1])) matched.add(index);
  }

  return [
    ...new Set(
      ingredients.filter((_, i) => matched.has(i)).map(({ line }) => line),
    ),
  ];
}
