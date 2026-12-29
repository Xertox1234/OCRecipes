/** Which saved card-eval replies are worth a picture, and what each shows. */
import type { CardPicture } from "../../shared/lib/card-pictures";
import type { CardTurnReply } from "./card-turn";

export interface SavedCardRun {
  model: string;
  noReply: { id: string }[];
  results: (Pick<
    CardTurnReply,
    "text" | "blocks" | "composed" | "kind" | "asked"
  > & {
    id: string;
    sample: number;
    message: string;
  })[];
}

/** Why a reply shows no card, or less than it asked for; null when it drew. */
function noteFor(reply: SavedCardRun["results"][number]): string | null {
  const { kind, asked, blocks, composed } = reply;
  if (composed?.made === false)
    return `The server left a card out: ${composed.refused}`;
  if (kind === "cut_off") return "The reply was cut off";
  if (kind === "empty") return "The Coach answered with nothing";
  if (asked.length > 0 && !blocks.some((b) => b.type !== "quick_replies"))
    return `Asked for ${asked.join(", ")}, which is not drawn here`;
  if (
    blocks.some(
      (b) =>
        b.type === "week_plan" &&
        // As `weekCardDays`, which draws the card.
        !b.snapshot.meals.some(
          (m) =>
            !m.eaten &&
            m.audience !== "profile" &&
            m.plannedDate >= b.startDate,
        ),
    )
  )
    return "The week plan has no meals coming up, so it stays on loading here";
  return null;
}

/**
 * Every reply that drew a card or tried to, then the messages with no reply.
 * Words and suggested replies alone need no picture.
 */
export function picturesOf(
  run: SavedCardRun,
  messageOf: (id: string) => string,
): CardPicture[] {
  const drawn = run.results
    .map((reply) => ({ reply, note: noteFor(reply) }))
    .filter(
      ({ reply, note }) =>
        note !== null || reply.blocks.some((b) => b.type !== "quick_replies"),
    )
    .map(({ reply: { id, sample, message, text, blocks }, note }) => ({
      id: sample > 1 ? `${id}-${sample}` : id,
      message,
      text,
      blocks,
      note,
    }));
  const lost = run.noReply.map(({ id }) => ({
    id,
    message: messageOf(id),
    text: "",
    blocks: [],
    note: "This message got no reply",
  }));
  return [...drawn, ...lost];
}
