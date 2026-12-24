/**
 * The buttons on a composed card that save: plan a recipe, add its
 * ingredients to a grocery list, log a meal again (Coach v2 Phase 5). What a
 * button may do comes from the saved card; how things stand comes from now.
 */
import {
  composedCardBlockSchema,
  type ComposedButton,
  type ComposedCardBlock,
  type ComposedLeaf,
  type ComposedPart,
  type ComposedRecipeRef,
  type ComposedUsed,
} from "@shared/schemas/composed-card";
import type {
  ComposedNeedsNow,
  ComposedNeedsRequest,
  ComposedTapRequest,
} from "@shared/schemas/composed-tap";
import type { GroceryCardPayload } from "@shared/schemas/coach-write-cards";
import { civilDateString } from "../../lib/civil-date";
import { cutText } from "../../lib/cut-text";
import { storage } from "../../storage";
import type { ComposedSaveKey } from "../../storage/composed-card-saves";
import type { AfterCommit } from "../../storage/meal-plan-recipes-crud";
import { afterWriteCardSave, WriteCardEditError } from "../write-cards";
import { LISTS_OFFERED, performGrocerySave } from "../write-cards/grocery";
import { buildPlanPayload, performPlanSave } from "../write-cards/plan";
import { fireAndForget } from "../../lib/fire-and-forget";
import { groceryWords, needsFor, needsPart, toBuy } from "./needs";
import { readSources, recipeKey, type ComposedContext } from "./sources";
import { usedOf } from "./used";

/** No such button on a card of this user's: which part is missing isn't said. */
export class ComposedButtonNotFound extends Error {
  constructor() {
    super("Button not found");
    this.name = "ComposedButtonNotFound";
  }
}

type SavingButton = Extract<
  ComposedButton,
  { action: "plan_recipe" | "add_to_groceries" | "log_again" }
>;
const saves = (b: ComposedButton): b is SavingButton =>
  b.action === "plan_recipe" ||
  b.action === "add_to_groceries" ||
  b.action === "log_again";

/** What a grocery save card holds (groceryCardPayloadSchema). */
const GROCERY_MAX_ITEMS = 40;
const GROCERY_MAX_UNIT = 40;
const NEW_LIST_NAME = "Coach list";

const leavesOf = (parts: readonly ComposedPart[]): ComposedLeaf[] =>
  parts.flatMap((p) => ("parts" in p ? leavesOf(p.parts) : [p]));

async function readCard(
  at: { messageId: number; blockIndex: number },
  userId: string,
) {
  const message = await storage.getOwnReply(at.messageId, userId);
  const { blocks } = (message?.metadata ?? {}) as { blocks?: unknown };
  const { data: card } = composedCardBlockSchema.safeParse(
    Array.isArray(blocks) ? blocks[at.blockIndex] : undefined,
  );
  if (!message || !card) throw new ComposedButtonNotFound();
  return { card, conversationId: message.conversationId };
}

function findButton(card: ComposedCardBlock, id: string) {
  const onRows = leavesOf(card.parts).flatMap((p) =>
    p.part === "list"
      ? p.rows.flatMap((r) => ("button" in r && r.button ? [r.button] : []))
      : [],
  );
  return [...card.buttons, ...onRows].find((b) => b.id === id);
}

/** The recipe the card's people counter scales, if it has one. */
function counted(card: ComposedCardBlock) {
  const leaves = leavesOf(card.parts);
  const stepper = leaves.find((p) => p.part === "stepper");
  const needs = leaves.find((p) => p.part === "needs");
  return stepper && needs
    ? { recipe: needs.recipe, starts: stepper.value }
    : null;
}

/** The recipe's ingredients against the pantry as both are now. */
async function readNeeds(
  recipe: ComposedRecipeRef,
  people: number | null,
  ctx: ComposedContext,
) {
  const from = await readSources(
    {
      title: "",
      window: "7d",
      parts: [],
      buttons: [{ action: "add_to_groceries", recipe }],
    },
    ctx,
  );
  const source = from.recipes.get(recipeKey(recipe));
  if (!source?.ingredients) {
    throw new WriteCardEditError("That recipe isn't available any more.");
  }
  if (people !== null && source.servings === null) {
    throw new WriteCardEditError(
      "That recipe no longer says how many it serves.",
    );
  }
  const forPeople = people ?? source.servings;
  const rows = needsFor(source, forPeople, from.pantry);
  return { source, forPeople, rows };
}

/** The ingredients list and the buying button's words for `people`. */
export async function readNeedsNow(
  { people, ...at }: ComposedNeedsRequest,
  ctx: ComposedContext,
): Promise<ComposedNeedsNow> {
  const { card } = await readCard(at, ctx.userId);
  const on = counted(card);
  if (!on) throw new ComposedButtonNotFound();
  const { source, forPeople, rows } = await readNeeds(on.recipe, people, ctx);
  return {
    needs: needsPart(source, forPeople, rows),
    groceries: groceryWords(rows),
  };
}

