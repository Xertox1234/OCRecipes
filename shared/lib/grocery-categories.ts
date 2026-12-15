/**
 * Grocery store aisles and the keyword guess that files an item under one.
 * Shared so the add box's hint (client) and every server insert path use one
 * list. Moved from `server/services/grocery-generation.ts`.
 */
export const GROCERY_CATEGORIES = [
  "produce",
  "meat",
  "seafood",
  "dairy",
  "bakery",
  "grains",
  "canned",
  "condiments",
  "spices",
  "frozen",
  "beverages",
  "snacks",
  "other",
] as const;

export type GroceryCategory = (typeof GROCERY_CATEGORIES)[number];

export function isGroceryCategory(value: unknown): value is GroceryCategory {
  return (GROCERY_CATEGORIES as readonly unknown[]).includes(value);
}

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  produce: [
    "apple",
    "banana",
    "berry",
    "berries",
    "carrot",
    "celery",
    "corn",
    "cucumber",
    "garlic",
    "ginger",
    "grape",
    "lemon",
    "lettuce",
    "lime",
    "mango",
    "melon",
    "mushroom",
    "onion",
    "orange",
    "pea",
    "pepper",
    "potato",
    "spinach",
    "tomato",
    "avocado",
    "broccoli",
    "zucchini",
    "kale",
    "arugula",
    "basil",
    "cilantro",
    "parsley",
    "mint",
    "thyme",
    "rosemary",
    "scallion",
    "shallot",
    "squash",
    "cabbage",
    "cauliflower",
    "asparagus",
    "eggplant",
    "beet",
    "radish",
    "turnip",
    "sweet potato",
    "green bean",
    "snap pea",
  ],
  meat: [
    "chicken",
    "beef",
    "pork",
    "lamb",
    "turkey",
    "bacon",
    "sausage",
    "ham",
    "steak",
    "ground beef",
    "ground pork",
    "ground turkey",
    "ground chicken",
    "ground lamb",
    "veal",
    "bison",
    "duck",
  ],
  seafood: [
    "salmon",
    "tuna",
    "shrimp",
    "cod",
    "tilapia",
    "crab",
    "lobster",
    "fish",
    "scallop",
    "mussel",
    "clam",
    "anchovy",
    "sardine",
    "halibut",
    "trout",
  ],
  dairy: [
    "milk",
    "cheese",
    "butter",
    "cream",
    "yogurt",
    "egg",
    "sour cream",
    "cottage cheese",
    "ricotta",
    "mozzarella",
    "parmesan",
    "cheddar",
    "whipping cream",
    "half and half",
  ],
  bakery: ["bread", "bun", "roll", "tortilla", "pita", "naan", "bagel"],
  grains: [
    "rice",
    "pasta",
    "noodle",
    "oat",
    "quinoa",
    "couscous",
    "barley",
    "flour",
    "cereal",
    "lentil",
    "bean",
    "chickpea",
  ],
  canned: [
    "canned",
    "tomato sauce",
    "tomato paste",
    "broth",
    "stock",
    "coconut milk",
  ],
  condiments: [
    "ketchup",
    "mustard",
    "mayo",
    "mayonnaise",
    "soy sauce",
    "vinegar",
    "hot sauce",
    "worcestershire",
    "sriracha",
    "salsa",
    "bbq sauce",
    "dressing",
    "honey",
    "maple syrup",
    "jam",
  ],
  spices: [
    "salt",
    "pepper",
    "cumin",
    "paprika",
    "cinnamon",
    "oregano",
    "chili powder",
    "turmeric",
    "nutmeg",
    "coriander",
    "cayenne",
    "bay leaf",
    "clove",
    "allspice",
  ],
  frozen: ["frozen", "ice cream"],
  beverages: [
    "juice",
    "coffee",
    "tea",
    "water",
    "soda",
    "wine",
    "beer",
    "kombucha",
    "champagne",
  ],
  snacks: [
    "chip",
    "cracker",
    "nut",
    "almond",
    "walnut",
    "pecan",
    "cashew",
    "peanut",
    "granola",
    "popcorn",
    "pretzel",
    "trail mix",
    "dried fruit",
  ],
  // Household items. Matching is by substring and the longest keyword wins, so
  // these stop "shampoo" filing under meat ("ham") and "kitchen roll" under
  // bakery ("roll").
  other: [
    "shampoo",
    "conditioner",
    "deodorant",
    "toothpaste",
    "toilet",
    "kitchen roll",
    "paper towel",
    "tissue",
    "napkin",
    "soap",
    "detergent",
    "sponge",
    "foil",
    "cling film",
    "bin bag",
    "trash bag",
  ],
};

/**
 * Names filed only when they are the whole name or its last word. "mince" as a substring
 * keyword would pull "minced mint" and "minced fish" into meat.
 */
const WHOLE_NAMES: Record<string, GroceryCategory> = {
  mince: "meat",
};

/**
 * Lead-ins that make a last-word match meat-free ("fruit mince", "soy
 * mince"); those names fall through to the keyword categories.
 */
const MEAT_FREE_LEAD_INS =
  /\b(fruit|soy|soya|veggie|vegan|vegetarian|vegetable|plant|plant-based|quorn|meat-free|meatless)\b/;

/**
 * Guess a grocery store category for an ingredient name.
 */
export function categorizeIngredient(name: string): GroceryCategory {
  const lower = name.toLowerCase();
  // A whole-name word counts as the whole name or as the last word
  // ("lean mince"), never as part of a word ("mincemeat") or a lead-in
  // ("minced mint").
  const words = lower.trim().split(/\s+/);
  const lastWord =
    words.length > 1 && !MEAT_FREE_LEAD_INS.test(lower)
      ? WHOLE_NAMES[words[words.length - 1]]
      : undefined;
  const exact = WHOLE_NAMES[words.join(" ")] ?? lastWord;
  if (exact) return exact;

  // Check categories with longer keywords first to avoid false matches
  // e.g. "ground cumin" should match "cumin" in spices, not "ground" in meat
  let bestMatch: { category: string; length: number } | null = null;

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw) && (!bestMatch || kw.length > bestMatch.length)) {
        bestMatch = { category, length: kw.length };
      }
    }
  }

  return (bestMatch?.category as GroceryCategory) ?? "other";
}
