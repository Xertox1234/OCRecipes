/**
 * Which of a recipe's ingredients a cooking step names. Steps are plain text
 * ("Add the beans, tomatoes and stock"), so names are matched by their words.
 */

/** How it is prepared, cut or packed: not what the ingredient is. */
const NOT_THE_NAME = new Set(
  (
    "a an the of fresh freshly dried frozen raw ripe cooked large medium small extra virgin " +
    "boneless skinless lean chopped diced sliced minced grated shredded crushed " +
    "ground peeled melted softened unsalted salted organic whole half can tin " +
    "cup clove breast thigh fillet leaf stalk sprig stick piece slice"
  ).split(" "),
);

/** One form for one and many. Only ever compared with itself. */
function singular(word: string): string {
  if (/^(lea|loa)ves$/.test(word)) return word.replace("ves", "f");
  if (/ies?$/.test(word) && word.length > 4) return word.replace(/ies?$/, "y");
  if (/(o|sh|ch|x|ss)es$/.test(word)) return word.slice(0, -2);
  return /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}

const words = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []).map(singular);

/** The names one ingredient goes by: "salt and pepper" is two. */
function namesOf(raw: string): string[][] {
  const name = raw.replace(/\(.*?\)/g, " ").split(",")[0];
  const parts = name
    .split(/\s+(?:and|or)\s+|\s*[&/]\s*/i)
    .map((part) => words(part).filter((w) => !NOT_THE_NAME.has(w)))
    .filter((part) => part.length > 0);
  if (parts.length > 0) return parts;
  // Only such words ("ground cloves", "half and half"): the name is those.
  const all = words(name);
  const last = all.at(-1);
  if (!last) return [];
  return [/\s(?:and|or)\s/i.test(name) ? all : [last]];
}

/** Whether the words are in the step, one after the other; then uses them up. */
function takePhrase(step: (string | null)[], phrase: string[]): boolean {
  let found = false;
  for (let i = 0; i + phrase.length <= step.length; i++) {
    if (!phrase.every((word, j) => step[i + j] === word)) continue;
    step.fill(null, i, i + phrase.length);
    found = true;
  }
  return found;
}

export function stepIngredients(
  stepText: string,
  ingredients: readonly { name: string; line: string }[],
): string[] {
  const step: (string | null)[] = words(stepText);
  const names = ingredients.flatMap(({ name }, index) =>
    namesOf(name).map((phrase) => ({ index, phrase })),
  );
  const matched = new Set<number>();

  // Whole names first, the longest before the rest, each using up its words:
  // "chicken stock" is not also the chicken.
  const whole = new Map<string, { phrase: string[]; indexes: number[] }>();
  for (const { index, phrase } of names) {
    const key = phrase.join(" ");
    const entry = whole.get(key) ?? { phrase, indexes: [] };
    entry.indexes.push(index);
    whole.set(key, entry);
  }
  for (const { phrase, indexes } of [...whole.values()].sort(
    (a, b) => b.phrase.length - a.phrase.length,
  )) {
    if (takePhrase(step, phrase)) indexes.forEach((i) => matched.add(i));
  }

  // Then by the last word alone: "the beans" for kidney beans.
  // Not a name that is one phrase ("half and half"): half of what?
  for (const { index, phrase } of names) {
    if (phrase.includes("and")) continue;
    if (step.includes(phrase[phrase.length - 1])) matched.add(index);
  }

  return [
    ...new Set(
      ingredients.filter((_, i) => matched.has(i)).map(({ line }) => line),
    ),
  ];
}
