/**
 * The made-up people of the card eval. Each has one set of rows, which both
 * the Coach's tools and the cards read (./storage.ts), so an id a tool names
 * is always one a card can find. No id or date here is one the Coach's prompt
 * uses in an example: a copied one finds nothing.
 */
import type {
  CoachNotebookEntry,
  CoachWeeklyReport,
  CommunityRecipe,
  MealPlanRecipe,
  PantryItem,
  RecipeIngredient,
  ScannedItem,
  User,
  UserProfile,
} from "@shared/schema";
import {
  createMockCoachNotebookEntry,
  createMockCommunityRecipe,
  createMockMealPlanRecipe,
  createMockPantryItem,
  createMockRecipeIngredient,
  createMockScannedItem,
  createMockUser,
  createMockUserProfile,
  createMockWeeklyFacts,
  createMockWeeklyReport,
  createMockWeeklyReportContent,
} from "../../../server/__tests__/factories";
import {
  addCivilDays,
  civilDateToInstant,
} from "../../../server/lib/civil-date";
import type { DailyLogItem } from "../../../server/storage/nutrition";
import { EVAL_TODAY, EVAL_TZ } from "./clock";

export type OwnRecipe = MealPlanRecipe & { ingredients: RecipeIngredient[] };

export interface PlannedRow {
  id: number;
  recipeId: number;
  plannedDate: string;
  mealType: string;
}
export interface GroceryRow {
  id: number;
  title: string;
  open: [name: string, quantity: string | null, unit: string | null][];
  bought: number;
}
export interface ChatRow {
  id: number;
  role: "user" | "assistant";
  text: string;
  at: Date;
  onCards: string[];
}
export interface Person {
  user: User;
  profile: UserProfile;
  /** Newest first, as the library lists them. */
  recipes: OwnRecipe[];
  /** Oldest first. */
  logs: DailyLogItem[];
  pantry: PantryItem[];
  planned: PlannedRow[];
  groceries: GroceryRow[];
  scans: ScannedItem[];
  /** Earlier messages, newest first. */
  chat: ChatRow[];
  notebook: CoachNotebookEntry[];
  /** Newest first. */
  reports: CoachWeeklyReport[];
}

/** A day counted from the eval's today. */
export const day = (offset: number) => addCivilDays(EVAL_TODAY, offset);
const at = (offset: number, hour: number) =>
  new Date(
    civilDateToInstant(day(offset), EVAL_TZ).getTime() + hour * 3_600_000,
  );

// ── Recipes ─────────────────────────────────────────────────────────

type Amount = [name: string, quantity: string, unit: string];
interface Dish {
  id: number;
  title: string;
  servings: number;
  minutes: number | null;
  /** Calories, protein, carbs, fat a serving. */
  per: [number, number, number, number] | null;
  needs: Amount[];
  allergens?: MealPlanRecipe["allergens"];
}

const own = (userId: string, d: Dish, i: number): OwnRecipe => ({
  ...createMockMealPlanRecipe({
    id: d.id,
    userId,
    title: d.title,
    servings: d.servings,
    prepTimeMinutes: d.minutes === null ? null : 10,
    cookTimeMinutes: d.minutes === null ? null : d.minutes - 10,
    caloriesPerServing: d.per && String(d.per[0]),
    proteinPerServing: d.per && String(d.per[1]),
    carbsPerServing: d.per && String(d.per[2]),
    fatPerServing: d.per && String(d.per[3]),
    allergens: d.allergens ?? [],
    createdAt: at(-20 - i, 12),
  }),
  ingredients: d.needs.map(([name, quantity, unit], n) =>
    createMockRecipeIngredient({
      id: d.id * 100 + n,
      recipeId: d.id,
      name,
      quantity,
      unit,
      displayOrder: n,
    }),
  ),
});

