import type { AppTheme } from "@/constants/accents";

/**
 * A suggestion's words, and the outline it needs when your colour is the
 * text's own (lemon, all black): without one it reads as part of the reply.
 */
export function suggestionColors(
  theme: Pick<AppTheme, "link" | "linkLooksLikeText">,
): { text: string; outline: string | null } {
  return {
    text: theme.link,
    outline: theme.linkLooksLikeText ? theme.link : null,
  };
}
