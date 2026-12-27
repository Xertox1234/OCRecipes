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
    // Stays while typing: it is dictation like Apple's and adds to what is
    // typed (owner ruling 2026-12-15). It is also the way to stop listening
    // and to end hands-free. Only a voice call takes it away.
    showMic: !s.voiceActive,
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

/** The scan menu: the camera chooser's three sources, then the voice call. */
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

/**
 * The message list's Android importantForAccessibility while the scan menu
 * may be open. The menu is drawn in the chat, not a Modal (a Modal took the
 * keyboard on the owner's Samsung, 2026-12-15), so Android gets no focus
 * trap for free. iOS needs nothing here: the menu's accessibilityViewIsModal
 * hides its siblings. With the menu closed, the voice-call sheet's value
 * stands. Set as a prop after {...behindContentA11yProps}, which the
 * confirmation-host guard test looks for verbatim.
 */
export function behindPlusMenuA11y<T extends string | undefined>(
  sheetValue: T,
  menuOpen: boolean,
): T | "no-hide-descendants" {
  return menuOpen ? "no-hide-descendants" : sheetValue;
}