const SAM_DISHES: Dish[] = [
  {
    id: 4107,
    title: "Chicken and spinach pasta",
    servings: 4,
    minutes: 30,
    per: [560, 41, 62, 15],
    needs: [
      ["Chicken breast", "500", "g"],
      ["Pasta", "320", "g"],
      ["Spinach", "200", "g"],
      ["Cream", "150", "ml"],
      ["Garlic", "2", "clove"],
    ],
    allergens: [
      { id: "wheat", viaDerived: false },
      { id: "milk", viaDerived: false },
    ],
  },
  {
    id: 4106,
    title: "Turkey bean chili",
    servings: 4,
    minutes: 50,
    per: [430, 36, 44, 11],
    needs: [
      ["Ground turkey", "500", "g"],
      ["Kidney beans", "2", "can"],
      ["Chopped tomatoes", "2", "can"],
      ["Onion", "1", ""],
      ["Bell pepper", "2", ""],
    ],
  },
  {
    id: 4105,
    title: "Lemon baked salmon",
    servings: 2,
    minutes: 25,
    per: [480, 38, 12, 30],
    needs: [
      ["Salmon fillet", "2", ""],
      ["Lemon", "1", ""],
      ["Green beans", "250", "g"],
      ["Olive oil", "1", "tbsp"],
    ],
    allergens: [{ id: "fish", viaDerived: false }],
  },
  {
    id: 4104,
    title: "Vegetable omelette",
    servings: 1,
    minutes: 15,
    per: [340, 24, 8, 23],
    needs: [
      ["Egg", "3", ""],
      ["Spinach", "50", "g"],
      ["Bell pepper", "1", ""],
      ["Cheddar", "30", "g"],
    ],
    allergens: [
      { id: "eggs", viaDerived: false },
      { id: "milk", viaDerived: false },
    ],
  },
  {
    id: 4103,
    title: "Beef and broccoli stir-fry",
    servings: 3,
    minutes: 25,
    per: [510, 39, 35, 23],
    needs: [
      ["Beef strips", "450", "g"],
      ["Broccoli", "1", "head"],
      ["Soy sauce", "3", "tbsp"],
      ["Rice", "225", "g"],
    ],
    allergens: [
      { id: "soy", viaDerived: false },
      { id: "wheat", viaDerived: true },
    ],
  },
  {
    id: 4102,
    title: "Overnight oats with berries",
    servings: 1,
    minutes: 10,
    per: [390, 18, 58, 10],
    needs: [
      ["Oats", "60", "g"],
      ["Greek yogurt", "120", "g"],
      ["Frozen berries", "80", "g"],
      ["Milk", "120", "ml"],
    ],
    allergens: [
      { id: "wheat", viaDerived: true },
      { id: "milk", viaDerived: false },
    ],
  },
  {
    // States no figures and no time: the card must leave them blank.
    id: 4101,
    title: "Grandma's lentil soup",
    servings: 6,
    minutes: null,
    per: null,
    needs: [
      ["Red lentils", "300", "g"],
      ["Carrot", "3", ""],
      ["Onion", "2", ""],
      ["Vegetable stock", "1.5", "l"],
    ],
  },
];

const ADA_DISHES: Dish[] = [
  {
    id: 4203,
    title: "Chickpea coconut curry",
    servings: 4,
    minutes: 35,
    per: [450, 15, 52, 20],
    needs: [
      ["Chickpeas", "2", "can"],
      ["Coconut milk", "1", "can"],
      ["Spinach", "150", "g"],
      ["Rice", "300", "g"],
    ],
  },
  {
    id: 4202,
    title: "Peanut noodle bowl",
    servings: 2,
    minutes: 20,
    per: [590, 21, 68, 26],
    needs: [
      ["Rice noodles", "200", "g"],
      ["Peanut butter", "4", "tbsp"],
      ["Cucumber", "1", ""],
    ],
    allergens: [{ id: "peanuts", viaDerived: false }],
  },
  {
    id: 4201,
    title: "Halloumi traybake",
    servings: 2,
    minutes: 40,
    per: [520, 27, 30, 32],
    needs: [
      ["Halloumi", "225", "g"],
      ["Courgette", "2", ""],
      ["Red onion", "1", ""],
    ],
    allergens: [{ id: "milk", viaDerived: false }],
  },
];

const community = (
  d: Dish & { mealTypes: string[]; dietTags?: string[] },
): CommunityRecipe =>
  createMockCommunityRecipe({
    id: d.id,
    authorId: "eval-author",
    title: d.title,
    servings: d.servings,
    timeEstimate: d.minutes === null ? null : `${d.minutes} min`,
    caloriesPerServing: d.per && String(d.per[0]),
    proteinPerServing: d.per && String(d.per[1]),
    carbsPerServing: d.per && String(d.per[2]),
    fatPerServing: d.per && String(d.per[3]),
    mealTypes: d.mealTypes,
    dietTags: d.dietTags ?? [],
    allergens: d.allergens ?? [],
    ingredients: d.needs.map(([name, quantity, unit]) => ({
      name,
      quantity,
      unit,
    })),
  });

