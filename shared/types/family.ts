import { z } from "zod";
import { allergySchema } from "../schema";
import {
  FAMILY_ALLERGIES_MAX,
  FAMILY_NAME_MAX,
  FAMILY_NOTE_MAX,
  MEAL_AUDIENCES,
} from "../constants/family";

// The plain values and rules live in shared/constants/family.ts so browser code
// can use them without zod; they are re-exported here for existing callers.
export {
  FAMILY_ALLERGIES_MAX,
  FAMILY_NAME_MAX,
  FAMILY_NOTE_MAX,
  MAX_FAMILY_PROFILES,
  MEAL_AUDIENCES,
  isFamilyPlanningActive,
  type MealAudience,
} from "../constants/family";

/** Body of a family-profile create or update. The name is trimmed; a blank or omitted note becomes null. */
export const familyProfileInputSchema = z.object({
  name: z.string().trim().min(1).max(FAMILY_NAME_MAX),
  allergies: z.array(allergySchema).max(FAMILY_ALLERGIES_MAX),
  note: z.preprocess((value) => {
    // The note is optional: a body that leaves it out means "no note".
    if (value === undefined) return null;
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }, z.string().max(FAMILY_NOTE_MAX).nullable()),
});

export type FamilyProfileInput = z.output<typeof familyProfileInputSchema>;

/** A meal's audience: a `profile` audience needs a profile id; the others must not carry one. */
export const mealAudienceInputSchema = z
  .object({
    audience: z.enum(MEAL_AUDIENCES),
    familyProfileId: z.number().int().positive().nullable(),
  })
  .refine(
    (value) =>
      (value.audience === "profile") === (value.familyProfileId !== null),
    {
      message:
        "familyProfileId is required for a profile audience and not allowed otherwise",
      path: ["familyProfileId"],
    },
  );
