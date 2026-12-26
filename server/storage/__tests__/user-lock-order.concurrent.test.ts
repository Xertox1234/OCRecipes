/**
 * Multi-connection test: an account delete takes the users row, then the rows
 * that hang on it. A write that held one of those rows and then needed the
 * users row (its foreign key does) would deadlock with it. This does NOT mock
 * `../../db`: the savepoint harness forces one connection, which cannot race.
 * Rows are committed and removed in `afterAll` (they cascade from the user).
 */
import crypto from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  chatConversations,
  chatMessages,
  coachNotebook,
  groceryListItems,
  groceryLists,
  mealPlanItems,
  mealPlanRecipes,
  userProfiles,
  users,
} from "@shared/schema";
import { db, pool } from "../../db";
import { createNotebookEntries } from "../coach-notebook";
import { acceptCommitment } from "../coach-notebook-memory";
import {
  createLoggedWriteCard,
  createWriteCard,
  saveWriteCard,
  undoWriteCard,
  type WriteCardTx,
} from "../coach-write-cards";
import { saveFromComposedCard } from "../composed-card-saves";
import { toggleFavouriteRecipe } from "../favourite-recipes";
import {
  addMealPlanItem,
  changeMealPlanItemSource,
  createMealPlanConfirmLog,
} from "../meal-plan-items";
import { addTickedGroceryItemsToPantry } from "../pantry";
import { getUserGoals } from "../users";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const id of createdUserIds) {
    await db.delete(users).where(eq(users.id, id));
  }
  await pool.end();
});

const dinner = (userId: string) => ({
  userId,
  plannedDate: "2026-12-26",
  mealType: "dinner",
});

async function userWithCard() {
  const tag = crypto.randomUUID();
  const [user] = await db
    .insert(users)
    .values({
      username: `lock_order_${tag}`,
      email: `lock_order_${tag}@test.invalid`,
      password: "hashed_password_placeholder",
    })
    .returning({ id: users.id });
  createdUserIds.push(user.id);
  await db
    .insert(userProfiles)
    .values({ userId: user.id, healthDataConsentAt: new Date() });
  const [chat] = await db
    .insert(chatConversations)
    .values({ userId: user.id, title: "t", type: "coach" })
    .returning({ id: chatConversations.id });
  const { card } = await createWriteCard({
    userId: user.id,
    conversationId: chat.id,
    kind: "food",
    payload: {},
  });
  const [reply] = await db
    .insert(chatMessages)
    .values({ conversationId: chat.id, role: "assistant", content: "Soup?" })
    .returning({ id: chatMessages.id });
  const [recipe] = await db
    .insert(mealPlanRecipes)
    .values({ userId: user.id, title: "Soup" })
    .returning({ id: mealPlanRecipes.id });
  const [planned] = await db
    .insert(mealPlanItems)
    .values({ ...dinner(user.id), recipeId: recipe.id })
    .returning({ id: mealPlanItems.id });
  const [list] = await db
    .insert(groceryLists)
    .values({
      userId: user.id,
      title: "t",
      dateRangeStart: "2026-12-26",
      dateRangeEnd: "2026-12-27",
    })
    .returning({ id: groceryLists.id });
  await db
    .insert(groceryListItems)
    .values({ groceryListId: list.id, name: "Leeks", isChecked: true });
  return {
    recipeId: recipe.id,
    plannedId: planned.id,
    listId: list.id,
    userId: user.id,
    conversationId: chat.id,
    cardId: card.id,
    messageId: reply.id,
  };
}
type Made = Awaited<ReturnType<typeof userWithCard>>;

const note = (userId: string) => ({
  userId,
  type: "insight" as const,
  content: "Likes soup",
  status: "active" as const,
  dedupeKey: crypto.randomUUID(),
});
/** What a save does under the card: a row that points at the user. */
const addRow = (userId: string) => async (tx: WriteCardTx) => {
  await tx.insert(coachNotebook).values(note(userId));
  return {};
};

