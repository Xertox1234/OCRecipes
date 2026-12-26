import { z } from "zod";
import { allowsLookingBack } from "@shared/lib/ai-sharing";
import { TIER_FEATURES } from "@shared/types/premium";
import { aiChat } from "../../lib/ai-client";
import { parseAiJson } from "../../lib/ai-json";
import { logger, toError } from "../../lib/logger";
import { OPENAI_TIMEOUT_HEAVY_MS } from "../../lib/openai";
import { runForUser } from "../../lib/request-context";
import { storage } from "../../storage";
import {
  buildDayNoteMessages,
  messagesToRead,
  type DayMessage,
} from "./day-note-request";
import { checkDayNote } from "./day-note-text";

/**
 * Coach v2 Phase 5: short notes about the days the user chatted, "the story so
 * far". Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 * section 5.
 */

/** Notes written at one opening of the Coach, one AI request each. */
export const DAY_NOTES_PER_RUN = 3;

const replySchema = z.object({ note: z.string().nullable() });

/**
 * Pro, and an AI permission to a list that names these notes: an older yes
 * keeps the other AI features going but doesn't cover this. The health-data
 * consent and the switch are read with the claim.
 */
async function mayWrite(userId: string): Promise<boolean> {
  const tier = await storage.getEffectiveTierForUser(userId);
  if (!TIER_FEATURES[tier].coachPro) return false;
  const status = await storage.getAiSharingStatus(userId);
  return !!status && allowsLookingBack(status);
}

/** The AI's note once it passed the checks, or null. Throws if the call fails. */
async function askForNote(
  messages: DayMessage[],
  day: string,
): Promise<string | null> {
  const response = await aiChat(
    "coach-day-note",
    {
      messages: buildDayNoteMessages(messages),
      response_format: { type: "json_object" },
      max_tokens: 200,
      temperature: 0.3,
    },
    { timeout: OPENAI_TIMEOUT_HEAVY_MS },
  );
  let note: string | null;
  try {
    ({ note } = parseAiJson(
      response.choices[0]?.message?.content,
      replySchema,
      {
        noResponse: "day note: no response",
        invalid: "day note: invalid JSON",
        validationFailed: "day note: reply failed the schema",
      },
      logger,
    ));
  } catch (err) {
    logger.warn({ err: toError(err), day }, "day note: unusable AI reply");
    return null;
  }
  if (note === null) return null;
  const checked = checkDayNote(note);
  if (checked.ok) return checked.text;
  // The logger adds the user's id: "harm" or "allergy" beside it would be a
  // health record that outlives "Forget", so those are all "content".
  const { reason } = checked;
  logger.info(
    { reason: reason === "length" || reason === "number" ? reason : "content" },
    "day note: thrown away",
  );
  return null;
}

/**
 * Writes the notes that are missing, newest day first. Safe to call again at
 * any time: a day is claimed before it is paid for, and an answered day is
 * settled for good. A failed call ends the run, and its day gets one more try
 * later. Never throws, so it can run beside a request.
 */
export async function writeDayNotes(
  userId: string,
  { tz, now = new Date() }: { tz: string; now?: Date },
): Promise<void> {
  try {
    for (let i = 0; i < DAY_NOTES_PER_RUN; i++) {
      if (!(await mayWrite(userId))) return;
      const claim = await storage.claimNextDayNote(userId, { tz, now });
      if (!claim) return;
      const messages = messagesToRead(claim.messages);
      let note: string | null = null;
      if (messages.length > 0) {
        // A run of its own for each note: one entry each in the log of what
        // was sent to AI, and never part of the chat turn beside it.
        note = await runForUser(userId, () => askForNote(messages, claim.day));
        if (note !== null && !(await mayWrite(userId))) note = null;
      }
      await storage.finishDayNote(userId, claim.day, note);
    }
  } catch (err) {
    logger.warn({ err: toError(err), userId }, "day notes: run failed");
  }
}
