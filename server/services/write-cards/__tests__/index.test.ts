import { describe, it, expect, vi } from "vitest";
import type { WriteCardTx } from "../../../storage/coach-write-cards";
import { createMockCoachWriteCard } from "../../../__tests__/factories";

vi.mock("../food", async (orig) => ({
  ...(await orig<typeof import("../food")>()),
  performFoodSave: vi.fn(async () => ({ scannedItemIds: [1] })),
}));

const {
  describeLiveCard,
  performWriteCardSave,
  writeCardReceiptFor,
  WriteCardEditError,
} = await import("../index");
const food = await import("../food");

const foodCard = createMockCoachWriteCard({
  kind: "food",
  payload: {
    items: [
      {
        name: "large egg",
        unitLabel: "egg",
        perUnit: { calories: 72, protein: 6, carbs: 0, fat: 5 },
        count: 2,
        source: "lookup",
      },
      {
        name: "slice whole-wheat toast",
        unitLabel: "slice",
        perUnit: { calories: 82, protein: 4, carbs: 14, fat: 1 },
        count: 1,
        source: "estimate",
      },
    ],
    mealType: "breakfast",
    day: "today",
  },
});

const groceryCard = createMockCoachWriteCard({
  kind: "grocery",
  payload: {
    items: [
      { name: "Spinach", quantity: "1", unit: "bag", ticked: true },
      { name: "Ginger", quantity: null, unit: null, ticked: false },
    ],
    lists: [{ id: 7, title: "Weekly shop" }],
    defaultListId: 7,
    newListName: "Lentil stew",
  },
});

const ref = (title: string) => ({
  source: "community" as const,
  id: 1,
  title,
  calories: 500,
  protein: 40,
});
const planCard = createMockCoachWriteCard({
  kind: "plan",
  payload: {
    rows: [
      {
        plannedDate: "2026-11-09",
        mealType: "dinner",
        recipe: ref("Chicken shawarma bowl"),
        alternatives: [ref("Turkey chili")],
        alreadyPlanned: null,
      },
    ],
    shoppingListId: null,
  },
});

const tx = {} as WriteCardTx;

describe("describeLiveCard", () => {
  it("describes the food card with its numbers", () => {
    expect(describeLiveCard(foodCard)).toBe(
      "Card on screen (food, not saved): 2 × large egg (72 cal each), 1 × slice whole-wheat toast (82 cal each); Breakfast; today. To change it, call log_food_item again with the full updated contents.",
    );
  });

  it("describeLiveCard applies edits", () => {
    const edited = { ...foodCard, edits: { counts: [3, 1], day: "yesterday" } };
    expect(describeLiveCard(edited)).toContain("3 × large egg");
    expect(describeLiveCard(edited)).toContain("; yesterday.");
  });

  it("names a meal photo's portion and cooking oil", () => {
    const photo = {
      ...foodCard,
      payload: { ...(foodCard.payload as object), fromPhoto: true },
      edits: { portion: 1.5, cookingOil: "little" },
    };
    const line = describeLiveCard(photo);
    expect(line).toContain("; 1.5 × the whole meal");
    expect(line).toContain("; plus 1 tsp cooking oil (40 cal each)");
  });

  it("describes the grocery card's ticked items and list", () => {
    expect(describeLiveCard(groceryCard)).toBe(
      "Card on screen (grocery list, not saved): Spinach (1 bag) — ticked; Ginger — unticked; list: Weekly shop. To change it, call add_to_grocery_list again with the full updated contents.",
    );
  });

  it("describes the plan card with chosen swaps", () => {
    expect(describeLiveCard({ ...planCard, edits: { chosen: [0] } })).toBe(
      "Card on screen (meal plan, not saved): 2026-11-09 dinner: Turkey chili (500 cal, 40 g protein). To change it, call add_to_meal_plan again with the full updated contents.",
    );
  });

  it("points an add-an-allergy card at add_family_allergy (A4)", () => {
    const line = describeLiveCard(
      createMockCoachWriteCard({
        kind: "family",
        payload: { profileId: 7, name: "Sam", allergens: ["sesame"] },
      }),
    );
    expect(line).toBe(
      "Card on screen (family member, not saved): Sam: add sesame. The user picks each severity on the card. To change the person or the allergies, call add_family_allergy again with the full updated contents.",
    );
  });

  it("ignores edits that do not parse", () => {
    expect(
      describeLiveCard({ ...foodCard, edits: { counts: ["x"] } }),
    ).toContain("2 × large egg");
  });
});

