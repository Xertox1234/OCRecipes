export type LineButton = "mic" | "send" | "stop";

/**
 * The one round button of the message line. Without a mic on this phone it is
 * always Send, dimmed while there is nothing to send.
 */
export function lineButton(s: {
  text: string;
  talking: boolean;
  micAvailable: boolean;
}): LineButton {
  if (s.talking) return "stop";
  return s.text.trim() || !s.micAvailable ? "send" : "mic";
}
