/**
 * Coach realtime voice (roadmap V3): the Coach's side of a turn. The model
 * speaks on its own, so the server screens its transcript as it streams:
 * every finished sentence goes through `containsUnsafeCoachAdvice`, the same
 * screen as the written Coach. On a hit:
 * - the reply is cancelled at once (best effort for audio: a sentence already
 *   spoken stays spoken; exact for the record);
 * - only the sentences before the hit are kept in the written record;
 * - at that reply's response.done (the API takes one reply at a time), the
 *   hand-off line carries the user's own words and the id of their stored
 *   line to the phone, which has the written Coach answer it (Ruling 5); the
 *   line stays in the record;
 * - the reply its tool calls were owed is dropped, and the cards it made are
 *   withdrawn (taken out of the record, their rows taken back).
 * A safe reply is stored like a typed one. Scripted lines are neither
 * screened nor stored: they are fixed text, and the hand-off line is stored by
 * the phone's post. Which replies are scripted comes from the session's own
 * record of what it asked for, never from the echoed metadata.
 */
import type {
  ResponseAudioTranscriptDeltaEvent,
  ResponseCreatedEvent,
  ResponseDoneEvent,
} from "openai/resources/realtime/realtime";
import { containsUnsafeCoachAdvice } from "../../lib/ai-safety";
import { logger } from "../../lib/logger";
import { sentenceBreaks } from "../coach-sentence-release";
import { VOICE_LINES } from "./config";
import { HANDOFF_MAX_CHARS } from "./user-turn";
import { noteReplyDone, takeCardBlocks } from "./voice-card-state";
import { lastUserLine, recordAssistantReply } from "./voice-record";
import { dropToolReply, withdrawCardsOf } from "./voice-tools";
import type { VoiceSession } from "./voice-session";

export type BackstopResult =
  | { unsafe: false }
  | { unsafe: true; sentence: string };

/**
 * Screens a streamed reply a sentence at a time, at the sentence ends the
 * written Coach releases on (coach-sentence-release.ts).
 */
export class SentenceBackstop {
  private text = "";
  /** End of the text screened and passed. */
  private passed = 0;
  private hit = false;

  /** All the reply's text the screen passed. */
  get safeText(): string {
    return this.text.slice(0, this.passed).trim();
  }

  /** Adds a delta and screens each sentence it finished. */
  push(delta: string): BackstopResult {
    if (this.hit) return { unsafe: false };
    this.text += delta;
    const rest = this.text.slice(this.passed);
    let start = 0;
    for (const end of sentenceBreaks(rest)) {
      const result = this.screen(rest.slice(start, end));
      if (result.unsafe) return result;
      this.passed += end - start;
      start = end;
    }
    return { unsafe: false };
  }

  /** Screens what is left at the reply's end. */
  flush(): BackstopResult {
    if (this.hit) return { unsafe: false };
    const result = this.screen(this.text.slice(this.passed));
    if (!result.unsafe) this.passed = this.text.length;
    return result;
  }

  private screen(chunk: string): BackstopResult {
    if (!chunk.trim() || !containsUnsafeCoachAdvice(chunk)) {
      return { unsafe: false };
    }
    this.hit = true;
    return { unsafe: true, sentence: chunk.trim() };
  }
}

interface ReplyState {
  backstop: SentenceBackstop;
  /** A scripted line (`ocr_kind` set): not screened, not stored. */
  scripted: boolean;
  /** The backstop stopped this reply. */
  stopped: boolean;
}

const replies = new WeakMap<object, Map<string, ReplyState>>();

function replyState(session: VoiceSession, responseId: string): ReplyState {
  let map = replies.get(session);
  if (!map) {
    map = new Map();
    replies.set(session, map);
  }
  let state = map.get(responseId);
  if (!state) {
    state = {
      backstop: new SentenceBackstop(),
      scripted: false,
      stopped: false,
    };
    map.set(responseId, state);
  }
  return state;
}

function errorKind(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

function stop(session: VoiceSession, responseId: string, state: ReplyState) {
  state.stopped = true;
  dropToolReply(session, responseId);
}

/** response.created (the server's own replies): marks the scripted lines. */
export function noteReplyStarted(
  session: VoiceSession,
  event: ResponseCreatedEvent,
): void {
  const id = event.response?.id;
  if (!id) return;
  if (session.replyKind(id)) replyState(session, id).scripted = true;
}

/** Each transcript delta: a finished unsafe sentence cancels the reply. Sync. */
export function screenDelta(
  session: VoiceSession,
  event: ResponseAudioTranscriptDeltaEvent,
): void {
  const id = event.response_id;
  if (!id) return;
  const state = replyState(session, id);
  if (state.scripted || state.stopped) return;
  if (!state.backstop.push(event.delta ?? "").unsafe) return;
  session.send({ type: "response.cancel", response_id: id });
  stop(session, id, state);
}

/**
 * The first response.done step: screens the rest of the reply and, for a
 * stopped one, speaks the hand-off with the user's words. Sync, so it runs
 * before the tool reply step.
 */
export function backstopAtDone(
  session: VoiceSession,
  event: ResponseDoneEvent,
): void {
  const id = event.response?.id;
  if (!id) return;
  const state = replyState(session, id);
  if (state.scripted || session.replyKind(id)) {
    state.scripted = true;
    return;
  }
  if (!state.stopped && state.backstop.flush().unsafe) stop(session, id, state);
  if (!state.stopped) {
    // A reply let through: the first after a card's own response reads it back.
    noteReplyDone(session, id);
    return;
  }
  const line = lastUserLine(session);
  const text = line?.text.slice(0, HANDOFF_MAX_CHARS);
  session.speakLine(VOICE_LINES.handoff, {
    ocr_kind: "handoff",
    ...(text && { ocr_text: text }),
    ...(line?.id != null && { ocr_message_id: String(line.id) }),
  });
}

/**
 * The last response.done step: writes the reply to the chat (the safe part of
 * a stopped one, without the cards it made, which are withdrawn). Storage
 * errors are logged by kind and never reach the call.
 */
export async function recordAtDone(
  session: VoiceSession,
  event: ResponseDoneEvent,
): Promise<void> {
  const id = event.response?.id;
  if (!id) return;
  const state = replyState(session, id);
  replies.get(session)?.delete(id);
  if (state.scripted) return;

  if (state.stopped) {
    try {
      await withdrawCardsOf(session, id);
    } catch (error) {
      logger.warn(
        { sessionId: session.sessionId, kind: errorKind(error) },
        "coach voice card not withdrawn",
      );
    }
  }
  // backstopAtDone flushed the reply: a passed one is safe text in full.
  const transcript = state.backstop.safeText;
  // A reply that only called tools says nothing: its cards ride on the
  // spoken reply that follows.
  if (!transcript && !state.stopped) return;
  try {
    await recordAssistantReply(session, {
      transcript,
      blocks: takeCardBlocks(session),
      responseId: id,
    });
  } catch (error) {
    logger.warn(
      { sessionId: session.sessionId, kind: errorKind(error) },
      "coach voice reply not stored",
    );
  }
}
