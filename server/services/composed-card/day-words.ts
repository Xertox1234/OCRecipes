import { addCivilDays } from "../../lib/civil-date";

/** A civil date in words; UTC math, so no zone shifts it. */
const inWords = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    ...options,
    timeZone: "UTC",
  });

/** "today", "tomorrow", "yesterday", "Saturday", "Jan 3". */
export function dayWords(date: string, today: string): string {
  if (date === today) return "today";
  if (date === addCivilDays(today, 1)) return "tomorrow";
  if (date === addCivilDays(today, -1)) return "yesterday";
  return date > addCivilDays(today, -7) && date < addCivilDays(today, 7)
    ? inWords(date, { weekday: "long" })
    : inWords(date, { month: "short", day: "numeric" });
}
