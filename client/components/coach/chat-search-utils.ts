/**
 * Coach v2: how the chat's search shows what it found (Phase 5, step 4).
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import type { ComponentProps } from "react";
import type { Feather } from "@expo/vector-icons";

import type { ChatSearchKind } from "@shared/constants/chat-search";
import { searchWords, searchWordsPattern } from "@shared/lib/chat-search";
import type { ChatSearchResult } from "@shared/schemas/chat-search";
import { fullDay } from "./calendar-utils";
import { dayKey, dayLabel } from "./timeline-utils";

type FeatherName = ComponentProps<typeof Feather>["name"];

/** The filters, in order, and what one result of each is called. */
export const SEARCH_KINDS: Record<
  ChatSearchKind,
  { filter: string; one: string; icon: FeatherName }
> = {
  meals: { filter: "Meals", one: "Meal", icon: "check" },
  recipes: { filter: "Recipes", one: "Recipe", icon: "book-open" },
  plans: { filter: "Plans", one: "Plan", icon: "calendar" },
  photos: { filter: "Photos", one: "Photo", icon: "camera" },
};

const NAMES_SHOWN = 3;

/** What a result's row says. The names on a card go before the words. */
export function resultView({ role, text, lines }: ChatSearchResult): {
  icon: FeatherName;
  kind: string;
  line: string;
} {
  if (lines.length > 0) {
    const { icon, one } = SEARCH_KINDS[lines[0].kind];
    const names = lines
      .filter((l) => l.kind === lines[0].kind)
      .map((l) => l.text);
    const more = names.length - NAMES_SHOWN;
    return {
      icon,
      kind: one,
      line:
        names.slice(0, NAMES_SHOWN).join(" · ") +
        (more > 0 ? ` + ${more} more` : ""),
    };
  }
  return {
    icon: "message-square",
    kind: "Message",
    line: `${role === "user" ? "You" : "Coach"}: ${text ?? ""}`,
  };
}

export type SearchRow =
  | { type: "day"; key: string; label: string }
  | { type: "result"; key: string; result: ChatSearchResult };

/** The results under the phone's days, newest first as they come. */
export function searchRows(
  results: readonly ChatSearchResult[],
  today: string,
  tz: string,
): SearchRow[] {
  const noon = new Date(`${today}T12:00:00`);
  const rows: SearchRow[] = [];
  let last = "";
  for (const result of results) {
    const day = dayKey(result.createdAt, tz);
    if (day !== last) {
      const near = dayLabel(day, noon, tz);
      rows.push({
        type: "day",
        key: day,
        label:
          near === "Today" || near === "Yesterday" ? near : fullDay(day, today),
      });
      last = day;
    }
    rows.push({ type: "result", key: `m${result.messageId}`, result });
  }
  return rows;
}

/** The text in pieces, the words looked for marked. */
export function markWords(
  text: string,
  typed: string,
): { text: string; marked: boolean }[] {
  const words = searchWords(typed);
  if (words.length === 0) return [{ text, marked: false }];
  const parts: { text: string; marked: boolean }[] = [];
  let from = 0;
  for (const { 0: found, index } of text.matchAll(searchWordsPattern(words))) {
    if (index > from)
      parts.push({ text: text.slice(from, index), marked: false });
    parts.push({ text: found, marked: true });
    from = index + found.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), marked: false });
  return parts;
}

/** "3 of 5"; without the total while there is more to read. */
export const placeWords = (
  index: number,
  loaded: number,
  hasMore: boolean,
): string => (hasMore ? `Result ${index + 1}` : `${index + 1} of ${loaded}`);

/** A result's line and what follows it, for a screen reader. */
export const spokenLine = (line: string, then: string) =>
  `${line}${/[.!?…]$/.test(line) ? "" : "."} ${then}`;
