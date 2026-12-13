import { z } from "zod";
import { allergenIds, allergySeverities } from "./allergens";

/**
 * Zod schemas for allergen ids and severities. Kept out of `allergens.ts` so
 * the web planner bundle (which reads that file for ingredient maps) does not
 * pull in zod.
 */
export const allergenIdSchema = z.enum(allergenIds);
export const allergySeveritySchema = z.enum(allergySeverities);
