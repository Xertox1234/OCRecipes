/**
 * The one name and unit matching rule for grocery items. The pantry rule, the
 * Coach grocery and pantry cards, receipt photos and the grocery list's
 * re-add bump all compare items with these keys. Moved here from
 * server/services/pantry-deduction.ts so the app can preview a bump with the
 * same rule the server applies.
 */

/**
 * Match key for an item name: normalized, with the last word's plural ending
 * dropped ("apples" and "apple", "tomatoes" and "tomato", "berries" and
 * "berry" share a key). A blanket `(es|s)$` strip turned "apples" into "appl",
 * which never matched "apple". A final "ie" also becomes "y", so "cookie" and
 * "cookies" meet at the same key; the key is only compared, never shown.
 */
export function matchKey(name: string): string {
  const n = name.toLowerCase().trim().replace(/\s+/g, " ");
  if (/ies?$/.test(n)) return n.replace(/ies?$/, "y");
  if (/(oes|ches|shes|xes|sses|zes)$/.test(n)) return n.replace(/es$/, "");
  if (/[^s]s$/.test(n)) return n.replace(/s$/, "");
  return n;
}

export const unitKey = (unit: string | null | undefined) =>
  unit?.toLowerCase().trim() ?? "";
