import { formatGroceryListFullSkipped } from "@/lib/log-success";

/**
 * Words for removing items from the grocery list (smarter grocery list,
 * slice 2): the Undo bar's line, what a screen reader hears, and which ⋯
 * menu entries make sense. Pure, so Vitest covers it.
 */

type Named = { name: string };
type Tickable = { isChecked: boolean | null };

export type RemovalKind = "remove" | "checked" | "all";

const items = (n: number, word = "item") => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The Undo bar's line and the announcement for a removal. */
export function describeRemoval(
  removed: readonly Named[],
  kind: RemovalKind,
): { message: string; announcement: string } {
  if (kind === "all") {
    return {
      message: "Cleared all items",
      announcement: "All items cleared. The list is empty.",
    };
  }
  if (kind === "remove" && removed.length === 1) {
    const name = removed[0].name;
    return {
      message: `Removed ${name}`,
      announcement: `${name} removed. Undo is available.`,
    };
  }
  const what = items(
    removed.length,
    kind === "checked" ? "ticked item" : "item",
  );
  return {
    message: `Cleared ${what}`,
    announcement: `${what} cleared. Undo is available.`,
  };
}

/** What Undo says once the rows are back, and any a full list left out. */
export function describeRestore(
  restored: readonly Named[],
  skipped: number,
): { announcement: string | null; skippedMessage: string | null } {
  let announcement: string | null = null;
  if (restored.length === 1) {
    announcement = `${restored[0].name} is back on your list.`;
  } else if (restored.length > 1) {
    announcement = `${items(restored.length)} are back on your list.`;
  }
  return {
    announcement,
    skippedMessage: skipped > 0 ? formatGroceryListFullSkipped(skipped) : null,
  };
}

/** Which clear entries the ⋯ menu offers for the list as it is. */
export function groceryMenuOptions(list: readonly Tickable[]): {
  canClearChecked: boolean;
  canClearAll: boolean;
} {
  return {
    canClearChecked: list.some((i) => i.isChecked === true),
    canClearAll: list.length > 0,
  };
}
