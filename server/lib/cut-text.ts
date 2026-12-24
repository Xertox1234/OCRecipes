/**
 * The first `max` UTF-16 units of `text`, never ending on half an emoji:
 * Postgres jsonb refuses one, and the row holding it is lost.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  const endsOnHighSurrogate = last >= 0xd800 && last <= 0xdbff;
  return text.slice(0, endsOnHighSurrogate ? max - 1 : max);
}
