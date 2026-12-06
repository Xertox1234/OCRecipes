import type {
  Allergy,
  CoachWriteCard,
  CoachWriteCardSavedRefs,
} from "@shared/schema";
import {
  allergenWord,
  familyEditsSchema,
  type FamilyCardEdits,
  type FamilyCardPayload,
} from "@shared/schemas/coach-write-cards";
import { MAX_FAMILY_PROFILES } from "@shared/types/family";
import {
  addFamilyAllergiesIn,
  createFamilyProfileIn,
  deleteFamilyProfileIfUnchanged,
  getFamilyProfiles,
  removeFamilyAllergiesIfUnchanged,
} from "../../storage/family-profiles";
import { getProfileAllergies } from "../../storage/user-profiles";
import { getEffectiveTierForUser } from "../../storage/subscription-status";
import { TIER_FEATURES } from "@shared/types/premium";
import type { WriteCardTx } from "../../storage/coach-write-cards";
import { sanitizeUserInput } from "../../lib/ai-safety";
import { WriteCardEditError } from "./errors";
import { savableCardPayload } from "./payload";
import type {
  AddFamilyAllergyCardArgs,
  AddFamilyMemberCardArgs,
  FamilyCardRefusal,
} from "./tool-args";

export {
  addFamilyAllergyCardArgsSchema,
  addFamilyMemberCardArgsSchema,
  type AddFamilyAllergyCardArgs,
  type AddFamilyMemberCardArgs,
} from "./tool-args";

/**
 * The family card (Coach roadmap A3; owner ruling 2026-11-27): adds one
 * family member the user named in the chat, with the rules the Family
 * screen keeps (at most eight people, allergies only with the health-data
 * agreement). Stored profiles are read here to check those rules and never
 * leave the server: the model hears only why a card was not made (the
 * family is full, or the allergies need consent). Whether a name is already
 * taken is checked at save, so the model never learns which names exist.
 *
 * Its add-an-allergy variant (A4; owner ruling 2026-12-04) carries a
 * `profileId`: allergies for someone already in the family, whom the Coach
 * read with get_family.
 */

/** No card, and why (the tool tells the model the reason, nothing more). */
export class FamilyCardRefused extends WriteCardEditError {
  constructor(readonly reason: FamilyCardRefusal) {
    super(`No family card: ${reason}.`);
    this.name = "FamilyCardRefused";
  }
}

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export async function buildFamilyPayload(
  args: AddFamilyMemberCardArgs,
  userId: string,
): Promise<FamilyCardPayload> {
  const allergens = [...new Set(args.allergens)];
  const profiles = await getFamilyProfiles(userId);
  if (profiles.length >= MAX_FAMILY_PROFILES) {
    throw new FamilyCardRefused("limit");
  }
  if (
    allergens.length > 0 &&
    !(await getProfileAllergies(userId))?.hasHealthConsent
  ) {
    throw new FamilyCardRefused("consent");
  }
  return { name: args.name.trim(), allergens };
}

/**
 * The add-an-allergy card (A4): the Coach names someone get_family listed,
 * matched trimmed and in any case, never by prefix. The card holds that
 * profile's id and stored name, and only the allergens the person does not
 * have yet. Consent is checked first, so a refusal never reflects stored
 * allergies without it.
 */
export async function buildFamilyAllergyPayload(
  args: AddFamilyAllergyCardArgs,
  userId: string,
): Promise<FamilyCardPayload> {
  if (!(await getProfileAllergies(userId))?.hasHealthConsent) {
    throw new FamilyCardRefused("consent");
  }
  const matches = (await getFamilyProfiles(userId)).filter((p) =>
    sameName(p.name, args.name),
  );
  if (matches.length === 0) throw new FamilyCardRefused("no_match");
  if (matches.length > 1) throw new FamilyCardRefused("ambiguous");
  const [person] = matches;
  // Trimmed and in any case, as the allergy card compares stored names.
  const held = new Set(
    person.allergies.map((a) => a.name.trim().toLowerCase()),
  );
  const allergens = [...new Set(args.allergens)].filter((id) => !held.has(id));
  if (allergens.length === 0) throw new FamilyCardRefused("nothing_new");
  return { profileId: person.id, name: person.name, allergens };
}

/** Strict parse, with a picked severity for every allergen on the card. */
function parseFamilyEdits(
  p: FamilyCardPayload,
  raw: unknown,
): ("mild" | "moderate" | "severe")[] {
  const parsed = familyEditsSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new WriteCardEditError("These changes can't be saved.");
  }
  const severities = parsed.data.severities ?? [];
  if (
    severities.length !== p.allergens.length ||
    severities.some((s) => s === null)
  ) {
    throw new WriteCardEditError("Choose how severe each allergy is.");
  }
  return severities as ("mild" | "moderate" | "severe")[];
}