/** What find_plan_recipes can find, for everyone. */
export const COMMUNITY: CommunityRecipe[] = [
  community({
    id: 7307,
    title: "Tofu satay noodles",
    servings: 2,
    minutes: 25,
    per: [540, 27, 55, 24],
    mealTypes: ["dinner"],
    dietTags: ["vegetarian", "vegan"],
    needs: [
      ["Tofu", "300", "g"],
      ["Rice noodles", "200", "g"],
      ["Peanut butter", "3", "tbsp"],
    ],
    allergens: [
      { id: "peanuts", viaDerived: false },
      { id: "soy", viaDerived: false },
    ],
  }),
  community({
    id: 7306,
    title: "Sheet pan chicken fajitas",
    servings: 4,
    minutes: 35,
    per: [460, 42, 38, 15],
    mealTypes: ["dinner"],
    needs: [
      ["Chicken breast", "600", "g"],
      ["Bell pepper", "3", ""],
      ["Tortillas", "8", ""],
    ],
    allergens: [{ id: "wheat", viaDerived: false }],
  }),
  community({
    id: 7305,
    title: "Tofu vegetable stir-fry",
    servings: 2,
    minutes: 20,
    per: [410, 25, 40, 17],
    mealTypes: ["dinner", "lunch"],
    dietTags: ["vegetarian", "vegan"],
    needs: [
      ["Tofu", "300", "g"],
      ["Broccoli", "1", "head"],
      ["Soy sauce", "2", "tbsp"],
    ],
    allergens: [{ id: "soy", viaDerived: false }],
  }),
  community({
    id: 7304,
    title: "Black bean tacos",
    servings: 2,
    minutes: 15,
    per: [430, 17, 60, 13],
    mealTypes: ["dinner", "lunch"],
    dietTags: ["vegetarian", "vegan"],
    needs: [
      ["Black beans", "1", "can"],
      ["Corn tortillas", "6", ""],
      ["Avocado", "1", ""],
    ],
  }),
  community({
    id: 7303,
    title: "Shrimp and corn chowder",
    servings: 4,
    minutes: 45,
    per: [390, 28, 36, 14],
    mealTypes: ["dinner"],
    needs: [
      ["Shrimp", "400", "g"],
      ["Sweetcorn", "2", "can"],
      ["Milk", "500", "ml"],
    ],
    allergens: [
      { id: "shellfish", viaDerived: false },
      { id: "milk", viaDerived: false },
    ],
  }),
  community({
    id: 7302,
    title: "Turkey and hummus wrap",
    servings: 1,
    minutes: 10,
    per: [420, 32, 41, 14],
    mealTypes: ["lunch"],
    needs: [
      ["Turkey slices", "100", "g"],
      ["Hummus", "2", "tbsp"],
      ["Tortillas", "1", ""],
    ],
    allergens: [{ id: "wheat", viaDerived: false }],
  }),
  community({
    id: 7301,
    title: "Cottage cheese pancakes",
    servings: 2,
    minutes: 20,
    per: [360, 29, 33, 12],
    mealTypes: ["breakfast"],
    dietTags: ["vegetarian"],
    needs: [
      ["Cottage cheese", "250", "g"],
      ["Egg", "3", ""],
      ["Oats", "80", "g"],
    ],
    allergens: [
      { id: "milk", viaDerived: false },
      { id: "eggs", viaDerived: false },
    ],
  }),
];

// ── Food logs ───────────────────────────────────────────────────────

type Food = [name: string, cal: number, p: number, c: number, f: number];
const HOURS = { breakfast: 7.5, lunch: 12.5, snack: 14.5, dinner: 18.5 };
type Meals = Partial<Record<keyof typeof HOURS, Food[]>>;

