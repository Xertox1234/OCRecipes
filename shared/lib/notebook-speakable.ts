/**
 * The one definition of a notebook entry the Coach may say out loud: active,
 * confirmed, and of a type the user can see (goal, preference, commitment).
 * Storage queries, the prompt builder and the reply-block filter all use it.
 */
export const SPEAKABLE_NOTEBOOK_TYPES = [
  "goal",
  "preference",
  "commitment",
] as const;

export function isSpeakableNotebookEntry(e: {
  type: string;
  status: string;
  confirmedAt: Date | null;
}): boolean {
  return (
    e.status === "active" &&
    e.confirmedAt != null &&
    (SPEAKABLE_NOTEBOOK_TYPES as readonly string[]).includes(e.type)
  );
}