export async function performFamilySave(
  tx: WriteCardTx,
  card: CoachWriteCard,
  rawEdits: unknown,
  ctx: { userId: string },
): Promise<CoachWriteCardSavedRefs> {
  const payload = savableCardPayload(card, "family");
  const severities = parseFamilyEdits(payload, rawEdits);
  // The plan as it is now, as the Family screen checks it: a card can
  // outlive the subscription. Undo is not gated.
  const tier = await getEffectiveTierForUser(ctx.userId, tx);
  if (!TIER_FEATURES[tier].familyProfiles) {
    throw new WriteCardEditError(
      "Your plan no longer includes family profiles.",
    );
  }
  if (payload.allergens.length > 0) {
    // The agreement as it is now: it can be withdrawn after the card is made.
    const profile = await getProfileAllergies(ctx.userId, tx, {
      forUpdate: true,
    });
    if (!profile?.hasHealthConsent) {
      throw new WriteCardEditError(
        "Agree to store health details in your dietary profile first.",
      );
    }
  }
  const allergies = payload.allergens.map((name, i) => ({
    name,
    severity: severities[i],
  }));
  if (payload.profileId !== undefined) {
    return saveFamilyAllergies(
      tx,
      payload.profileId,
      payload.name,
      allergies,
      ctx,
    );
  }
  // A nested transaction only to reach the full transaction client the
  // family storage needs (its advisory lock is held until the card's own
  // transaction commits), as the pantry card does.
  const created = await tx.transaction(async (inner) => {
    const made = await createFamilyProfileIn(inner, ctx.userId, {
      name: payload.name,
      allergies,
      note: null,
    });
    if (made === "limit") return made;
    // Under the family lock the create took: a name added meanwhile (on the
    // Family screen, or by another card) is seen. The user hears it on the
    // card; the model is never told which names exist.
    const others = (await getFamilyProfiles(ctx.userId, inner)).filter(
      (p) => p.id !== made.id,
    );
    if (others.some((p) => sameName(p.name, payload.name))) {
      throw new WriteCardEditError(
        `${payload.name} is already in your family.`,
      );
    }
    return made;
  });
  if (created === "limit") {
    throw new WriteCardEditError(
      `You can add up to ${MAX_FAMILY_PROFILES} people.`,
    );
  }
  return {
    familyAdded: { id: created.id, name: created.name, allergies },
  };
}

/**
 * The add-an-allergy save (A4): appends to the profile the card was built
 * for, by id, so a rename since is fine. A person deleted since fails with
 * nothing written. An allergy added on the Family screen since is left as
 * the user set it and kept out of the saved refs, so Undo never removes it.
 */
async function saveFamilyAllergies(
  tx: WriteCardTx,
  profileId: number,
  name: string,
  allergies: Allergy[],
  ctx: { userId: string },
): Promise<CoachWriteCardSavedRefs> {
  // The same nested transaction as the create: the row lock is held until
  // the card's own transaction commits.
  const added = await tx.transaction((inner) =>
    addFamilyAllergiesIn(inner, ctx.userId, profileId, allergies),
  );
  if (added === "gone") {
    throw new WriteCardEditError(`${name} is no longer in your family.`);
  }
  if (added === "full") {
    throw new WriteCardEditError(
      `${name} has too many allergies listed to add more. Remove some in Profile, Family first.`,
    );
  }
  if (added.length === 0) {
    throw new WriteCardEditError(`${name} already has these allergies.`);
  }
  return { familyAllergiesAdded: { id: profileId, name, allergies: added } };
}

/**
 * Removes the person this card added, only while they are exactly as saved
 * and have no planned meals (deleting a profile takes its meals with it).
 * Someone the user has changed or planned for since is kept. The
 * add-an-allergy card takes back only its own allergies, never the person.
 */
export async function revertFamilySave(
  tx: WriteCardTx,
  card: CoachWriteCard,
): Promise<void> {
  const allergiesAdded = card.savedRefs?.familyAllergiesAdded;
  if (allergiesAdded) {
    await removeFamilyAllergiesIfUnchanged(
      tx,
      card.userId,
      allergiesAdded.id,
      allergiesAdded.allergies,
    );
    return;
  }
  const added = card.savedRefs?.familyAdded;
  if (!added) return;
  await deleteFamilyProfileIfUnchanged(tx, card.userId, added);
}

/**
 * The live card for the prompt: the name and allergens on the card. Never
 * the severities, which only the user chooses.
 */
export function describeFamily(
  p: FamilyCardPayload,
  _e: FamilyCardEdits,
): string {
  if (p.profileId !== undefined) {
    // The stored name is the user's own text, not the model's: sanitize it
    // for the prompt as get_family does.
    return `${sanitizeUserInput(p.name)}: add ${p.allergens.map(allergenWord).join(", ")}`;
  }
  return p.allergens.length === 0
    ? `${p.name}, no allergies`
    : `${p.name}, allergies: ${p.allergens.map(allergenWord).join(", ")}`;
}