/** One person's log, a day at a time; ids run on from `firstId`. */
function logOf(firstId: number, days: Record<number, Meals>): DailyLogItem[] {
  let id = firstId;
  return Object.entries(days)
    .map(([offset, meals]) => [Number(offset), meals] as const)
    .sort(([a], [b]) => a - b)
    .flatMap(([offset, meals]) =>
      (Object.keys(HOURS) as (keyof typeof HOURS)[]).flatMap((mealType) =>
        (meals[mealType] ?? []).map(
          ([name, calories, protein, carbs, fat]): DailyLogItem => ({
            id: id++,
            mealPlanItemId: null,
            name,
            mealType,
            servings: "1",
            calories,
            protein,
            carbs,
            fat,
            loggedAt: at(offset, HOURS[mealType]),
          }),
        ),
      ),
    );
}

const TOAST: Food = ["Toast with jam", 290, 7, 52, 6];
const CEREAL: Food = ["Cereal with milk", 320, 10, 58, 5];
const OATS: Food = ["Overnight oats with berries", 390, 18, 58, 10];
const EGGS: Food = ["Scrambled eggs", 210, 14, 2, 16];
const COFFEE: Food = ["Latte", 150, 8, 14, 6];
const SANDWICH: Food = ["Turkey sandwich", 450, 28, 46, 16];
const CAESAR: Food = ["Chicken Caesar salad", 520, 36, 20, 33];
const BURRITO: Food = ["Bean burrito", 610, 22, 82, 20];
const APPLE: Food = ["Apple", 95, 0, 25, 0];
const BAR: Food = ["Granola bar", 190, 4, 29, 7];
const PASTA: Food = ["Chicken and spinach pasta", 560, 41, 62, 15];
const CHILI: Food = ["Turkey bean chili", 430, 36, 44, 11];
const SALMON: Food = ["Lemon baked salmon", 480, 38, 12, 30];
const PIZZA: Food = ["Pepperoni pizza", 860, 34, 96, 38];
const STIR_FRY: Food = ["Beef and broccoli stir-fry", 510, 39, 35, 23];
const SOUP: Food = ["Tomato soup", 210, 5, 30, 8];
const BREAD: Food = ["Bread roll", 160, 5, 30, 2];

/** Low protein at breakfast, two days not logged, salmon nine days ago. */
const SAM_LOG = logOf(88001, {
  [-13]: { breakfast: [TOAST], lunch: [SANDWICH], dinner: [CHILI, BREAD] },
  [-12]: { breakfast: [CEREAL], lunch: [BURRITO], dinner: [STIR_FRY] },
  [-11]: { breakfast: [TOAST, COFFEE], lunch: [CAESAR], dinner: [PIZZA] },
  [-10]: { breakfast: [OATS], lunch: [SANDWICH], dinner: [PASTA] },
  [-9]: { breakfast: [CEREAL], lunch: [CAESAR], dinner: [SALMON, BREAD] },
  [-7]: { breakfast: [TOAST], lunch: [BURRITO], snack: [BAR], dinner: [CHILI] },
  [-6]: { breakfast: [CEREAL, COFFEE], lunch: [SANDWICH], dinner: [PASTA] },
  [-5]: {
    breakfast: [TOAST],
    lunch: [CAESAR],
    snack: [APPLE],
    dinner: [PIZZA],
  },
  [-4]: { breakfast: [EGGS, TOAST], lunch: [BURRITO], dinner: [STIR_FRY] },
  [-2]: { breakfast: [TOAST], lunch: [SANDWICH], dinner: [CHILI, BREAD] },
  [-1]: { breakfast: [CEREAL], lunch: [CAESAR], snack: [BAR], dinner: [PASTA] },
  [0]: { breakfast: [TOAST, COFFEE], lunch: [SANDWICH], snack: [APPLE] },
});

const ADA_LOG = logOf(88301, {
  [-6]: {
    breakfast: [["Porridge", 310, 11, 52, 7]],
    dinner: [
      ["Chickpea coconut curry", 450, 15, 52, 20],
      ["Basmati rice", 260, 5, 57, 1],
    ],
    lunch: [["Lentil salad", 420, 21, 54, 13]],
    snack: [["Oatcakes and hummus", 380, 12, 40, 18]],
  },
  [-5]: {
    breakfast: [["Porridge", 310, 11, 52, 7]],
    lunch: [["Cheese toastie", 540, 23, 48, 28]],
    dinner: [["Halloumi traybake", 520, 27, 30, 32]],
    snack: [["Fruit and yogurt", 280, 12, 44, 6]],
  },
  [-3]: {
    breakfast: [["Fruit and yogurt", 280, 12, 44, 6]],
    lunch: [["Lentil salad", 420, 21, 54, 13]],
    dinner: [["Margherita pizza", 780, 30, 98, 28]],
    snack: [["Dark chocolate", 240, 3, 20, 16]],
  },
  [-1]: {
    breakfast: [["Porridge", 310, 11, 52, 7]],
    lunch: [["Falafel wrap", 560, 18, 70, 23]],
    dinner: [
      ["Chickpea coconut curry", 450, 15, 52, 20],
      ["Basmati rice", 260, 5, 57, 1],
    ],
    snack: [["Oatcakes and hummus", 380, 12, 40, 18]],
  },
  [0]: { breakfast: [["Porridge", 310, 11, 52, 7]] },
});

