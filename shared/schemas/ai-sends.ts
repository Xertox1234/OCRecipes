import { z } from "zod";
import {
  AI_LOOKED_UP_KINDS,
  AI_SEND_OCCASIONS,
  AI_SENT_KINDS,
} from "../lib/ai-sends";

/**
 * `GET /api/user/ai-sends`. An app older than the server can meet a name it
 * doesn't know: it becomes "other", so the entry never looks complete when
 * it isn't. In the order of the shared list, "other" last: an entry merged
 * from several requests has them in any order.
 */
const names = <T extends string>(known: readonly T[]) =>
  z.array(z.string()).transform((list): (T | "other")[] => {
    const named: (T | "other")[] = known.filter((one) => list.includes(one));
    const isAllKnown = named.length === new Set(list).size;
    return isAllKnown ? named : [...named, "other"];
  });

export const aiSendEntrySchema = z.object({
  id: z.number().int(),
  occasion: z
    .string()
    .transform(
      (name) => AI_SEND_OCCASIONS.find((one) => one === name) ?? "other",
    ),
  sent: names(AI_SENT_KINDS),
  lookedUp: names(AI_LOOKED_UP_KINDS),
  companies: z.array(z.string()),
  /** Null when there was no chat message, or it is deleted. */
  messageId: z.number().int().nullable(),
  createdAt: z.iso.datetime(),
});
export type AiSendEntry = z.infer<typeof aiSendEntrySchema>;

export const aiSendsPageSchema = z.object({
  sends: z.array(aiSendEntrySchema),
  /** The next page's `before`; null on the last page. */
  nextCursor: z.number().int().nullable(),
});
export type AiSendsPage = z.infer<typeof aiSendsPageSchema>;
