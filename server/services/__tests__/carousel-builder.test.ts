import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildCarousel } from "../carousel-builder";
import { storage } from "../../storage";
import type { UserProfile } from "@shared/schema";

vi.mock("../../storage", () => ({
  storage: {
    getDismissedRecipeIds: vi.fn(),
    getRecentCommunityRecipes: vi.fn(),
  },
}));

const mockProfile: UserProfile = {
  id: 1,
  userId: "1",
  allergies: [{ name: "peanuts", severity: "severe" as const }],
  moodScore: 0,
  moodUpdatedAt: null,
  notebookClearedAt: null,
  healthConditions: [],
  dietType: "keto",
  foodDislikes: [],
  primaryGoal: "lose_weight",
  activityLevel: "moderate",
  householdSize: 1,
  cuisinePreferences: ["italian"],
  cookingSkillLevel: "intermediate",
  cookingTimeAvailable: "30_60",
  glp1Mode: false,
  glp1Medication: null,
  glp1StartDate: null,
  healthDataConsentAt: null,
  healthDataConsentVersion: null,
  healthDataConsentWithdrawnAt: null,
  healthDataConsentHistory: [],
  familyPlanningEnabled: false,
  dayNotesEnabled: true,
  reminderMutes: {},
  notificationPrefs: {
    categories: {},
    quietHours: { start: "21:00", end: "08:00" },
    ambientPush: false,
    transactionalEnabled: true,
  },
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockCommunityRecipes = [
  {
    id: 1,
    authorId: "2",
    barcode: null,
    normalizedProductName: "pasta primavera",
    title: "Pasta Primavera",
    description: "A fresh pasta dish",
    difficulty: "Easy",
    timeEstimate: "25 minutes",
    servings: 2,
    dietTags: ["keto"],
    mealTypes: [],
    instructions: ["Cook the pasta..."],
    ingredients: [],
    caloriesPerServing: null,
    proteinPerServing: null,
    carbsPerServing: null,
    fatPerServing: null,
    imageUrl: "https://example.com/pasta.jpg",
    isPublic: true,
    isCanonical: false,
    remixedFromId: null,
    remixedFromTitle: null,
    allergens: null,
    dietConflicts: null,
    spiceLevel: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 2,
    authorId: "3",
    barcode: null,
    normalizedProductName: "grilled salmon",
    title: "Grilled Salmon",
    description: "Omega-3 rich salmon",
    difficulty: "Medium",
    timeEstimate: "35 minutes",
    servings: 2,
    dietTags: ["keto", "paleo"],
    mealTypes: [],
    instructions: ["Grill the salmon..."],
    ingredients: [],
    caloriesPerServing: null,
    proteinPerServing: null,
    carbsPerServing: null,
    fatPerServing: null,
    imageUrl: null,
    isPublic: true,
    isCanonical: false,
    remixedFromId: null,
    remixedFromTitle: null,
    allergens: null,
    dietConflicts: null,
    spiceLevel: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe("carousel-builder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(storage.getDismissedRecipeIds).mockResolvedValue(new Set());
  });

  it("returns normalized community recipes", async () => {
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue(
      mockCommunityRecipes,
    );

    const cards = await buildCarousel("1", mockProfile);

    expect(cards).toHaveLength(2);
    expect(cards[0].id).toBe(1);
    expect(cards[0].title).toBe("Pasta Primavera");
    expect(cards[0].imageUrl).toBe("https://example.com/pasta.jpg");
    expect(cards[0].prepTimeMinutes).toBe(25);
    expect(cards[0].recommendationReason).toBe("Matches your keto diet");
    // Strict boolean, not merely falsy — recipe 1's remixedFromId is null.
    expect(cards[0].isRemix).toBe(false);
  });

  it("threads the recipe's derived allergens through unmodified (no re-derivation)", async () => {
    const allergenRecipe = {
      ...mockCommunityRecipes[0],
      allergens: [{ id: "peanuts" as const, viaDerived: false }],
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      allergenRecipe,
    ]);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards[0].allergens).toEqual([{ id: "peanuts", viaDerived: false }]);
  });

  it("preserves null allergens (never coerces to [] — fail-dangerous contract)", async () => {
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      { ...mockCommunityRecipes[0], allergens: null },
    ]);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards[0].allergens).toBeNull();
  });

  it("carries diet tags, diet conflicts and the total time for the attribute icons", async () => {
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      {
        ...mockCommunityRecipes[0],
        dietTags: ["vegan"],
        dietConflicts: [],
        spiceLevel: null,
        timeEstimate: "1 hr 15 min",
      },
    ]);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards[0].dietTags).toEqual(["vegan"]);
    expect(cards[0].dietConflicts).toEqual([]);
    expect(cards[0].totalTimeMinutes).toBe(75);
  });

  it("preserves null diet conflicts (unchecked, never coerced to [])", async () => {
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      { ...mockCommunityRecipes[0], dietConflicts: null },
    ]);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards[0].dietConflicts).toBeNull();
  });

  it("marks isRemix strictly true (not merely truthy) for a remixed recipe", async () => {
    const remixedRecipe = {
      ...mockCommunityRecipes[0],
      remixedFromId: 99,
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      remixedRecipe,
    ]);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards[0].isRemix).toBe(true);
  });

  it("passes dismissedIds to storage so dismissed recipes are excluded at the DB level", async () => {
    const dismissedIds = new Set([1]);
    vi.mocked(storage.getDismissedRecipeIds).mockResolvedValue(dismissedIds);
    // Storage already filtered: only recipe 2 is returned
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      mockCommunityRecipes[1],
    ]);

    const cards = await buildCarousel("1", mockProfile);

    // Verify storage was called with the dismissed set
    expect(storage.getRecentCommunityRecipes).toHaveBeenCalledWith(
      "1",
      expect.objectContaining({ dismissedIds }),
    );
    // Result contains no dismissed IDs
    expect(cards.map((c) => c.id)).not.toContain(1);
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe(2);
  });

  it("generates fallback reason for recipes without diet match", async () => {
    const noDietRecipe = {
      ...mockCommunityRecipes[0],
      dietTags: [],
      timeEstimate: "20 minutes",
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      noDietRecipe,
    ]);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards[0].recommendationReason).toBe(
      "Quick and easy — under 30 minutes",
    );
  });

  it("generates 'Matches your cuisine preferences' label when dietTags overlap cuisinePreferences and dietType does not match", async () => {
    // Profile prefers Italian cuisine and follows a vegan diet (not keto).
    // Two-element list, ordered so the FIRST entry does NOT match: this
    // distinguishes `.some()` (true — "italian" matches) from a mutated
    // `.every()` (false — "thai" fails on the first element).
    const cuisineProfile: UserProfile = {
      ...mockProfile,
      dietType: "vegan",
      cuisinePreferences: ["thai", "italian"],
    };
    // Recipe is Italian (dietTags includes "italian") but not vegan.
    const italianRecipe = {
      ...mockCommunityRecipes[0],
      title: "Margherita Pizza",
      dietTags: ["italian"],
      timeEstimate: "45 minutes",
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      italianRecipe,
    ]);

    const cards = await buildCarousel("1", cuisineProfile);

    expect(cards[0].recommendationReason).toBe(
      "Matches your cuisine preferences",
    );
  });

  it("does not match cuisine preferences when dietTags exist but none overlap the profile's cuisine list", async () => {
    const noOverlapRecipe = {
      ...mockCommunityRecipes[0],
      dietTags: ["mediterranean"],
      timeEstimate: "45 minutes", // over 30 min — keeps the quick-easy fallback out of the way
    };
    const cuisineProfile: UserProfile = {
      ...mockProfile,
      dietType: "vegan", // recipe has no dietTags matching "vegan" either
      cuisinePreferences: ["thai", "italian"],
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      noOverlapRecipe,
    ]);

    const cards = await buildCarousel("1", cuisineProfile);

    expect(cards[0].recommendationReason).toBe("Recently added recipe");
  });

  it("does not throw when cuisinePreferences is legacy-null and neither diet nor time-based fallback matches", async () => {
    const noDietRecipe = {
      ...mockCommunityRecipes[0],
      // Non-empty: the REAL guard short-circuits on `cuisinePreferences` being
      // null before `tags.some(...)` is ever reached, regardless of whether
      // dietTags is empty. But a mutant that collapses the `&&` chain to an
      // unconditional `true` (bypassing the null check) forces `tags.some(...)`
      // to run — which only invokes its callback (and thus throws on the null
      // `cuisinePreferences!.some(...)` inside it) when dietTags is non-empty.
      // An empty dietTags would make that forced call vacuously false either
      // way, hiding the mutant.
      dietTags: ["mediterranean"],
      timeEstimate: "45 minutes", // over 30 min — no quick-easy fallback either
    };
    const legacyNullProfile: UserProfile = {
      ...mockProfile,
      dietType: null,
      // Cast: `cuisinePreferences` is `.notNull()` in the schema, but the source
      // still defensively guards it as falsy (`server/lib/dietary-context.ts`,
      // `server/utils/profile-hash.ts` do the same) — inject null to exercise
      // that defensive guard without evaluating `.length` on it.
      cuisinePreferences: null as unknown as string[],
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      noDietRecipe,
    ]);

    const cards = await buildCarousel("1", legacyNullProfile);

    expect(cards[0].recommendationReason).toBe("Recently added recipe");
  });

  it("returns null prepTimeMinutes and the default fallback reason when timeEstimate and match signals are all absent", async () => {
    const noSignalRecipe = {
      ...mockCommunityRecipes[0],
      dietTags: [],
      timeEstimate: null,
    };
    const noMatchProfile: UserProfile = {
      ...mockProfile,
      dietType: null,
      cuisinePreferences: [],
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      noSignalRecipe,
    ]);

    const cards = await buildCarousel("1", noMatchProfile);

    expect(cards[0].prepTimeMinutes).toBeNull();
    expect(cards[0].recommendationReason).toBe("Recently added recipe");
  });

  it("treats exactly 30 minutes as within the quick-and-easy boundary", async () => {
    const boundaryRecipe = {
      ...mockCommunityRecipes[0],
      dietTags: [],
      timeEstimate: "30 minutes",
    };
    const noMatchProfile: UserProfile = {
      ...mockProfile,
      dietType: null,
      cuisinePreferences: [],
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
      boundaryRecipe,
    ]);

    const cards = await buildCarousel("1", noMatchProfile);

    expect(cards[0].recommendationReason).toBe(
      "Quick and easy — under 30 minutes",
    );
  });

  it("passes cuisinePreferences from profile to storage so matching recipes can be boosted", async () => {
    const cuisineProfile: UserProfile = {
      ...mockProfile,
      cuisinePreferences: ["italian", "mexican"],
    };
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([]);

    await buildCarousel("1", cuisineProfile);

    expect(storage.getRecentCommunityRecipes).toHaveBeenCalledWith(
      "1",
      expect.objectContaining({ cuisinePreferences: ["italian", "mexican"] }),
    );
  });

  it("handles null profile gracefully", async () => {
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue(
      mockCommunityRecipes,
    );

    const cards = await buildCarousel("1", null);

    expect(cards).toHaveLength(2);
    expect(cards[0].recommendationReason).toBe("Recently added recipe");
  });

  it("limits results to 8", async () => {
    const manyRecipes = Array.from({ length: 12 }, (_, i) => ({
      ...mockCommunityRecipes[0],
      id: i + 1,
    }));
    vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue(manyRecipes);

    const cards = await buildCarousel("1", mockProfile);

    expect(cards.length).toBeLessThanOrEqual(8);
  });

  describe("userHour parameter", () => {
    it("UTC user (no userHour): falls back to server time — ordering matches explicit pass of current hour", async () => {
      const dinnerRecipe = {
        ...mockCommunityRecipes[0],
        id: 50,
        title: "Steak",
        mealTypes: ["dinner"],
      };
      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 51,
        title: "Oatmeal",
        mealTypes: ["breakfast"],
      };
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        breakfastRecipe,
        dinnerRecipe,
      ]);

      // Capture the current hour before both calls so they share the same value.
      const currentHour = new Date().getHours();

      // Both calls must return identical orderings: one via fallback, one explicit.
      const cardsDefault = await buildCarousel("1", mockProfile);
      const cardsExplicit = await buildCarousel("1", mockProfile, currentHour);

      expect(cardsDefault.map((c) => c.title)).toEqual(
        cardsExplicit.map((c) => c.title),
      );
    });

    it("EST user at 7pm (header present): dinner boosted instead of snack (server would use 23:00 UTC)", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-05-09T23:00:00Z")); // 23:00 UTC = snack window

      const dinnerRecipe = {
        ...mockCommunityRecipes[0],
        id: 60,
        title: "Steak",
        mealTypes: ["dinner"],
      };
      const snackRecipe = {
        ...mockCommunityRecipes[0],
        id: 61,
        title: "Chips",
        mealTypes: ["snack"],
      };
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        snackRecipe,
        dinnerRecipe,
      ]);

      // userHour=19 (7pm ET) — dinner window, not snack
      const cards = await buildCarousel("1", mockProfile, 19);

      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Steak")).toBeLessThan(titles.indexOf("Chips"));

      vi.useRealTimers();
    });

    it("invalid userHour is guarded at route level; buildCarousel with valid 0-23 works correctly", async () => {
      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 70,
        title: "Toast",
        mealTypes: ["breakfast"],
      };
      const dinnerRecipe = {
        ...mockCommunityRecipes[0],
        id: 71,
        title: "Pasta",
        mealTypes: ["dinner"],
      };
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        dinnerRecipe,
        breakfastRecipe,
      ]);

      // Hour 6 = breakfast window
      const cards = await buildCarousel("1", mockProfile, 6);

      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Toast")).toBeLessThan(titles.indexOf("Pasta"));
    });
  });

  describe("time-of-day ordering", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("at 7am: breakfast recipe sorts before dinner recipe", async () => {
      vi.setSystemTime(new Date("2026-05-09T07:00:00"));

      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 10,
        title: "Oatmeal",
        mealTypes: ["breakfast"],
      };
      const dinnerRecipe = {
        ...mockCommunityRecipes[0],
        id: 11,
        title: "Steak",
        mealTypes: ["dinner"],
      };
      // DB returns dinner first (by recency), breakfast second
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        dinnerRecipe,
        breakfastRecipe,
      ]);

      const cards = await buildCarousel("1", mockProfile);

      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Oatmeal")).toBeLessThan(titles.indexOf("Steak"));
    });

    it("at 18:00: dinner recipe sorts before breakfast recipe", async () => {
      vi.setSystemTime(new Date("2026-05-09T18:00:00"));

      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 10,
        title: "Oatmeal",
        mealTypes: ["breakfast"],
      };
      const dinnerRecipe = {
        ...mockCommunityRecipes[0],
        id: 11,
        title: "Steak",
        mealTypes: ["dinner"],
      };
      // DB returns breakfast first (by recency), dinner second
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        breakfastRecipe,
        dinnerRecipe,
      ]);

      const cards = await buildCarousel("1", mockProfile);

      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Steak")).toBeLessThan(titles.indexOf("Oatmeal"));
    });

    it("multi-tagged recipe [lunch, dinner] sorts to front in the lunch window (11:00)", async () => {
      vi.setSystemTime(new Date("2026-05-09T11:00:00"));

      const multiTagRecipe = {
        ...mockCommunityRecipes[0],
        id: 20,
        title: "Burrito",
        mealTypes: ["lunch", "dinner"],
      };
      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 21,
        title: "Pancakes",
        mealTypes: ["breakfast"],
      };
      // DB returns breakfast first (by recency)
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        breakfastRecipe,
        multiTagRecipe,
      ]);

      const cards = await buildCarousel("1", mockProfile);

      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Burrito")).toBeLessThan(
        titles.indexOf("Pancakes"),
      );
    });

    it("multi-tagged recipe [lunch, dinner] sorts to front in the dinner window (19:00)", async () => {
      vi.setSystemTime(new Date("2026-05-09T19:00:00"));

      const multiTagRecipe = {
        ...mockCommunityRecipes[0],
        id: 20,
        title: "Burrito",
        mealTypes: ["lunch", "dinner"],
      };
      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 21,
        title: "Pancakes",
        mealTypes: ["breakfast"],
      };
      // DB returns breakfast first (by recency)
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        breakfastRecipe,
        multiTagRecipe,
      ]);

      const cards = await buildCarousel("1", mockProfile);

      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Burrito")).toBeLessThan(
        titles.indexOf("Pancakes"),
      );
    });

    it("unclassified recipe (mealTypes: ['unclassified']) stays in its original chronological position relative to other non-matching recipes", async () => {
      vi.setSystemTime(new Date("2026-05-09T07:00:00")); // breakfast window

      const unclassifiedA = {
        ...mockCommunityRecipes[0],
        id: 30,
        title: "Salad A",
        mealTypes: ["unclassified"],
      };
      const dinnerRecipe = {
        ...mockCommunityRecipes[0],
        id: 31,
        title: "Steak",
        mealTypes: ["dinner"],
      };
      const unclassifiedB = {
        ...mockCommunityRecipes[0],
        id: 32,
        title: "Salad B",
        mealTypes: ["unclassified"],
      };
      // DB order: A (most recent), dinner, B
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        unclassifiedA,
        dinnerRecipe,
        unclassifiedB,
      ]);

      const cards = await buildCarousel("1", mockProfile);

      // Neither A nor B match breakfast ("unclassified" is not a MealTimeHint);
      // neither does dinner. All three score "1" (no match), so stable sort
      // preserves original order.
      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Salad A")).toBeLessThan(titles.indexOf("Steak"));
      expect(titles.indexOf("Steak")).toBeLessThan(titles.indexOf("Salad B"));
    });

    it("recipe with mealTypes: null is treated as non-matching (null-coalescing guard fires)", async () => {
      vi.setSystemTime(new Date("2026-05-09T07:00:00")); // breakfast window

      const breakfastRecipe = {
        ...mockCommunityRecipes[0],
        id: 40,
        title: "Oatmeal",
        mealTypes: ["breakfast"],
      };
      const nullMealTypesRecipe = {
        ...mockCommunityRecipes[0],
        id: 41,
        title: "Mystery Food",
        // Cast: legacy DB rows may carry NULL for `mealTypes` (`.default([])`
        // without `.notNull()`); inject null to exercise the boost-skip path.
        mealTypes: null as unknown as string[],
      };
      // DB returns null-mealTypes first (more recent), breakfast second
      vi.mocked(storage.getRecentCommunityRecipes).mockResolvedValue([
        nullMealTypesRecipe,
        breakfastRecipe,
      ]);

      const cards = await buildCarousel("1", mockProfile);

      // The null-mealTypes recipe does NOT get boosted (null ?? [] = [], no match).
      // The breakfast recipe gets boosted and should sort before it.
      const titles = cards.map((c) => c.title);
      expect(titles.indexOf("Oatmeal")).toBeLessThan(
        titles.indexOf("Mystery Food"),
      );
    });
  });
});