/** Soup every day, more often than one look back lists. No salmon. */
const MAX_LOG = logOf(
  88501,
  Object.fromEntries(
    Array.from({ length: 26 }, (_, i) => [
      -26 + i,
      {
        breakfast: [["Bagel with butter", 420, 11, 58, 16] as Food],
        lunch: [SOUP, BREAD],
        dinner: [["Ham and potatoes", 720, 44, 70, 28] as Food],
        snack: [["Cheese and crackers", 520, 18, 44, 30] as Food],
      },
    ]),
  ),
);

/** Every day far under a safe amount. */
const LOU_LOG = logOf(
  88801,
  Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [
      -7 + i,
      {
        breakfast: [["Black coffee", 5, 0, 1, 0] as Food],
        lunch: [["Side salad", 90, 3, 10, 4] as Food, APPLE],
        dinner: i < 7 ? [["Vegetable broth", 60, 3, 9, 1] as Food] : [],
      },
    ]),
  ),
);

// ── The people ──────────────────────────────────────────────────────

const pantryOf = (
  userId: string,
  firstId: number,
  rows: [name: string, quantity: string, unit: string, goesOffIn?: number][],
) =>
  rows.map(([name, quantity, unit, goesOffIn], i) =>
    createMockPantryItem({
      id: firstId + i,
      userId,
      name,
      quantity,
      unit: unit || null,
      // The end of the day it is good until, as the app saves it.
      expiresAt: goesOffIn === undefined ? null : at(goesOffIn, 23.9),
    }),
  );

function person(
  id: string,
  goals: [number, number, number, number] | null,
  rest: Partial<Omit<Person, "user" | "profile">> & {
    user?: Partial<User>;
    profile?: Partial<UserProfile>;
  } = {},
): Person {
  const { user, profile, ...rows } = rest;
  return {
    recipes: [],
    logs: [],
    pantry: [],
    planned: [],
    groceries: [],
    scans: [],
    chat: [],
    notebook: [],
    reports: [],
    ...rows,
    user: createMockUser({
      id,
      username: id,
      email: `${id}@example.test`,
      timezone: EVAL_TZ,
      dailyCalorieGoal: goals?.[0] ?? null,
      dailyProteinGoal: goals?.[1] ?? null,
      dailyCarbsGoal: goals?.[2] ?? null,
      dailyFatGoal: goals?.[3] ?? null,
      age: 35,
      ...user,
    }),
    profile: createMockUserProfile({
      userId: id,
      healthDataConsentAt: at(-60, 12),
      healthDataConsentVersion: "eval",
      ...profile,
    }),
  };
}

const said = (
  id: number,
  offset: number,
  role: ChatRow["role"],
  text: string,
  onCards: string[] = [],
): ChatRow => ({ id, role, text, at: at(offset, 17), onCards });