type Save = Pick<
  Parameters<typeof storage.saveFromComposedCard>[0],
  "kind" | "payload"
> & { perform: Parameters<typeof storage.saveFromComposedCard>[1] };

interface SaveContext extends Required<ComposedContext> {
  afterCommit?: AfterCommit;
}

async function planSave(
  target: Extract<
    SavingButton,
    { action: "plan_recipe" }
  >["options"][number]["target"],
  ctx: SaveContext,
): Promise<Save> {
  const { recipe, date, mealType } = target;
  if (date < civilDateString(ctx.now, ctx.tz)) {
    throw new WriteCardEditError("That day is over. Ask Coach again.");
  }
  const payload = await buildPlanPayload(
    {
      rows: [{ recipe, plannedDate: date, mealType, alternatives: [] }],
    },
    ctx.userId,
  );
  return {
    kind: "plan",
    payload,
    perform: (tx, card) => performPlanSave(tx, card, {}, ctx),
  };
}

async function grocerySave(
  card: ComposedCardBlock,
  recipe: ComposedRecipeRef,
  people: number | null,
  ctx: SaveContext,
): Promise<Save> {
  const on = counted(card);
  const isCounted = on !== null && recipeKey(on.recipe) === recipeKey(recipe);
  const { rows } = await readNeeds(
    recipe,
    isCounted ? (people ?? on.starts) : null,
    ctx,
  );
  const buy = toBuy(rows);
  if (buy.length === 0) {
    throw new WriteCardEditError("You already have everything for this.");
  }
  if (buy.length > GROCERY_MAX_ITEMS) {
    throw new WriteCardEditError(
      "That's too many items to add from here. Add them from the recipe.",
    );
  }
  const lists = await storage.getGroceryLists(ctx.userId, LISTS_OFFERED);
  const payload: GroceryCardPayload = {
    items: buy.map(({ name, amount, unit }) => ({
      name,
      quantity: amount === null ? null : String(amount),
      unit: unit && cutText(unit, GROCERY_MAX_UNIT),
      ticked: true,
    })),
    lists: lists.map((l) => ({ id: l.id, title: l.title })),
    defaultListId: lists[0]?.id ?? null,
    newListName: NEW_LIST_NAME,
  };
  return {
    kind: "grocery",
    payload,
    perform: (tx, row) => performGrocerySave(tx, row, {}, ctx),
  };
}

async function logSave(logIds: number[], ctx: SaveContext): Promise<Save> {
  const entries = await storage.getEntriesToLogAgain(ctx.userId, logIds);
  if (entries.length === 0) {
    throw new WriteCardEditError("That isn't in your food log any more.");
  }
  return {
    kind: "food",
    payload: { names: entries.map((e) => e.item.productName) },
    perform: (tx) => storage.logEntriesAgain(tx, entries),
  };
}

/** Does what the button says, once; a repeated tap gets the first one's result. */
export async function tapComposedCard(
  { people, choice, ...at }: ComposedTapRequest,
  { now = new Date(), ...who }: ComposedContext & { afterCommit?: AfterCommit },
): Promise<{ status: "saved" | "already_saved"; used: ComposedUsed }> {
  const ctx = { ...who, now };
  const { userId, tz } = ctx;
  const { card, conversationId } = await readCard(at, userId);
  const button = findButton(card, at.buttonId);
  if (!button || !saves(button)) throw new ComposedButtonNotFound();
  // One set of words for each choice, or one for all of them.
  const index = button.options.length > 1 ? choice : 0;
  if (!button.options[index]) throw new ComposedButtonNotFound();

  const key: ComposedSaveKey = { ...at, choice: index };
  const answer = (
    status: "saved" | "already_saved",
    row: NonNullable<Awaited<ReturnType<typeof storage.getComposedSave>>>,
  ) => {
    // The save's own clock: `now` is when the tap came in.
    const used = usedOf(row, tz, new Date());
    if (!used) throw new Error("A composed card's save lost its button");
    return { status, used };
  };
  // Before anything is read: the recipe may have gone since it was used.
  const earlier = await storage.getComposedSave(userId, conversationId, key);
  if (earlier) return answer("already_saved", earlier);

  const { perform, ...save } =
    button.action === "plan_recipe"
      ? await planSave(button.options[index].target, ctx)
      : button.action === "add_to_groceries"
        ? await grocerySave(
            card,
            button.options[index].target.recipe,
            people,
            ctx,
          )
        : await logSave(button.options[index].target.logIds, ctx);
  const result = await storage.saveFromComposedCard(
    { userId, conversationId, key, ...save },
    perform,
  );
  if (!result) throw new ComposedButtonNotFound();
  if (result.status === "saved") {
    fireAndForget("composed-card-after-save", afterWriteCardSave(result.card));
  }
  return answer(result.status, result.card);
}
