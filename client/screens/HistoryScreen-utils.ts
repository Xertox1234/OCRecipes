/**
 * Brand and serving on one line ("Pret · 1 wrap (245 g)") so a History row
 * stays two lines tall. Some scans store the brand as the string "null".
 */
export function getHistoryMetaLine(
  brandName?: string | null,
  servingSize?: string | null,
): string {
  return [brandName, servingSize]
    .filter((part): part is string => !!part && part !== "null")
    .join(" · ");
}
