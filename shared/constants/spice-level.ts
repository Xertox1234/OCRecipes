// Spice level ids. Kept free of schema imports so shared/schema.ts can use the
// type without a cycle through shared/schemas/recipe-finder.ts.
import { z } from "zod";

export const spiceLevelSchema = z.enum(["mild", "medium", "hot"]);
export type SpiceLevel = z.infer<typeof spiceLevelSchema>;
