/**
 * Coach realtime voice (roadmap V3): what a call writes to the chat. Spoken
 * turns are stored as ordinary chat messages marked `voice: true`, so the
 * phone's chat shows them. They spend no daily chat message (minutes cap them).
 */
import { storage } from "../../storage";
import type { VoiceSession } from "./voice-session";

/** Stores the user's spoken line in the call's conversation. */
export async function recordUserLine(
  session: VoiceSession,
  text: string,
): Promise<void> {
  await storage.createChatMessage(
    session.conversationId,
    session.userId,
    "user",
    text,
    { voice: true },
  );
}
