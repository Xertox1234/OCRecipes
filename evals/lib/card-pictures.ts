/** Which saved card-eval replies are worth a picture, and what each shows. */
import type { CardPicture } from "../../shared/lib/card-pictures";
import type { CardTurnReply } from "./card-turn";

export interface SavedCardRun {
  model: string;
  noReply: { id: string }[];
  results: (Pick<CardTurnReply, "text" | "blocks" | "composed"> & {
    id: string;
    sample: number;
    message: string;
  })[];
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
    .filter(
      ({ blocks, composed }) =>
        composed?.made === false ||
        blocks.some((b) => b.type !== "quick_replies"),
    )
    .map(({ id, sample, message, text, blocks, composed }) => ({
      id: sample > 1 ? `${id}-${sample}` : id,
      message,
      text,
      blocks,
      note:
        composed?.made === false
          ? `The server left a card out: ${composed.refused}`
          : null,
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