describe("performWriteCardSave", () => {
  const ctx = { userId: "1", tz: "UTC", now: new Date() };

  it("performWriteCardSave rejects unknown edit keys", async () => {
    await expect(
      performWriteCardSave(tx, foodCard, { calories: 900 }, ctx),
    ).rejects.toBeInstanceOf(WriteCardEditError);
    expect(food.performFoodSave).not.toHaveBeenCalled();
  });

  it("routes a food card to the food save", async () => {
    await performWriteCardSave(tx, foodCard, { counts: [1, 1] }, ctx);
    expect(food.performFoodSave).toHaveBeenCalledWith(
      tx,
      foodCard,
      { counts: [1, 1] },
      { userId: "1", tz: ctx.tz, now: ctx.now },
    );
  });
});

describe("writeCardReceiptFor", () => {
  it("uses the card's stored edits", () => {
    expect(
      writeCardReceiptFor({
        ...foodCard,
        edits: { counts: [3, 1], mealType: "lunch" },
      }),
    ).toBe("✓ Logged to Lunch · 298 cal");
  });

  it("names the grocery list the items went to", () => {
    expect(
      writeCardReceiptFor({
        ...groceryCard,
        savedRefs: { listId: 7, groceryItemIds: [1] },
      }),
    ).toBe("✓ Added 1 item to Weekly shop");
  });
});

describe("pantry card in the dispatcher", () => {
  const pantryCard = createMockCoachWriteCard({
    kind: "pantry",
    payload: {
      rows: [
        {
          action: "use",
          name: "Milk",
          quantity: "1",
          unit: "L",
          itemId: 7,
          held: "2.00",
          all: false,
          expiresInDays: null,
        },
        {
          action: "add",
          name: "Eggs",
          quantity: "12",
          unit: null,
          itemId: null,
          held: null,
          all: false,
          expiresInDays: null,
        },
      ],
    },
    edits: { ticked: [true, false] },
  });

  it("describes the card on screen with the user's ticks", () => {
    expect(describeLiveCard(pantryCard)).toBe(
      "Card on screen (pantry, not saved): Use Milk 1 L of 2 L — ticked; Add Eggs 12 — unticked. To change it, call update_pantry again with the full updated contents.",
    );
  });

  it("the receipt counts what the save did", () => {
    expect(
      writeCardReceiptFor({
        ...pantryCard,
        savedRefs: {
          pantryCounts: { added: 0, used: 1, removed: 0, skipped: 0 },
        },
      }),
    ).toBe("✓ Pantry updated · 1 used");
  });
});

describe("plan card with a shopping section (A1)", () => {
  const combined = {
    ...planCard,
    payload: {
      ...(planCard.payload as object),
      shopping: {
        lists: [{ id: 7, title: "Weekly shop" }],
        defaultListId: 7,
        newListName: "Meal plan shopping",
        ingredients: { "community:1": ["Chicken", "Rice"] },
      },
    },
  };

  it("the card on screen says where the shopping goes", () => {
    expect(describeLiveCard(combined)).toContain(
      "protein); shopping for these meals: added to Weekly shop on save.",
    );
    expect(
      describeLiveCard({ ...combined, edits: { shoppingListId: "new" } }),
    ).toContain('added to a new list "Meal plan shopping" on save');
    expect(
      describeLiveCard({ ...combined, edits: { addShopping: false } }),
    ).toContain("shopping for these meals: switched off by the user");
    expect(describeLiveCard(planCard)).not.toContain("shopping");
  });

  it("the receipt counts the meals and what the shopping added", () => {
    expect(
      writeCardReceiptFor({
        ...combined,
        savedRefs: { mealPlanItemIds: [1], listId: 7, groceryItemIds: [1, 2] },
      }),
    ).toBe("✓ 1 dinner added · 2 items added to Weekly shop");
    expect(
      writeCardReceiptFor({
        ...combined,
        savedRefs: {
          mealPlanItemIds: [1],
          listId: 9,
          createdListId: 9,
          groceryItemIds: [1],
          groceryListFull: 3,
        },
      }),
    ).toBe(
      "✓ 1 dinner added · 1 item added to Meal plan shopping · 3 didn't fit (list full)",
    );
  });

  it("says so when the shopping added nothing, and nothing when it was off", () => {
    expect(
      writeCardReceiptFor({
        ...combined,
        savedRefs: { mealPlanItemIds: [1], listId: 7, groceryItemIds: [] },
      }),
    ).toBe("✓ 1 dinner added · nothing new to buy");
    expect(
      writeCardReceiptFor({ ...combined, savedRefs: { mealPlanItemIds: [1] } }),
    ).toBe("✓ 1 dinner added · nothing new to buy");
    expect(
      writeCardReceiptFor({
        ...combined,
        edits: { addShopping: false },
        savedRefs: { mealPlanItemIds: [1] },
      }),
    ).toBe("✓ 1 dinner added");
    // The older tick keeps a short line of its own.
    expect(
      writeCardReceiptFor({
        ...planCard,
        edits: { addShopping: true },
        savedRefs: { mealPlanItemIds: [1], listId: 7, groceryItemIds: [1] },
      }),
    ).toBe("✓ 1 dinner added · 1 item added to your grocery list");
  });
});
