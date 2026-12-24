import { z } from "zod";

/** An amount or unit; older rows hold a number or nothing. */
const amountSchema = z
  .union([z.string(), z.number().transform(String)])
  .nullish()
  .transform((v) => v ?? null);

/**
 * What the Coach's recipe card draws from `GET /api/recipes/:id` and
 * `GET /api/meal-plan/recipes/:id`.
 */
export const fullRecipeSchema = z.object({
  servings: z
    .number()
    .nullish()
    .transform((v) => v ?? null),
  ingredients: z.array(
    z.object({ name: z.string(), quantity: amountSchema, unit: amountSchema }),
  ),
  instructions: z.array(z.string()),
});

export type FullRecipe = z.infer<typeof fullRecipeSchema>;