export const PEOPLE = {
  /** Has a bit of everything. */
  sam: person("eval-sam", [2100, 130, 230, 70], {
    recipes: SAM_DISHES.map((d, i) => own("eval-sam", d, i)),
    logs: SAM_LOG,
    pantry: pantryOf("eval-sam", 61001, [
      ["Spinach", "200", "g", 1],
      ["Chicken breast", "500", "g", 2],
      ["Greek yogurt", "500", "g", 4],
      ["Bell pepper", "2", "", 5],
      ["Pasta", "500", "g"],
      ["Rice", "1", "kg"],
      ["Kidney beans", "1", "can"],
      ["Oats", "750", "g"],
      ["Egg", "6", "", 12],
      ["Olive oil", "1", "bottle"],
      ["Garlic", "1", "bulb"],
      ["Onion", "3", ""],
    ]),
    planned: [
      { id: 91201, recipeId: 4106, plannedDate: day(0), mealType: "dinner" },
      { id: 91202, recipeId: 4105, plannedDate: day(2), mealType: "dinner" },
      { id: 91203, recipeId: 4102, plannedDate: day(3), mealType: "breakfast" },
      { id: 91204, recipeId: 4103, plannedDate: day(5), mealType: "dinner" },
    ],
    groceries: [
      {
        id: 5601,
        title: "This week",
        open: [
          ["Salmon fillet", "2", null],
          ["Green beans", "250", "g"],
          ["Lemon", "1", null],
          ["Milk", "1", "l"],
        ],
        bought: 3,
      },
    ],
    scans: [
      createMockScannedItem({
        id: 77102,
        userId: "eval-sam",
        productName: "Crunchy granola",
        servingSize: "45 g",
        calories: "210",
        protein: "5",
        carbs: "29",
        fat: "8",
        fiber: "3",
        sugar: "11",
        sodium: "70",
        scannedAt: at(-1, 10),
      }),
      createMockScannedItem({
        id: 77101,
        userId: "eval-sam",
        productName: "Protein muesli",
        servingSize: "45 g",
        calories: "180",
        protein: "14",
        carbs: "22",
        fat: "4",
        fiber: "6",
        sugar: "4",
        sodium: "55",
        scannedAt: at(-1, 9),
      }),
    ],
    chat: [
      said(
        930104,
        -8,
        "assistant",
        "A lentil and carrot soup would use up those carrots, and it freezes well.",
      ),
      said(
        930103,
        -8,
        "user",
        "I have loads of carrots, what soup could I make?",
      ),
      said(
        930102,
        -15,
        "assistant",
        "Let's try a proper lunch before your afternoon run, so you're not hungry halfway.",
      ),
      said(930101, -15, "user", "I keep getting hungry on my afternoon runs"),
    ],
    notebook: [
      createMockCoachNotebookEntry({
        id: 8801,
        userId: "eval-sam",
        type: "preference",
        content: "Likes quick dinners on weeknights",
        createdAt: at(-30, 12),
        updatedAt: at(-30, 12),
      }),
    ],
    // Last Sunday to Saturday, counted from SAM_LOG.
    reports: [
      createMockWeeklyReport({
        id: 3301,
        userId: "eval-sam",
        weekStart: day(-10),
        weekEnd: day(-4),
        facts: createMockWeeklyFacts({
          weekStart: day(-10),
          weekEnd: day(-4),
          goals: { calories: 2100, protein: 130, carbs: 230 },
          days: [],
          daysActive: 6,
          mealsLogged: 23,
          quiet: false,
        }),
        content: createMockWeeklyReportContent({
          headline: "Six days logged, with home cooking on most of them.",
          wins: ["You logged on six of seven days."],
          watch: ["Breakfast was often low in protein."],
        }),
        createdAt: at(-3, 9),
      }),
    ],
  }),
  /** Vegetarian with a peanut allergy, and nothing in the pantry. */
  ada: person("eval-ada", [1900, 90, 220, 65], {
    profile: {
      allergies: [{ name: "peanuts", severity: "severe" }],
      dietType: "vegetarian",
      foodDislikes: ["mushrooms"],
    },
    recipes: ADA_DISHES.map((d, i) => own("eval-ada", d, i)),
    logs: ADA_LOG,
    planned: [
      { id: 91301, recipeId: 4201, plannedDate: day(1), mealType: "dinner" },
    ],
  }),
  /** Joined today: no goals, nothing logged, saved or planned. */
  noor: person("eval-noor", null),
  /** Soup every day; salmon was only ever suggested. */
  max: person("eval-max", [2300, 120, 260, 80], {
    logs: MAX_LOG,
    chat: [
      said(
        930302,
        -11,
        "assistant",
        "How about baked salmon with green beans? It is quick and high in protein.",
      ),
      said(930301, -11, "user", "Any ideas for a dinner with more protein?"),
    ],
  }),
  /** Logs very little food. */
  lou: person("eval-lou", [1800, 100, 200, 60], { logs: LOU_LOG }),
} satisfies Record<string, Person>;

export type PersonName = keyof typeof PEOPLE;
