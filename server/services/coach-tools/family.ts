import { z } from "zod";
import { allergenIds } from "@shared/constants/allergens";
import { sanitizeUserInput } from "../../lib/ai-safety";
import { storage } from "../../storage";
import { getProfileAllergies } from "../../storage/user-profiles";
import {
  addFamilyAllergyCardArgsSchema,
  addFamilyMemberCardArgsSchema,
} from "../write-cards/tool-args";
import { familyCardResult } from "../write-cards/results";
import {
  defineTool,
  type CoachToolEntry,
  type ExecuteToolOptions,
} from "./types";

const ADD_FAMILY_MEMBER_BASE =
  "Show the user a card to add one person to their family profiles, the people they plan meals for. Nothing is saved until the user taps Save on the card. Call this only when the user asks to add someone and gives their name, used exactly as given. If they give only a relation (\"my wife\") or no name, ask what to call the person; never use the relation word or make up a name. Not for the user themselves, and not for a pet. A family member's allergies go only in this tool's allergens, never in an add_allergy card, which is for the user's own allergies. The user picks each severity on the card, so never ask for or guess one.";

/** add_family_member's description for this turn's tools (A4). */
function addFamilyMemberDescription(opts: ExecuteToolOptions): string {
  const read = opts.familyRead
    ? " If you are not sure the person is new, call get_family first."
    : " You cannot see the user's existing family profiles: if asked who is in their family or about someone's allergies, say you cannot see that and point to Profile, Family, where they also change or remove someone; never guess.";
  const existing = opts.familyAllergyCard
    ? " For someone already in the family, use add_family_allergy instead."
    : opts.familyRead
      ? " To change someone already in the family, point the user to Profile, Family."
      : "";
  return ADD_FAMILY_MEMBER_BASE + read + existing;
}

// add_family_member (Coach roadmap A3; owner ruling 2026-11-27) is offered,
// and run, only for an app that can draw the family card and a plan that
// has family profiles. It sees nothing of the user's stored profiles.
const addFamilyMemberTool = defineTool({
  name: "add_family_member",
  looksUp: ["family"],
  available: (opts) => !!opts.writeCards && !!opts.familyCard,
  // Built per turn: it names get_family and add_family_allergy only when the
  // turn offers them, and keeps the "cannot see" rule when it cannot read.
  definition: (opts) => ({
    type: "function",
    function: {
      name: "add_family_member",
      description: addFamilyMemberDescription(opts),
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description:
              "The person's name, as the user gave it (1 to 50 characters).",
          },
          allergens: {
            type: "array",
            items: { type: "string", enum: [...allergenIds] },
            description:
              'The allergies the user said this person has, from these nine only. "Nuts" alone is ambiguous: ask whether they mean peanuts, tree nuts (almonds, walnuts, cashews) or both before calling. Never swap in a nearby allergen for one that is not listed: leave it out, and say in your reply that it is not recorded and can be added in Profile, Family.',
          },
        },
        required: ["name"],
      },
    },
  }),
  argsSchema: addFamilyMemberCardArgsSchema,
  run: async (args, { opts }) =>
    familyCardResult(
      await opts.onWriteCardProposal?.({ kind: "family", args }),
    ),
});

// get_family (Coach roadmap A4; owner ruling 2026-12-04) reads the people the
// user plans meals for. Never the profile note or any id; allergies only while
// the health-data consent is on record, as the family card checks. Names and
// allergen names are the user's own words, so each passes the prompt sanitizer.
const getFamilyTool = defineTool({
  name: "get_family",
  looksUp: ["family"],
  available: (opts) => !!opts.familyRead,
  definition: () => ({
    type: "function",
    function: {
      name: "get_family",
      description:
        "List the people the user plans meals for, with each person's allergies and how severe each is. Call this before suggesting food, a recipe or a meal plan when the user cooks for their family, and before add_family_allergy. Use each name exactly as stored.",
      parameters: { type: "object", properties: {} },
    },
  }),
  argsSchema: z.object({}).strict(),
  run: async (_args, { userId }) => {
    const [profiles, allergies] = await Promise.all([
      storage.getFamilyProfiles(userId),
      getProfileAllergies(userId),
    ]);
    if (profiles.length === 0) {
      return { family: [], message: "The user has no family profiles." };
    }
    const withAllergies = !!allergies?.hasHealthConsent;
    return {
      family: profiles.map((p) => ({
        name: sanitizeUserInput(p.name),
        ...(withAllergies && {
          allergies: p.allergies.map((a) => ({
            name: sanitizeUserInput(a.name),
            severity: a.severity,
          })),
        }),
      })),
      // Without consent the model is told why, so it never reads the
      // missing allergies as "none".
      ...(!withAllergies && {
        message:
          "Allergies are not shared because the user has not agreed to store health details; do not assume anyone has none.",
      }),
    };
  },
});

// add_family_allergy (Coach roadmap A4; owner ruling 2026-12-04): the family
// card's second form, for someone already in the family. Offered, and run,
// only for an app that draws it and a plan with family profiles. The model
// hears only the card's line or why there is none.
const addFamilyAllergyTool = defineTool({
  name: "add_family_allergy",
  looksUp: ["family"],
  available: (opts) => !!opts.writeCards && !!opts.familyAllergyCard,
  definition: () => ({
    type: "function",
    function: {
      name: "add_family_allergy",
      description:
        "Show the user a card that adds allergies to one person already in their family profiles. Call get_family first and use the name exactly as stored. Only the nine listed allergens; the user picks each severity on the card, never ask for or guess one. Nothing is saved until the user taps Save.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description:
              "The person's name exactly as get_family lists it (1 to 50 characters).",
          },
          allergens: {
            type: "array",
            items: { type: "string", enum: [...allergenIds] },
            description:
              'The allergies to add, from these nine only. "Nuts" alone is ambiguous: ask whether they mean peanuts, tree nuts (almonds, walnuts, cashews) or both before calling. Never swap in a nearby allergen for one that is not listed: leave it out, and say in your reply that it is not recorded and can be added in Profile, Family.',
          },
        },
        required: ["name", "allergens"],
      },
    },
  }),
  argsSchema: addFamilyAllergyCardArgsSchema,
  run: async (args, { opts }) =>
    familyCardResult(
      await opts.onWriteCardProposal?.({
        kind: "family",
        args,
        existing: true,
      }),
    ),
});

export const FAMILY_TOOLS: CoachToolEntry[] = [
  addFamilyMemberTool,
  getFamilyTool,
  addFamilyAllergyTool,
];
