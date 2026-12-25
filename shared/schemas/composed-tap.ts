import { z } from "zod";
import {
  COMPOSED_MAX_CHIPS,
  COMPOSED_MAX_PEOPLE,
  composedButtonIdSchema,
  composedNeedsSchema,
} from "./composed-card";

/**
 * A tap on a composed card's button that saves (Coach v2 Phase 5). It is a
 * pointer: which message, which card in it, which button and pick. The server
 * reads what to do from the card it stored, so a changed request can't do more
 * than the card offered.
 */
const cardPointer = {
  messageId: z.number().int().positive(),
  /** The card's place in the stored message's blocks. */
  blockIndex: z.number().int().min(0).max(49),
};
const people = z.number().int().min(1).max(COMPOSED_MAX_PEOPLE);

export const composedTapSchema = z
  .object({
    ...cardPointer,
    buttonId: composedButtonIdSchema,
    choice: z
      .number()
      .int()
      .min(0)
      .max(COMPOSED_MAX_CHIPS - 1),
    /** The people counter; null on a card without one. */
    people: people.nullable(),
  })
  .strict();
export type ComposedTapRequest = z.infer<typeof composedTapSchema>;

/** The ingredients worked out for another number of people. */
export const composedNeedsRequestSchema = z
  .object({ ...cardPointer, people })
  .strict();
export type ComposedNeedsRequest = z.infer<typeof composedNeedsRequestSchema>;

export const composedNeedsNowSchema = z.object({
  needs: composedNeedsSchema,
  /** The words of the button that buys them; off with nothing to buy, or too much. */
  groceries: z.object({ label: z.string(), off: z.literal(true).optional() }),
});
export type ComposedNeedsNow = z.infer<typeof composedNeedsNowSchema>;
