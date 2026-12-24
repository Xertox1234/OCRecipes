/**
 * Coach v2: the calendar over the chat (Phase 5). What the user did on each
 * day of a month, counted from their records.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import type { CoachDay } from "@shared/schemas/coach-days";
import { db } from "../db";
import { addCivilDays, civilDateToInstant } from "../lib/civil-date";

const rowSchema = z.object({
  kind: z.enum(["chat", "meals", "recipes", "planned", "lists"]),
  /** The day of the month. */
  day: z.number().int().min(1).max(31),
  n: z.number().int().positive(),
});

/** The month's dates, and the moment each starts in `tz`, then the next's. */
function monthDays(month: string, tz: string) {
  const dates: string[] = [];
  let date = `${month}-01`;
  for (; date.startsWith(month); date = addCivilDays(date, 1)) dates.push(date);
  const starts = [...dates, date].map((d) => civilDateToInstant(d, tz));
  return { dates, starts };
}

/**
 * The days of `month` (`YYYY-MM` in `tz`) with anything on them, in order.
 *
 * Where a day starts is worked out here, not with AT TIME ZONE: the jump to a
 * day (`from` in getCoachTimeline) and the day log do it here too, and the
 * database's own time zone rules can be of another version. So `chat` is true
 * for exactly the days a jump lands on; it reads the timeline's own messages.
 */
export async function getCoachDays(
  userId: string,
  month: string,
  tz: string,
): Promise<CoachDay[]> {
  const { dates, starts } = monthDays(month, tz);
  const first = starts[0];
  const end = starts[starts.length - 1];
  const bounds = sql`${`{${starts.map((s) => s.toISOString()).join(",")}}`}::timestamptz[]`;
  const dayOf = (at: SQL) => sql`width_bucket(${at}, ${bounds})`;
  const inMonth = (at: SQL) => sql`${at} >= ${first} AND ${at} < ${end}`;

  const { rows } = await db.execute(sql`
    SELECT 'chat' AS kind, ${dayOf(sql`m.created_at`)} AS day, count(*)::int AS n
    FROM chat_conversations c
    JOIN chat_messages m ON m.conversation_id = c.id
    WHERE c.user_id = ${userId} AND c.type = 'coach'
      AND m.role IN ('user', 'assistant')
      AND ${inMonth(sql`m.created_at`)}
    GROUP BY 2
    UNION ALL
    SELECT 'meals', ${dayOf(sql`l.logged_at`)},
      count(DISTINCT COALESCE(l.meal_type, ''))::int
    FROM daily_logs l
    LEFT JOIN scanned_items s ON s.id = l.scanned_item_id
    WHERE l.user_id = ${userId} AND s.discarded_at IS NULL
      AND ${inMonth(sql`l.logged_at`)}
    GROUP BY 2
    UNION ALL
    SELECT 'recipes', ${dayOf(sql`i.created_at`)}, count(*)::int
    FROM saved_items i
    WHERE i.user_id = ${userId} AND i.type = 'recipe'
      AND ${inMonth(sql`i.created_at`)}
    GROUP BY 2
    UNION ALL
    SELECT 'planned', ${dayOf(sql`p.created_at`)}, count(*)::int
    FROM meal_plan_items p
    WHERE p.user_id = ${userId} AND ${inMonth(sql`p.created_at`)}
    GROUP BY 2
    UNION ALL
    SELECT 'lists', ${dayOf(sql`g.created_at`)}, count(*)::int
    FROM grocery_lists g
    WHERE g.user_id = ${userId} AND ${inMonth(sql`g.created_at`)}
    GROUP BY 2
  `);

  const parsed = z.array(rowSchema).safeParse(rows);
  // Not the ZodError itself: the route would answer 400 and log nothing.
  if (!parsed.success)
    throw new Error(`Unreadable coach days rows: ${parsed.error.message}`);

  const days = new Map<number, CoachDay>();
  for (const { kind, day, n } of parsed.data) {
    const entry = days.get(day) ?? {
      date: dates[day - 1],
      chat: false,
      meals: 0,
      recipes: 0,
      planned: 0,
      lists: 0,
    };
    if (kind === "chat") entry.chat = true;
    else entry[kind] = n;
    days.set(day, entry);
  }
  return [...days].sort(([a], [b]) => a - b).map(([, entry]) => entry);
}
