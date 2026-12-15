/**
 * What the Coach's message box shows (coach sheet slice 3, owner pick C,
 * 2026-12-15): "+" on the left, a quiet mic in the field and ONE orange
 * button, hands-free at rest and Send while typing.
 */

export interface ComposerState {
  /** Coach Pro's voice: the mic and hands-free are its features. */
  isCoachPro: boolean;
  /** The field holds text (typed, or the mic's live transcript). */
  hasDraft: boolean;
  /** Coach Pro's mic is listening. */
  isListening: boolean;
  screenReaderEnabled: boolean;
  /** Hands-free is not running. */
  handsFreeOff: boolean;
  /** A realtime voice call is connecting or live. */
  voiceActive: boolean;
}

export interface ComposerControls {
  showMic: boolean;
  /** "none": an empty field where hands-free is not offered. */
  orange: "hands-free" | "send" | "none";
}

export function composerControls(s: ComposerState): ComposerControls {
  // The free plan keeps today's box: its own dictation mic and Send. (The
  // "+" follows the camera's own Coach Pro gate, in the chat.)
  if (!s.isCoachPro) return { showMic: false, orange: "send" };
  return {
    // Steps aside while typing, but not while it is the way to stop: the
    // live transcript fills the field, and the mic also ends hands-free.
    showMic:
      !s.voiceActive && (!s.hasDraft || s.isListening || !s.handsFreeOff),
    // Hands-free is hidden from screen readers (the loop talks over them).
    // Where it is not offered, an empty field shows no button rather than a
    // dimmed Send.
    orange: s.hasDraft
      ? "send"
      : !s.screenReaderEnabled && s.handsFreeOff && !s.voiceActive
        ? "hands-free"
        : "none",
  };
}

export type PlusMenuItem = "camera" | "library" | "scan" | "voice-call";

/** The "+" menu: the camera chooser's three sources, then the voice call. */
export function plusMenuItems(opts: {
  canScan: boolean;
  showVoiceCall: boolean;
}): PlusMenuItem[] {
  const items: PlusMenuItem[] = ["camera", "library"];
  if (opts.canScan) items.push("scan");
  if (opts.showVoiceCall) items.push("voice-call");
  return items;
}

/**
 * The opening brief's check-in answers show only while the field is focused
 * (owner: "they can appear when I click the text area"). With a screen reader
 * they always show: a control that appears only on focus is one it cannot
 * find.
 */
export function briefAnswersVisible(s: {
  fieldFocused: boolean;
  screenReaderEnabled: boolean;
}): boolean {
  return s.fieldFocused || s.screenReaderEnabled;
}
