import type { ComposedCardBlock } from "@shared/schemas/composed-card";
import { createServiceLogger } from "../../lib/logger";
import { fillComposedCard, type ComposedResult } from "./fill";
import type { ComposedRead, ComposedRequest } from "./request";
import { readSources, type ComposedContext } from "./sources";

const log = createServiceLogger("composed-card");

/** Reads what the request names, for this user, and fills the card. */
export async function composeCard(
  request: ComposedRequest,
  ctx: ComposedContext,
): Promise<ComposedResult> {
  return fillComposedCard(request, await readSources(request, ctx));
}

/**
 * The card a reply asked for, or null when it can't be one: the reply's text
 * then stands alone. The log says why, by reason only, never the card's words.
 */
export async function buildComposedCardBlock(
  read: ComposedRead,
  ctx: ComposedContext,
): Promise<ComposedCardBlock | null> {
  const made = "refused" in read ? read : await composeCard(read.request, ctx);
  if ("block" in made) return made.block;
  log.info({ reason: made.refused }, "Composed card left out");
  return null;
}
