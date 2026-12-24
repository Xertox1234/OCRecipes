import { z } from "zod";
import { CHAT_SEARCH_KINDS } from "../constants/chat-search";

/** One message a search of the Coach chat found (Coach v2 Phase 5). */
export const chatSearchResultSchema = z.object({
  messageId: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  role: z.enum(["user", "assistant"]),
  /** The part of its text with the words in it; null when only a card has them. */
  text: z.string().nullable(),
  /** The names on its cards that have every word. */
  lines: z.array(
    z.object({ kind: z.enum(CHAT_SEARCH_KINDS), text: z.string() }),
  ),
});
export type ChatSearchResult = z.infer<typeof chatSearchResultSchema>;

/** GET /api/chat/search: newest first. */
export const chatSearchResponseSchema = z.object({
  results: z.array(chatSearchResultSchema),
  hasMore: z.boolean(),
});
export type ChatSearchResponse = z.infer<typeof chatSearchResponseSchema>;
