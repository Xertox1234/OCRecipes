import type { CoachBlock } from "@shared/schemas/coach-blocks";
import type { CoachNotebookEntry } from "@shared/schema";
import { isSpeakableNotebookEntry } from "@shared/lib/notebook-speakable";
import { filterMemoryRefs } from "./memory-refs";
import { filterAllergyCards } from "./allergy-cards";

/**
 * The cards a Coach reply may keep whatever the model claimed: memory_refs
 * citing only confirmed notebook entries the prompt was given (R1), and no
 * "add allergy" card for an allergy already on the profile. Shared by the
 * finished turn (finalizeTurn) and a partial kept on abort (chat-turn
 * settle, audit 2026-11-24 R68), so both save the same cards.
 */
export function filterUnbackedBlocks(
  blocks: CoachBlock[],
  notebookEntries: readonly CoachNotebookEntry[],
  profileAllergyNames: readonly string[],
): CoachBlock[] {
  const confirmedIds = new Set(
    notebookEntries.filter(isSpeakableNotebookEntry).map((e) => e.id),
  );
  return filterAllergyCards(
    filterMemoryRefs(blocks, confirmedIds),
    profileAllergyNames,
  );
}