const WRITES: [name: string, run: (made: Made) => Promise<unknown>][] = [
  [
    "createNotebookEntries",
    ({ userId }) =>
      createNotebookEntries([note(userId)], { turnStart: new Date() }),
  ],
  [
    "acceptCommitment",
    ({ userId }) =>
      acceptCommitment(userId, { title: "Eat soup", followUpDate: null }),
  ],
  [
    "createWriteCard",
    ({ userId, conversationId }) =>
      createWriteCard({ userId, conversationId, kind: "food", payload: {} }),
  ],
  [
    "createLoggedWriteCard",
    ({ userId, conversationId }) =>
      createLoggedWriteCard(
        { userId, conversationId, kind: "food", payload: {} },
        addRow(userId),
      ),
  ],
  [
    "saveWriteCard",
    ({ userId, cardId }) => saveWriteCard(cardId, userId, addRow(userId)),
  ],
  [
    "saveFromComposedCard",
    ({ userId, conversationId, messageId }) =>
      saveFromComposedCard(
        {
          userId,
          conversationId,
          kind: "food",
          payload: {},
          key: { messageId, blockIndex: 0, buttonId: "log", choice: 0 },
        },
        addRow(userId),
      ),
  ],
  [
    "addTickedGroceryItemsToPantry",
    ({ userId, listId }) => addTickedGroceryItemsToPantry(listId, userId),
  ],
  [
    "addMealPlanItem",
    ({ userId, recipeId }) => addMealPlanItem({ ...dinner(userId), recipeId }),
  ],
  [
    "changeMealPlanItemSource",
    ({ userId, plannedId }) =>
      changeMealPlanItemSource(plannedId, userId, {
        recipe: { userId, title: "Stew" },
        ingredients: [],
      }),
  ],
  [
    "createMealPlanConfirmLog",
    ({ userId, plannedId }) => createMealPlanConfirmLog(plannedId, userId),
  ],
  [
    "toggleFavouriteRecipe",
    ({ userId, recipeId }) =>
      toggleFavouriteRecipe(userId, recipeId, "mealPlan"),
  ],
];

/** Starts `write` while the account is being deleted; both must end. */
async function duringDelete(made: Made, write: () => Promise<unknown>) {
  const deleting = await pool.connect();
  try {
    await deleting.query("BEGIN");
    await deleting.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [
      made.userId,
    ]);
    const { rows: self } = await deleting.query<{ pid: number }>(
      "SELECT pg_backend_pid() AS pid",
    );
    const written = write().catch(() => undefined);
    await vi.waitFor(
      async () => {
        const { rows } = await pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
          [self[0].pid],
        );
        expect(rows.length).toBeGreaterThan(0);
      },
      { timeout: 5_000 },
    );
    // Each fails at once if the waiting write holds the row.
    await deleting.query(
      "SELECT 1 FROM user_profiles WHERE user_id = $1 FOR UPDATE NOWAIT",
      [made.userId],
    );
    await deleting.query(
      "SELECT 1 FROM coach_write_cards WHERE user_id = $1 FOR UPDATE NOWAIT",
      [made.userId],
    );
    await deleting.query(
      "SELECT 1 FROM chat_messages WHERE id = $1 FOR UPDATE NOWAIT",
      [made.messageId],
    );
    await deleting.query(
      "SELECT 1 FROM meal_plan_recipes WHERE user_id = $1 FOR UPDATE NOWAIT",
      [made.userId],
    );
    await deleting.query(
      "SELECT 1 FROM meal_plan_items WHERE user_id = $1 FOR UPDATE NOWAIT",
      [made.userId],
    );
    await deleting.query(
      "SELECT 1 FROM grocery_list_items WHERE grocery_list_id = $1 FOR UPDATE NOWAIT",
      [made.listId],
    );
    await deleting.query("DELETE FROM users WHERE id = $1", [made.userId]);
    await deleting.query("COMMIT");
    await written;
  } finally {
    // Ends a transaction a failed check left open; a no-op after COMMIT.
    await deleting.query("ROLLBACK");
    deleting.release();
  }
}

describe("writes during an account delete: concurrent multi-connection safety", () => {
  it.each(WRITES)("%s holds nothing while it waits", async (_name, run) => {
    const made = await userWithCard();
    await duringDelete(made, () => run(made));
  });

  it("undoWriteCard holds nothing while it waits", async () => {
    const made = await userWithCard();
    await saveWriteCard(made.cardId, made.userId, async () => ({}));
    await duringDelete(made, () =>
      undoWriteCard(made.cardId, made.userId, async (tx) => {
        await getUserGoals(made.userId, tx, { forUpdate: true });
      }),
    );
  });
});

describe("saveWriteCard with the goals locked: concurrent multi-connection safety", () => {
  // Both taps hold the users row together. A stronger lock on it inside the
  // save would wait for the second tap, which waits for the first.
  it("lets a double tap finish", async () => {
    const { userId, cardId } = await userWithCard();
    const save = () =>
      saveWriteCard(cardId, userId, async (tx) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        await getUserGoals(userId, tx, { forUpdate: true });
        return {};
      });
    const results = await Promise.all([save(), save()]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "already_saved",
      "saved",
    ]);
  });
});
