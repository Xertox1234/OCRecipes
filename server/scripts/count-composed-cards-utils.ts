import {
  type ComposedButton,
  type ComposedCardBlock,
  type ComposedLeaf,
  type ComposedPart,
  composedCardBlockSchema,
} from "@shared/schemas/composed-card";

type AnyPart = ComposedPart | ComposedLeaf;

/** The parts themselves: a row, stack or section only holds others. */
function leavesOf(part: AnyPart): ComposedLeaf[] {
  switch (part.part) {
    case "row":
    case "stack":
    case "section":
      return part.parts.flatMap(leavesOf);
    default:
      return [part];
  }
}

const listed = (names: readonly string[]) =>
  [...new Set(names)].sort().join(", ");

/**
 * What a composed card is made of: "choice, needs | open_view, plan_recipe".
 * Only names from our own fixed lists, each once: no title, food or number.
 */
export function composedShape(card: ComposedCardBlock): string {
  const leaves = card.parts.flatMap(leavesOf);
  const parts = leaves.flatMap((leaf) =>
    leaf.part === "list"
      ? leaf.rows.map((row) => `list(${row.kind})`)
      : [leaf.part],
  );
  const inRows: ComposedButton[] = leaves.flatMap((leaf) =>
    leaf.part === "list"
      ? leaf.rows.flatMap((row) =>
          "button" in row && row.button ? [row.button] : [],
        )
      : [],
  );
  const buttons = listed([...card.buttons, ...inRows].map((b) => b.action));
  return `${listed(parts)} | ${buttons || "no button"}`;
}

/** How often each shape was made, most used first. */
export function countShapes(blocks: readonly unknown[]): {
  total: number;
  /** Not a card this version can read. */
  unreadable: number;
  shapes: [shape: string, count: number][];
} {
  const counts = new Map<string, number>();
  let unreadable = 0;
  for (const block of blocks) {
    const card = composedCardBlockSchema.safeParse(block);
    if (!card.success) {
      unreadable += 1;
      continue;
    }
    const shape = composedShape(card.data);
    counts.set(shape, (counts.get(shape) ?? 0) + 1);
  }
  return {
    total: blocks.length,
    unreadable,
    shapes: [...counts].sort(
      ([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0),
    ),
  };
}
