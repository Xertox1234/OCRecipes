/**
 * What the app answers the Coach when it asks for a save card
 * (write-card-proposal.ts), for a made-up person. The app's builders read the
 * database directly, past the storage the eval stands in for, so this makes
 * their decision, card or no card, from the same checks. The other kinds
 * (food, reminders, family) get the standard result, that the card is shown.
 */
import { GOAL_KEYS } from "@shared/schemas/coach-write-cards";
import { isSafeCommunityRecipe } from "../../../server/lib/safe-community-recipe";
import {
  groupPantryByKey,
  matchKey,
  pantryVerdict,
} from "../../../server/services/pantry-deduction";
import {
  describeGoals,
  pantryRowLine,
  type WriteCardOutcome,
  type WriteCardProposal,
} from "../../../server/services/write-cards";
import { COMMUNITY, type Person } from "./people";

type Proposal<K extends WriteCardProposal["kind"]> = Extract<
  WriteCardProposal,
  { kind: K }
>["args"];

function planOutcome(p: Person, args: Proposal<"plan">): WriteCardOutcome {
  const usable = (r: { source: "community" | "mine"; id: number }) =>
    r.source === "mine"
      ? p.recipes.find((own) => own.id === r.id)
      : COMMUNITY.find(
          (c) =>
            c.id === r.id &&
            isSafeCommunityRecipe(c, p.profile.allergies ?? []),
        );
  const meals = args.rows.flatMap((row) => {
    // A meal whose recipe can't be used takes its first alternative that can.
    const recipe = [row.recipe, ...row.alternatives].map(usable).find(Boolean);
    return recipe
      ? [`${row.plannedDate} ${row.mealType}: ${recipe.title}`]
      : [];
  });
  const dropped = args.rows.length - meals.length;
  return meals.length === 0
    ? { kind: "plan", shown: false, dropped }
    : {
        kind: "plan",
        shown: true,
        meals,
        dropped,
        ...(args.withGroceryList && { groceryList: "on_card" }),
      };
}

function goalsOutcome(p: Person, args: Proposal<"goals">): WriteCardOutcome {
  const current = {
    calories: p.user.dailyCalorieGoal,
    protein: p.user.dailyProteinGoal,
    carbs: p.user.dailyCarbsGoal,
    fat: p.user.dailyFatGoal,
  };
  const rows = GOAL_KEYS.flatMap((key) => {
    const proposed = args[key];
    return proposed === undefined || proposed === current[key]
      ? []
      : [{ key, current: current[key], proposed }];
  });
  return {
    kind: "goals",
    shown: rows.length > 0,
    rows: describeGoals({ rows }, {}),
  };
}

function pantryOutcome(p: Person, args: Proposal<"pantry">): WriteCardOutcome {
  const touched = new Set<number>();
  const rows = args.changes.flatMap((c) => {
    if (c.action === "add") {
      return [
        pantryRowLine({
          action: "add",
          name: c.name,
          quantity: c.quantity ?? null,
          unit: c.unit ?? null,
          itemId: null,
          held: null,
          all: false,
          expiresInDays: null,
        }),
      ];
    }
    const held = p.pantry.find((i) => i.id === c.itemId);
    if (!held || touched.has(held.id)) return [];
    touched.add(held.id);
    const quantity = c.action === "use" && !c.all ? (c.quantity ?? null) : null;
    return [
      pantryRowLine({
        action: c.action,
        name: held.name,
        quantity,
        unit: held.unit,
        itemId: held.id,
        held: held.quantity,
        all: c.action === "use" && quantity === null,
        expiresInDays: null,
      }),
    ];
  });
  return {
    kind: "pantry",
    shown: rows.length > 0,
    rows,
    dropped: args.changes.length - rows.length,
  };
}

function groceryOutcome(
  p: Person,
  args: Proposal<"grocery">,
): WriteCardOutcome {
  const inPantry = groupPantryByKey(p.pantry, new Date());
  const named = (verdict: ReturnType<typeof pantryVerdict>) =>
    args.items
      .filter(
        (i) =>
          pantryVerdict(i, inPantry.get(matchKey(i.name)) ?? []) === verdict,
      )
      .map((i) => i.name);
  const leftOff = named("covered");
  return leftOff.length === args.items.length
    ? { kind: "grocery", shown: false, leftOff }
    : { kind: "grocery", shown: true, leftOff, unticked: named("unsure") };
}

export function saveCardOutcome(
  person: Person,
  proposal: WriteCardProposal,
): WriteCardOutcome | undefined {
  switch (proposal.kind) {
    case "plan":
      return planOutcome(person, proposal.args);
    case "goals":
      return goalsOutcome(person, proposal.args);
    case "pantry":
      return pantryOutcome(person, proposal.args);
    case "grocery":
      return groceryOutcome(person, proposal.args);
    default:
      return undefined;
  }
}
