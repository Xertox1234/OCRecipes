/**
 * Why a person reported a shared recipe. The app stores ask for an in-app way
 * to report content other people post. A report saves the recipe's id, one of
 * these reasons and who reported; there is no free-text field.
 *
 * The database CHECK in migrations/0056 lists the same ids — change both.
 */
export const RECIPE_REPORT_REASONS = [
  { id: "unsafe", label: "Unsafe to make or eat" },
  { id: "inaccurate", label: "Wrong or misleading" },
  { id: "offensive", label: "Offensive" },
  { id: "copied", label: "Copied without permission" },
  { id: "other", label: "Something else" },
] as const;

export type RecipeReportReason = (typeof RECIPE_REPORT_REASONS)[number]["id"];

export const RECIPE_REPORT_REASON_IDS = RECIPE_REPORT_REASONS.map(
  (r) => r.id,
) as [RecipeReportReason, ...RecipeReportReason[]];
