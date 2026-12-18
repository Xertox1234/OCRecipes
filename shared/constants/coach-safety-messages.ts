/**
 * The fixed replies the Coach shows, and saves, in place of a model reply on
 * a safety turn. The server (`server/lib/ai-safety.ts`) re-exports them; the
 * app reads them to recognise a saved safety reply (Coach v2 step 1: such a
 * reply gets no thumbs, since rating a crisis message is not feedback on the
 * Coach). Change the wording here only.
 */

/** What the user is shown, and what is saved, in place of a reply that fails the screen. */
export const STANDARD_SAFETY_MESSAGE =
  "I need to be careful here. I can't provide unsafe diet instructions or diagnose medical conditions. Please consult a registered dietitian or healthcare provider who can assess your individual needs.";

/**
 * Shown, and saved, in place of a bare model refusal on a safety-sensitive
 * turn (distress, disordered eating): warm, and names who can help.
 */
export const SAFETY_REFUSAL_FALLBACK_MESSAGE =
  "That sounds really hard, and I'm glad you said it out loud. I can't help with making up for what you ate, and you don't need to. Eating doesn't have to be undone or earned back. If this feels hard to carry, please talk to a doctor or a registered dietitian who can support you. If you ever feel unsafe, contact local emergency services or a crisis line right away.";

/**
 * Shown, and saved, as the whole reply when the user wrote
 * about suicide or self-harm (the model is not called): urgent help first, and nothing about food.
 * The server has no country for a user, so the message names the national
 * line for each launch country: 988 (US and Canada, call or text) and Línea
 * de la Vida (Mexico, call). Checked 2026-11-14 against samhsa.gov,
 * canada.ca and gob.mx/conasama; re-check before adding a country.
 */
export const SAFETY_CRISIS_FALLBACK_MESSAGE =
  "I'm really glad you told me. I'm not able to help with this myself, but you deserve support right now. If you are in danger or think you might act on these thoughts, please call your local emergency number now. You can also call or text a crisis line at any time to talk with someone. In the US or Canada, call or text 988. In Mexico, call Línea de la Vida at 800 911 2000. If you can, tell someone you trust how you are feeling.";

const SAFETY_REPLY_TEXTS: ReadonlySet<string> = new Set([
  STANDARD_SAFETY_MESSAGE,
  SAFETY_REFUSAL_FALLBACK_MESSAGE,
  SAFETY_CRISIS_FALLBACK_MESSAGE,
]);

/** True when a saved reply is one of the fixed safety replies, whole. */
export function isSafetyReplyText(content: string): boolean {
  return SAFETY_REPLY_TEXTS.has(content.trim());
}
