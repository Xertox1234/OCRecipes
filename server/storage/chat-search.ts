/**
 * Searches the user's Coach chats: what was said, and the names on the cards
 * (Coach v2 Phase 5).
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CHAT_SEARCH_KINDS,
  type ChatSearchKind,
} from "@shared/constants/chat-search";
import { APOSTROPHES } from "@shared/lib/chat-search";
import {
  COACH_BARCODE_USER_TEXT,
  COACH_PHOTO_USER_TEXT,
} from "@shared/lib/coach-photo";
import type {
  ChatSearchResponse,
  ChatSearchResult,
} from "@shared/schemas/chat-search";
import { db } from "../db";
import {
  hasEveryWord,
  searchSnippet,
  shownText,
} from "../lib/chat-search-text";
import { placeOf } from "./coach-timeline";
import { escapeLike } from "./helpers";

const PAGE = 30;
/** Read at a time: more than a page, for the few whose words aren't shown. */
const BATCH = 60;

const hitSchema = z.object({
  id: z.number(),
  role: z.enum(["user", "assistant"]),
  created_at: z.coerce.date(),
  /** Null when only its cards have the words. */
  content: z.string().nullable(),
  metadata: z.unknown(),
  lines: z
    .array(z.object({ kind: z.enum(CHAT_SEARCH_KINDS), text: z.string() }))
    .nullable(),
});
type Hit = z.infer<typeof hitSchema>;

/**
 * Every word is in the text. An apostrophe matches any one character here, so
 * that it finds a curly one; `toResult` leaves out what else that finds.
 */
const hasWords = (text: SQL, words: readonly string[]) =>
  sql.join(
    words.map(
      (w) =>
        sql`${text} ILIKE ${`%${escapeLike(w).replace(APOSTROPHES, "_")}%`} ESCAPE '\\'`,
    ),
    sql` AND `,
  );

/**
 * What was said, less the markup that can stand inside a word the bubble shows
 * whole: "**dairy**-free", "[dairy](address)-free". What the user typed keeps
 * its links, as its bubble does. This may find too much, never too little:
 * `toResult` decides by what is shown (`shared/lib/markdown-text.ts`).
 */
const plainContent = sql`replace(
  CASE WHEN m.role = 'assistant' AND m.content LIKE '%](%' THEN
    regexp_replace(
      regexp_replace(m.content, '!\\[[^]\\n]*\\]\\([^)\\n]*\\)', '', 'g'),
      '\\[([^]\\n]*)\\]\\([^)\\n]*\\)', '\\1', 'g')
  ELSE m.content END,
  '*', '')`;

/**
 * A name on a save card counts while it stands there: a food once saved and
 * not set to 0, a dish while its row is kept and it is the one chosen. The
 * card's own row says so; the line holds the name as it was offered.
 */
const stands = sql`(
  l.card_id IS NULL
  OR (l.kind = 'meals' AND w.status = 'saved' AND coalesce(
    w.edits -> 'counts' ->> l.card_row,
    w.payload -> 'items' -> l.card_row ->> 'count')::numeric <> 0)
  OR (l.kind = 'plans'
    AND coalesce((w.edits -> 'removed' ->> l.card_row)::boolean, false) = false
    AND l.card_option IS NOT DISTINCT FROM
      (w.edits -> 'chosen' ->> l.card_row)::int)
)`;

async function readHits(
  userId: string,
  words: readonly string[],
  kinds: readonly ChatSearchKind[],
  older: SQL,
): Promise<Hit[]> {
  // As in `plainContent`.
  const unstarred = words.map((w) => w.replaceAll("*", ""));
  const said = kinds.length
    ? sql`false`
    : sql`(m.content NOT IN (${COACH_PHOTO_USER_TEXT}, ${COACH_BARCODE_USER_TEXT})
        AND ${hasWords(plainContent, unstarred)})`;
  const ofKind = kinds.length
    ? sql`AND l.kind IN (${sql.join(
        kinds.map((k) => sql`${k}`),
        sql`, `,
      )})`
    : sql``;
  const { rows } = await db.execute(sql`
    SELECT m.id, m.role, m.created_at, found.lines,
      CASE WHEN ${said} THEN m.content END AS content,
      CASE WHEN ${said} THEN m.metadata END AS metadata
    FROM chat_conversations c
    JOIN chat_messages m ON m.conversation_id = c.id
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object('kind', l.kind, 'text', l.text)
        ORDER BY l.id) AS lines
      FROM chat_search_lines l
      LEFT JOIN coach_write_cards w ON w.id = l.card_id
      WHERE l.message_id = m.id AND ${hasWords(sql`l.text`, words)}
        ${ofKind} AND ${stands}
    ) found ON true
    WHERE c.user_id = ${userId} AND c.type = 'coach'
      AND m.role IN ('user', 'assistant')
      ${older}
      AND (${said} OR found.lines IS NOT NULL)
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT ${BATCH}
  `);
  const parsed = z.array(hitSchema).safeParse(rows);
  // Not the ZodError itself: the route would answer 400 and log nothing.
  if (!parsed.success)
    throw new Error(`Unreadable chat search rows: ${parsed.error.message}`);
  return parsed.data;
}

function toResult(hit: Hit, words: readonly string[]): ChatSearchResult | null {
  const { role, content, metadata } = hit;
  const text = content === null ? "" : shownText({ role, content, metadata });
  const seen = new Set<string>();
  // A photo's food is under two kinds; one line says it.
  const lines = (hit.lines ?? []).filter(
    (l) => hasEveryWord(l.text, words) && !seen.has(l.text) && seen.add(l.text),
  );
  const said = text !== "" && hasEveryWord(text, words);
  if (!said && lines.length === 0) return null;
  return {
    messageId: hit.id,
    createdAt: hit.created_at.toISOString(),
    role,
    text: said ? searchSnippet(text, words) : null,
    lines,
  };
}

/**
 * The user's Coach messages with every word, in what was said or in one name
 * on a card, newest first, 30 at a time. With `kinds`, only names of those
 * kinds. `words` come from `searchWords` and are never none.
 */
export async function searchCoachChat(
  userId: string,
  {
    words,
    kinds,
    before,
  }: {
    words: readonly string[];
    kinds: readonly ChatSearchKind[];
    before?: number;
  },
): Promise<ChatSearchResponse> {
  const results: ChatSearchResult[] = [];
  for (let last = before; ; ) {
    const older = last
      ? (await placeOf(userId, last)).place(sql.raw("<"))
      : sql``;
    const hits = await readHits(userId, words, kinds, older);
    for (const hit of hits) {
      const result = toResult(hit, words);
      if (!result) continue;
      if (results.length === PAGE) return { results, hasMore: true };
      results.push(result);
    }
    if (hits.length < BATCH) return { results, hasMore: false };
    last = hits[hits.length - 1].id;
  }
}
