/**
 * Coach realtime voice (roadmap V3): what a call writes to the chat. Spoken
 * turns are stored as ordinary chat messages marked `voice: true`, so the
 * phone's chat shows them. They spend no daily chat message (minutes cap them).
 * Audio is never stored.
 */
import type { CoachBlock } from "@shared/schemas/coach-blocks";
import { storage } from "../../storage";
import { parseBlocksFromContent } from "../coach-blocks";
import { allergyCardFromBlocks } from "../coach-pro-chat/finalize-turn";
import {
  getVoiceCardState,
  noteCardMade,
  returnCardBlocks,
} from "./voice-card-state";
import type { VoiceSession } from "./voice-session";

/** The user's last spoken line: the backstop hands it to the written Coach. */
export interface LastUserLine {
  /** The stored message's id; null when storing it failed. */
  id: number | null;
  text: string;
}

const lastLines = new WeakMap<object, LastUserLine>();

/** The user's last spoken line in this call, or null. */
export function lastUserLine(session: VoiceSession): LastUserLine | null {
  return lastLines.get(session) ?? null;
}

/**
 * Stores the user's spoken line in the call's conversation and returns its
 * id. The text is kept before the write, so a hand-off still has it when the
 * write fails.
 */
export async function recordUserLine(
  session: VoiceSession,
  spoken: string,
): Promise<number> {
  // Trimmed as the chat's send trims a typed message: a hand-off resends
  // this text as a Regenerate, which must match the stored line exactly.
  const text = spoken.trim();
  const line: LastUserLine = { id: null, text };
  lastLines.set(session, line);
  const message = await storage.createChatMessage(
    session.conversationId,
    session.userId,
    "user",
    text,
    { voice: true },
  );
  line.id = message.id;
  return message.id;
}

/**
 * Stores the Coach's spoken reply. `transcript` is what may be kept (the
 * backstop passes only the safe sentences); `blocks` are the cards the
 * response made. An "Add X to your allergies" action block in the transcript
 * becomes the allergy card, as in the chat, when the app draws it and the
 * reply made no other card and none is on screen (one card at a time).
 * Throws when the message is not stored; its write cards then wait for the
 * next reply.
 */
export async function recordAssistantReply(
  session: VoiceSession,
  reply: { transcript: string; blocks: CoachBlock[]; responseId: string },
): Promise<void> {
  const parsed = parseBlocksFromContent(reply.transcript);
  // Only the allergy action is taken from a spoken reply: nothing else in
  // it was read aloud, and the chat's other card steps don't run in voice.
  let allergyBlocks = parsed.blocks.filter(
    (b) => b.type === "action_card" && b.action.type === "add_allergy",
  );
  if (
    allergyBlocks.length > 0 &&
    session.allergyCard &&
    session.toolOpts.writeCards &&
    reply.blocks.length === 0 &&
    !getVoiceCardState(session).liveCardId
  ) {
    const allergy = await allergyCardFromBlocks(allergyBlocks, {
      conversationId: session.conversationId,
      userId: session.userId,
      tz: session.tz,
      isAborted: () => session.isEnded,
    });
    if (allergy.card?.type === "write_card") {
      allergyBlocks = allergy.blocks;
      noteCardMade(session, {
        cardId: allergy.card.cardId,
        responseId: reply.responseId,
      });
    }
  }
  const blocks = [...reply.blocks, ...allergyBlocks];
  if (!parsed.text && blocks.length === 0) return;
  try {
    await storage.createChatMessage(
      session.conversationId,
      session.userId,
      "assistant",
      parsed.text,
      { voice: true, ...(blocks.length > 0 && { blocks }) },
    );
  } catch (error) {
    returnCardBlocks(
      session,
      blocks.filter((b) => b.type === "write_card"),
      reply.responseId,
    );
    throw error;
  }
}
