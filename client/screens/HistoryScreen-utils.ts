/**
 * Brand and serving on one line ("Pret · 1 wrap (245 g)") so a History row
 * stays two lines tall. Some scans store the brand as the string "null".
 */
export function getHistoryMetaLine(
  brandName?: string | null,
  servingSize?: string | null,
): string {
  return [brandName, servingSize]
    .filter((part): part is string => !!part && part !== "null")
    .join(" · ");
}

export interface HistoryDaySection<T> {
  title: string;
  data: T[];
}

/** Midnight of `date`'s local day, as a number to compare days by. */
function startOfDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

function dayTitle(day: Date, now: Date): string {
  const today = startOfDay(now);
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  ).getTime();
  const start = startOfDay(day);
  if (start === today) return "Today";
  if (start === yesterday) return "Yesterday";
  return day.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    ...(day.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/**
 * Groups newest-first scans into one section per local day, keeping their
 * order. Every loaded page goes through it together, so a day split across
 * two pages still shows one heading.
 */
export function groupHistoryByDay<T extends { scannedAt: string }>(
  items: T[],
  now: Date = new Date(),
): HistoryDaySection<T>[] {
  const sections: HistoryDaySection<T>[] = [];
  let currentDay: number | null = null;
  for (const item of items) {
    const scanned = new Date(item.scannedAt);
    const day = startOfDay(scanned);
    if (day !== currentDay) {
      sections.push({ title: dayTitle(scanned, now), data: [] });
      currentDay = day;
    }
    sections[sections.length - 1].data.push(item);
  }
  return sections;
}
