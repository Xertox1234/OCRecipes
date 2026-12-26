/**
 * The assistant bubble is one `accessible` element (VoiceOver reads the whole
 * reply as one stop), and on iOS an accessible element swallows its children —
 * so the visual "Read aloud" button is touch-only and the row offers speaking
 * as a custom accessibility action instead (VoiceOver rotor / TalkBack
 * actions menu).
 */
export const SPEAK_ACTION = "speak";

export function getSpeakAccessibilityActions(
  canSpeak: boolean,
  isSpeaking: boolean,
): { name: string; label: string }[] | undefined {
  if (!canSpeak) return undefined;
  return [
    {
      name: SPEAK_ACTION,
      label: isSpeaking ? "Stop reading aloud" : "Read aloud",
    },
  ];
}

export function handleSpeakAccessibilityAction(
  actionName: string,
  onSpeak: (() => void) | undefined,
): void {
  if (actionName === SPEAK_ACTION) onSpeak?.();
}

/**
 * The thumbs on a Coach reply (Coach v2 step 1), as actions on the same row:
 * the row is one accessible element, so a screen reader rates the reply it is
 * on without hunting for the buttons below it. `undefined`: no thumbs.
 */
export const RATE_UP_ACTION = "rateUp";
export const RATE_DOWN_ACTION = "rateDown";

export function getRateAccessibilityActions(
  rating: "up" | "down" | null | undefined,
): { name: string; label: string }[] {
  if (rating === undefined) return [];
  return [
    {
      name: RATE_UP_ACTION,
      label: rating === "up" ? "Remove helpful rating" : "Rate helpful",
    },
    {
      name: RATE_DOWN_ACTION,
      label:
        rating === "down" ? "Remove not helpful rating" : "Rate not helpful",
    },
  ];
}

export function handleRateAccessibilityAction(
  actionName: string,
  onRate: ((rating: "up" | "down") => void) | undefined,
): void {
  if (actionName === RATE_UP_ACTION) onRate?.("up");
  else if (actionName === RATE_DOWN_ACTION) onRate?.("down");
}

export const COPY_ACTION = "copy";

/** The reply row's actions: Read aloud, the thumbs, Copy; none → undefined. */
export function getReplyAccessibilityActions(
  canSpeak: boolean,
  isSpeaking: boolean,
  rating: "up" | "down" | null | undefined,
  canCopy = false,
): { name: string; label: string }[] | undefined {
  const actions = [
    ...(getSpeakAccessibilityActions(canSpeak, isSpeaking) ?? []),
    ...getRateAccessibilityActions(rating),
    ...(canCopy ? [{ name: COPY_ACTION, label: "Copy" }] : []),
  ];
  return actions.length > 0 ? actions : undefined;
}
