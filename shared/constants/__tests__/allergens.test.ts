import {
  allergenIds,
  ALLERGEN_INGREDIENT_MAP,
  detectAllergens,
  deriveRecipeAllergens,
  isRecipeSafeForAllergies,
  getRecipeAllergyClashes,
  type DerivedRecipeAllergen,
  _testInternals,
  type AllergySeverity,
} from "../allergens";
import { allergenIdSchema, allergySeveritySchema } from "../allergen-schemas";

const { normalizeAllergenId, ingredientContainsKeyword } = _testInternals;

// ============================================================================
// ALLERGEN DEFINITIONS
// ============================================================================

describe("Allergen Constants", () => {
  describe("allergenIdSchema", () => {
    it("accepts all valid allergen IDs", () => {
      for (const id of allergenIds) {
        expect(allergenIdSchema.safeParse(id).success).toBe(true);
      }
    });

    it("rejects invalid allergen ID", () => {
      expect(allergenIdSchema.safeParse("invalid").success).toBe(false);
    });
  });

  describe("allergySeveritySchema", () => {
    it("accepts valid severities", () => {
      for (const s of ["mild", "moderate", "severe"]) {
        expect(allergySeveritySchema.safeParse(s).success).toBe(true);
      }
    });

    it("rejects invalid severity", () => {
      expect(allergySeveritySchema.safeParse("extreme").success).toBe(false);
    });
  });

  describe("ALLERGEN_INGREDIENT_MAP", () => {
    it("has an entry for every allergen ID", () => {
      for (const id of allergenIds) {
        expect(ALLERGEN_INGREDIENT_MAP[id]).toBeDefined();
        expect(ALLERGEN_INGREDIENT_MAP[id].id).toBe(id);
      }
    });

    it("each allergen has at least 5 direct ingredients", () => {
      for (const id of allergenIds) {
        expect(
          ALLERGEN_INGREDIENT_MAP[id].directIngredients.length,
        ).toBeGreaterThanOrEqual(5);
      }
    });

    it("each allergen has at least 3 derived ingredients", () => {
      for (const id of allergenIds) {
        expect(
          ALLERGEN_INGREDIENT_MAP[id].derivedIngredients.length,
        ).toBeGreaterThanOrEqual(3);
      }
    });

    it("all ingredient keywords are lowercase", () => {
      for (const id of allergenIds) {
        const def = ALLERGEN_INGREDIENT_MAP[id];
        for (const kw of [
          ...def.directIngredients,
          ...def.derivedIngredients,
        ]) {
          expect(kw).toBe(kw.toLowerCase());
        }
      }
    });

    it("has no duplicate keywords within an allergen", () => {
      for (const id of allergenIds) {
        const def = ALLERGEN_INGREDIENT_MAP[id];
        const all = [...def.directIngredients, ...def.derivedIngredients];
        const unique = new Set(all);
        expect(unique.size).toBe(all.length);
      }
    });
  });
});

// ============================================================================
// NORMALISE ALLERGEN ID
// ============================================================================

describe("normalizeAllergenId", () => {
  it("maps canonical IDs directly", () => {
    expect(normalizeAllergenId("peanuts")).toBe("peanuts");
    expect(normalizeAllergenId("tree_nuts")).toBe("tree_nuts");
    expect(normalizeAllergenId("milk")).toBe("milk");
    expect(normalizeAllergenId("sesame")).toBe("sesame");
  });

  it("handles common label variants", () => {
    expect(normalizeAllergenId("Dairy/Milk")).toBe("milk");
    expect(normalizeAllergenId("Wheat/Gluten")).toBe("wheat");
    expect(normalizeAllergenId("peanut")).toBe("peanuts");
    expect(normalizeAllergenId("Tree Nuts")).toBe("tree_nuts");
    expect(normalizeAllergenId("Egg")).toBe("eggs");
  });

  it("is case-insensitive", () => {
    expect(normalizeAllergenId("PEANUTS")).toBe("peanuts");
    expect(normalizeAllergenId("Milk")).toBe("milk");
  });

  it("returns null for unrecognized names", () => {
    expect(normalizeAllergenId("kiwi")).toBeNull();
    expect(normalizeAllergenId("")).toBeNull();
  });
});

// ============================================================================
// WORD BOUNDARY MATCHING
// ============================================================================

describe("ingredientContainsKeyword", () => {
  it("matches exact ingredient name", () => {
    expect(ingredientContainsKeyword("butter", "butter")).toBe(true);
    expect(ingredientContainsKeyword("milk", "milk")).toBe(true);
  });

  it("matches keyword at word boundaries", () => {
    expect(ingredientContainsKeyword("unsalted butter", "butter")).toBe(true);
    expect(ingredientContainsKeyword("whole milk, 2%", "milk")).toBe(true);
    expect(
      ingredientContainsKeyword("cheddar cheese, shredded", "cheese"),
    ).toBe(true);
  });

  it("does NOT match keyword within another word", () => {
    // "cod" should not match "avocado"
    expect(ingredientContainsKeyword("avocado", "cod")).toBe(false);
    // "egg" should not match "eggplant" — but this is tricky because "egg" appears
    // at the start. The boundary check handles this because "eggplant" has no boundary after "egg".
  });

  it("matches multi-word keywords via simple substring", () => {
    expect(
      ingredientContainsKeyword(
        "organic peanut butter, crunchy",
        "peanut butter",
      ),
    ).toBe(true);
    expect(ingredientContainsKeyword("lite soy sauce", "soy sauce")).toBe(true);
  });

  it("does NOT match unrelated multi-word combos", () => {
    expect(ingredientContainsKeyword("almond extract", "almond milk")).toBe(
      false,
    );
  });
});

// ============================================================================
// PLANT-SUBSTITUTE GUARD (bare dairy/wheat keyword preceded by a plant base)
// ============================================================================

describe("ingredientContainsKeyword — plant-substitute guard", () => {
  it("does NOT match bare dairy keywords inside plant milks/creams/butters", () => {
    const cases: [string, string][] = [
      ["almond milk", "milk"],
      ["unsweetened oat milk", "milk"],
      ["soy milk", "milk"],
      ["coconut milk", "milk"],
      ["cashew milk", "milk"],
      ["rice milk", "milk"],
      ["oat-milk", "milk"],
      ["coconut cream", "cream"],
      ["peanut butter", "butter"],
      ["almond butter", "butter"],
      ["sunflower butter", "butter"],
      ["cocoa butter", "butter"],
    ];
    for (const [ingredient, keyword] of cases) {
      expect(ingredientContainsKeyword(ingredient, keyword)).toBe(false);
    }
  });

  it("does NOT match bare 'flour' inside gluten-free substitute flours", () => {
    const flours = [
      "almond flour",
      "coconut flour",
      "rice flour",
      "chickpea flour",
      "garbanzo flour",
      "oat flour",
      "corn flour",
      "tapioca flour",
      "cassava flour",
      "buckwheat flour",
    ];
    for (const ingredient of flours) {
      expect(ingredientContainsKeyword(ingredient, "flour")).toBe(false);
    }
  });

  it("STILL matches bare dairy/wheat staples (must not under-flag)", () => {
    const mustMatch: [string, string][] = [
      ["milk", "milk"],
      ["cream", "cream"],
      ["butter", "butter"],
      ["flour", "flour"],
      ["whole milk", "milk"],
      ["skim milk", "milk"],
      ["ice cream", "cream"],
      ["heavy cream", "cream"],
      ["whipped cream", "cream"],
      ["sour cream", "cream"],
      ["unsalted butter", "butter"],
      ["cream cheese", "cream"],
      ["wheat flour", "flour"],
      ["white flour", "flour"],
      ["bread flour", "flour"],
      ["all-purpose flour", "flour"],
      ["whole wheat flour", "flour"],
    ];
    for (const [ingredient, keyword] of mustMatch) {
      expect(ingredientContainsKeyword(ingredient, keyword)).toBe(true);
    }
  });

  it("'buttermilk' still flags milk via its explicit keyword (one word)", () => {
    expect(ingredientContainsKeyword("buttermilk", "buttermilk")).toBe(true);
  });

  it("does NOT match bare dairy/wheat PLURAL keywords inside plant-substitute plurals", () => {
    // The guard-sensitive base words (milk/cream/butter/flour) gained explicit
    // plural keywords (milks/creams/butters/flours). Each plural must ALSO be a
    // MODIFIER_SENSITIVE_KEYWORD so the plant-substitute suppression fires — a
    // plural in the map but not the guard set would let "almond milks" flag dairy.
    const cases: [string, string][] = [
      ["almond milks", "milks"],
      ["unsweetened oat milks", "milks"],
      ["coconut creams", "creams"],
      ["cashew creams", "creams"],
      ["shea butters", "butters"],
      ["sunflower butters", "butters"],
      ["cocoa butters", "butters"],
      ["almond flours", "flours"],
      ["oat flours", "flours"],
      ["rice flours", "flours"],
      ["cassava flours", "flours"],
    ];
    for (const [ingredient, keyword] of cases) {
      expect(ingredientContainsKeyword(ingredient, keyword)).toBe(false);
    }
  });

  it("STILL matches genuine dairy/wheat plural staples (must not under-flag)", () => {
    // The plural guard must not over-suppress real dairy/wheat plurals. "wheat
    // flours" MUST flag — wheat is a gluten grain, deliberately excluded from the
    // substitute-modifier list.
    const mustMatch: [string, string][] = [
      ["milks", "milks"],
      ["fresh creams", "creams"],
      ["cultured butters", "butters"],
      ["enriched flours", "flours"],
      ["wheat flours", "flours"],
    ];
    for (const [ingredient, keyword] of mustMatch) {
      expect(ingredientContainsKeyword(ingredient, keyword)).toBe(true);
    }
  });
});

// ============================================================================
// PLANT-SUBSTITUTE GUARD INVARIANT (map ↔ guard-set consistency)
// ============================================================================

describe("plant-substitute guard invariant", () => {
  // The four guard-sensitive dairy/wheat base words + their registered plurals.
  // For the guard to hold, every form that is a detection keyword (in the map)
  // must ALSO be suppressible after a plant modifier (in MODIFIER_SENSITIVE_KEYWORDS).
  // These behavioral checks pin the INVARIANT, not just point-in-time strings: a
  // future desync — a plural dropped from the guard set, or a typo in either list —
  // would let "almond <form>" over-flag dairy/wheat (the dangerous false positive)
  // and MUST turn a test red. `MODIFIER_SENSITIVE_KEYWORDS` is module-private, so we
  // assert the observable suppression behavior via `ingredientContainsKeyword`.
  const dairyWheatDirect = new Set([
    ...ALLERGEN_INGREDIENT_MAP.milk.directIngredients,
    ...ALLERGEN_INGREDIENT_MAP.wheat.directIngredients,
  ]);
  const guardSensitiveForms = [
    "milk",
    "milks",
    "cream",
    "creams",
    "butter",
    "butters",
    "flour",
    "flours",
  ];

  it("keeps every guard-sensitive base word and its plural registered for detection", () => {
    for (const form of guardSensitiveForms) {
      expect(dairyWheatDirect.has(form)).toBe(true);
    }
  });

  it("suppresses every registered guard-sensitive form after a plant modifier, but not on its own", () => {
    for (const form of guardSensitiveForms) {
      // Plant modifier present → dairy/wheat keyword suppressed (guard fires).
      expect(ingredientContainsKeyword(`almond ${form}`, form)).toBe(false);
      // Bare staple → still matches (guard must not over-suppress genuine dairy/wheat).
      expect(ingredientContainsKeyword(form, form)).toBe(true);
    }
  });

  it("does NOT suppress a slash-joined form — slash is ambiguous, so over-flag is the safe default", () => {
    // "/" is deliberately NOT a suppression joiner. "almond/milk" reads as one
    // substitute, but "/" is also a list / "and-or" delimiter ("soy/milk",
    // "water/sugar/salt"), so suppressing on it could hide real dairy/wheat.
    // Suppression is the DANGEROUS direction (it removes an allergen flag), so an
    // ambiguous separator must over-flag rather than risk a miss. Every
    // guard-sensitive form joined to a plant modifier by a slash therefore STILL
    // flags — a safe false positive. A future change that makes "/" suppress must
    // revisit that safety tradeoff, and will go red here.
    for (const form of guardSensitiveForms) {
      expect(ingredientContainsKeyword(`almond/${form}`, form)).toBe(true);
    }
  });

  it("does NOT suppress a genuine dairy/wheat item after an ingredient DELIMITER (comma/semicolon)", () => {
    // Fail-DANGEROUS sentinel: "," and ";" separate distinct list items, so
    // "almond,milk" is almond AND real milk — the milk MUST still flag. Adding a
    // delimiter to the suppressor's single-character join class would silently
    // suppress genuine dairy listed after a plant ingredient.
    //
    // The effective canaries are the NO-SPACE forms ("almond,milk", "oat;milk").
    // The join class matches exactly ONE character, so "almond, milk" (comma +
    // space) survives even a comma-in-join mutation — the join can't span both
    // the comma and the space. Packaged-food / OCR ingredient panels routinely
    // omit spaces ("water,sugar,salt"), so the no-space form is both realistic
    // and the assertion that actually goes RED the day "," or ";" is added.
    const mustStillFlag: [string, string][] = [
      ["almond,milk", "milk"], // no-space canary: RED if "," enters the join
      ["oat;milk", "milk"], // no-space canary: RED if ";" enters the join
      ["almond, milk", "milk"], // human-readable two-ingredient form (comma+space)
      ["almond; milk", "milk"],
      ["oat; wheat flour", "flour"], // wheat is a gluten grain, not a substitute modifier
      ["cashew, cream", "cream"],
    ];
    for (const [ingredient, keyword] of mustStillFlag) {
      expect(ingredientContainsKeyword(ingredient, keyword)).toBe(true);
    }
  });
});

// ============================================================================
// DETECT ALLERGENS
// ============================================================================

describe("plant-substitute guard: a real mention beside a substitute still flags", () => {
  // Reliability audit 2026-11-19 H-xc-1: the guard used to drop the keyword for
  // the WHOLE line when any "<plant> <keyword>" phrase appeared, so
  // "1 cup milk or almond milk" lost its milk flag. Generated, not hand-picked:
  // every keyword × separator × order.
  const pairs: [keyword: string, substitute: string][] = [
    ["milk", "almond milk"],
    ["cream", "coconut cream"],
    ["butter", "cashew butter"],
    ["flour", "rice flour"],
  ];
  const separators = [" or ", " and ", ", ", "; ", " / ", " (or ", " - "];

  for (const [keyword, substitute] of pairs) {
    for (const sep of separators) {
      const realFirst = `1 cup ${keyword}${sep}${substitute}`;
      const substituteFirst = `1 cup ${substitute}${sep}${keyword}`;
      it(`flags "${realFirst}" and "${substituteFirst}" for ${keyword}`, () => {
        expect(ingredientContainsKeyword(realFirst, keyword)).toBe(true);
        expect(ingredientContainsKeyword(substituteFirst, keyword)).toBe(true);
      });
    }

    it(`keeps a lone substitute unflagged: "${substitute}"`, () => {
      expect(ingredientContainsKeyword(`1 cup ${substitute}`, keyword)).toBe(
        false,
      );
    });

    it(`keeps two substitutes together unflagged for ${keyword}`, () => {
      const [mod] = substitute.split(" ");
      const other = mod === "oat" ? "soy" : "oat";
      for (const sep of separators) {
        expect(
          ingredientContainsKeyword(
            `${substitute}${sep}${other} ${keyword}`,
            keyword,
          ),
        ).toBe(false);
      }
    });
  }

  it("reaches detectAllergens: a severe milk allergy is warned on 'milk or almond milk'", () => {
    const matches = detectAllergens(
      ["1 cup milk or almond milk"],
      [{ name: "milk", severity: "severe" }],
    );
    expect(matches.map((m) => m.allergenId)).toContain("milk");
  });
});

describe("detectAllergens", () => {
  const peanutSevere: { name: string; severity: AllergySeverity } = {
    name: "peanuts",
    severity: "severe",
  };
  const dairyMild: { name: string; severity: AllergySeverity } = {
    name: "milk",
    severity: "mild",
  };
  const dairyModerate: { name: string; severity: AllergySeverity } = {
    name: "milk",
    severity: "moderate",
  };
  const wheatSevere: { name: string; severity: AllergySeverity } = {
    name: "wheat",
    severity: "severe",
  };

  it("returns empty for no allergies", () => {
    expect(detectAllergens(["butter", "flour"], [])).toEqual([]);
  });

  it("returns empty for no ingredients", () => {
    expect(detectAllergens([], [peanutSevere])).toEqual([]);
  });

  it("detects direct peanut allergen", () => {
    const matches = detectAllergens(["peanut butter", "rice"], [peanutSevere]);
    expect(matches).toHaveLength(1);
    expect(matches[0].allergenId).toBe("peanuts");
    expect(matches[0].ingredientName).toBe("peanut butter");
    expect(matches[0].severity).toBe("severe");
    expect(matches[0].isDerived).toBe(false);
  });

  it("matches the plural 'peanuts' in ingredient text (regression: keyword was singular-only)", () => {
    const matches = detectAllergens(
      ["roasted peanuts"],
      [{ name: "peanuts", severity: "severe" }],
    );
    expect(matches.some((m) => m.allergenId === "peanuts")).toBe(true);
  });

  it("matches common plural ingredient-text forms across allergens (regression: single-word keyword was singular-only)", () => {
    // Each of these is a single-word keyword (e.g. "almond") gaining an explicit
    // plural entry ("almonds") — the actual bug: the word-boundary regex requires
    // a boundary character immediately after the keyword, so "almond" alone never
    // matched "almonds". Covers every allergen (peanuts, tree_nuts, milk, eggs,
    // wheat, soy, fish, shellfish); sesame's *single-word* keyword ("sesame")
    // already had no plural gap — see the multi-word test below for that tier.
    const cases: [string, string][] = [
      ["a bag of roasted almonds", "tree_nuts"],
      ["chopped cashews", "tree_nuts"],
      ["candied walnuts", "tree_nuts"],
      ["toasted hazelnuts", "tree_nuts"],
      ["roasted groundnuts", "peanuts"],
      ["ground soybeans", "soy"],
      ["homemade omelettes", "eggs"],
      ["crushed crackers", "wheat"],
      ["canned sardines", "fish"],
      ["steamed mussels", "shellfish"],
      ["shredded cheeses", "milk"],
    ];
    for (const [ingredient, allergenId] of cases) {
      const matches = detectAllergens(
        [ingredient],
        [{ name: allergenId, severity: "severe" }],
      );
      expect(matches.some((m) => m.allergenId === allergenId)).toBe(true);
    }
  });

  it("matches plural forms of multi-word keywords (already worked pre-fix via substring match — verified per AC)", () => {
    // Multi-word keywords go through `ingredientContainsKeyword`'s simple
    // `.includes()` path, not the word-boundary regex — so "sesame seed" was
    // ALREADY a substring of "sesame seeds" before this change (same for "egg
    // white(s)"). Kept as an explicit assertion because the todo's Acceptance
    // Criteria names "sesame seeds" as a required verification case, but this
    // is confirmation, not a regression fix — see the single-word test above
    // for the cases that actually depended on this change.
    const cases: [string, string][] = [
      ["a sprinkle of sesame seeds", "sesame"],
      ["whipped egg whites", "eggs"],
    ];
    for (const [ingredient, allergenId] of cases) {
      const matches = detectAllergens(
        [ingredient],
        [{ name: allergenId, severity: "severe" }],
      );
      expect(matches.some((m) => m.allergenId === allergenId)).toBe(true);
    }
  });

  it("matches guard-sensitive dairy/wheat plural base words WITHOUT weakening the plant-substitute guard", () => {
    // Genuine dairy/wheat plurals must flag. Each string is caught ONLY by the
    // new plural keyword — text a multi-word keyword already matches ("heavy
    // creams" → "heavy cream", "ice creams" → "ice cream", "almond butters" →
    // tree-nut "almond butter") would pass pre-change and prove nothing.
    const positives: [string, string][] = [
      ["cultured milks", "milk"],
      ["fresh creams", "milk"],
      ["cultured butters", "milk"],
      ["enriched flours", "wheat"],
    ];
    for (const [ingredient, allergenId] of positives) {
      const matches = detectAllergens(
        [ingredient],
        [{ name: allergenId, severity: "severe" }],
      );
      expect(matches.some((m) => m.allergenId === allergenId)).toBe(true);
    }

    // Plant-substitute plurals must NOT flag dairy/wheat — the guard still fires.
    const suppressed: [string, string][] = [
      ["almond milks", "milk"],
      ["coconut creams", "milk"],
      ["shea butters", "milk"],
    ];
    for (const [ingredient, allergenId] of suppressed) {
      const matches = detectAllergens(
        [ingredient],
        [{ name: allergenId, severity: "severe" }],
      );
      expect(matches.some((m) => m.allergenId === allergenId)).toBe(false);
    }
  });

  it("mild severity only flags direct dairy ingredients", () => {
    const matches = detectAllergens(
      ["whole milk", "whey protein", "rice"],
      [dairyMild],
    );
    // "whole milk" matches direct "milk", "whey protein" is derived — should not match at mild
    expect(matches).toHaveLength(1);
    expect(matches[0].ingredientName).toBe("whole milk");
  });

  it("moderate severity flags both direct and derived dairy", () => {
    const matches = detectAllergens(
      ["whole milk", "whey protein", "rice"],
      [dairyModerate],
    );
    expect(matches).toHaveLength(2);
    const names = matches.map((m) => m.ingredientName);
    expect(names).toContain("whole milk");
    expect(names).toContain("whey protein");
  });

  it("marks derived matches correctly", () => {
    const matches = detectAllergens(["casein powder"], [dairyModerate]);
    expect(matches).toHaveLength(1);
    expect(matches[0].isDerived).toBe(true);
  });

  it("handles multiple allergies simultaneously", () => {
    const matches = detectAllergens(
      ["peanut butter", "whole milk", "rice", "bread"],
      [peanutSevere, dairyMild, wheatSevere],
    );
    expect(matches.length).toBeGreaterThanOrEqual(3);
    const allergenIds = matches.map((m) => m.allergenId);
    expect(allergenIds).toContain("peanuts");
    expect(allergenIds).toContain("milk");
    expect(allergenIds).toContain("wheat");
  });

  it("is case-insensitive on ingredient names", () => {
    const matches = detectAllergens(["PEANUT BUTTER"], [peanutSevere]);
    expect(matches).toHaveLength(1);
  });

  it("does not false-positive on unrelated ingredients", () => {
    const matches = detectAllergens(
      ["chicken breast", "broccoli", "olive oil", "garlic"],
      [peanutSevere, dairyMild, wheatSevere],
    );
    expect(matches).toEqual([]);
  });

  it("handles profile-style allergy names (Dairy/Milk)", () => {
    const matches = detectAllergens(
      ["cheddar cheese"],
      [{ name: "Dairy/Milk", severity: "mild" }],
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].allergenId).toBe("milk");
  });

  it("detects wheat-containing ingredients at severe level", () => {
    const matches = detectAllergens(["vital wheat gluten"], [wheatSevere]);
    expect(matches).toHaveLength(1);
    expect(matches[0].allergenId).toBe("wheat");
    // "vital wheat gluten" matches on the "wheat" direct keyword first
    // (word-boundary match finds "wheat" inside the phrase), which is correct
    // — the ingredient IS flagged regardless of which keyword matched.
    expect(matches[0].ingredientName).toBe("vital wheat gluten");
  });
});

// ============================================================================
// deriveRecipeAllergens — recipe-side allergen derivation
// ============================================================================

describe("deriveRecipeAllergens", () => {
  it("returns an empty array for no ingredients", () => {
    expect(deriveRecipeAllergens([])).toEqual([]);
  });

  it("flags a direct-tier hit as viaDerived: false", () => {
    const result = deriveRecipeAllergens(["peanut butter", "bread"]);
    const peanuts = result.find((a) => a.id === "peanuts");
    expect(peanuts).toEqual({ id: "peanuts", viaDerived: false });
  });

  it("flags a derived-only hit as viaDerived: true", () => {
    // "casein" is a derived-tier milk keyword; no direct milk keyword present.
    const result = deriveRecipeAllergens(["casein", "sugar"]);
    const milk = result.find((a) => a.id === "milk");
    expect(milk).toEqual({ id: "milk", viaDerived: true });
  });

  it("direct wins when both tiers match the same allergen", () => {
    // "cheese" is direct-tier milk; "whey" is derived-tier milk.
    const result = deriveRecipeAllergens(["cheese", "whey"]);
    const milk = result.find((a) => a.id === "milk");
    expect(milk).toEqual({ id: "milk", viaDerived: false });
  });

  it("derives multiple distinct allergens", () => {
    const result = deriveRecipeAllergens(["cashew", "egg", "shrimp"]);
    const ids = result.map((a) => a.id).sort();
    expect(ids).toEqual(["eggs", "shellfish", "tree_nuts"]);
  });

  it("returns an empty array when no allergen keywords match", () => {
    expect(deriveRecipeAllergens(["broccoli", "olive oil"])).toEqual([]);
  });

  it("plant substitutes derive only their OWN allergen, not the substituted one", () => {
    // almond milk → tree_nut (via "almond"), NOT milk
    const almondMilk = deriveRecipeAllergens(["almond milk"]).map((a) => a.id);
    expect(almondMilk).toContain("tree_nuts");
    expect(almondMilk).not.toContain("milk");

    // soy milk → soy, NOT milk
    const soyMilk = deriveRecipeAllergens(["soy milk"]).map((a) => a.id);
    expect(soyMilk).toContain("soy");
    expect(soyMilk).not.toContain("milk");

    // peanut butter → peanuts, NOT milk
    const peanutButter = deriveRecipeAllergens(["peanut butter"]).map(
      (a) => a.id,
    );
    expect(peanutButter).toContain("peanuts");
    expect(peanutButter).not.toContain("milk");

    // coconut flour → no allergens (coconut isn't tracked here), NOT wheat
    expect(deriveRecipeAllergens(["coconut flour"])).toEqual([]);
  });

  it("real dairy/wheat staples still derive their allergen", () => {
    expect(deriveRecipeAllergens(["whole milk"]).map((a) => a.id)).toContain(
      "milk",
    );
    expect(deriveRecipeAllergens(["wheat flour"]).map((a) => a.id)).toContain(
      "wheat",
    );
    expect(deriveRecipeAllergens(["butter"]).map((a) => a.id)).toContain(
      "milk",
    );
  });

  it("derives allergens from plural ingredient-text forms (regression: single-word keyword was singular-only)", () => {
    // Same single-word-keyword bug as the detectAllergens test above — see that
    // test's comment for why sesame's bare keyword isn't here. Each ingredient
    // string is isolated to just the keyword under test (no other allergen
    // keyword present) so the assertion actually depends on the plural addition
    // — e.g. NOT "whole wheat crackers", which would pass via the pre-existing
    // "wheat" keyword alone regardless of whether "crackers" matched.
    const cases: [string, string][] = [
      ["roasted almonds", "tree_nuts"],
      ["chopped cashews", "tree_nuts"],
      ["candied walnuts", "tree_nuts"],
      ["toasted hazelnuts", "tree_nuts"],
      ["roasted groundnuts", "peanuts"],
      ["ground soybeans", "soy"],
      ["homemade omelettes", "eggs"],
      ["crushed crackers", "wheat"],
      ["canned sardines", "fish"],
      ["steamed mussels", "shellfish"],
      ["shredded cheeses", "milk"],
    ];
    for (const [ingredient, allergenId] of cases) {
      const ids = deriveRecipeAllergens([ingredient]).map((a) => a.id);
      expect(ids).toContain(allergenId);
    }
  });

  it("derives allergens from plural forms of multi-word keywords (already worked pre-fix via substring match — verified per AC)", () => {
    // Confirmation, not a regression fix — see the detectAllergens test's
    // comment on the equivalent multi-word case for the full explanation.
    const cases: [string, string][] = [
      ["toasted sesame seeds", "sesame"],
      ["whipped egg whites", "eggs"],
    ];
    for (const [ingredient, allergenId] of cases) {
      const ids = deriveRecipeAllergens([ingredient]).map((a) => a.id);
      expect(ids).toContain(allergenId);
    }
  });

  it("derives guard-sensitive dairy/wheat plural base words, keeping the plant-substitute guard", () => {
    // Recipe-side mirror of the detectAllergens plural guard test — both paths
    // share `ingredientContainsKeyword`, but the AC requires proving both suites.
    // Genuine dairy/wheat plurals derive their allergen:
    expect(
      deriveRecipeAllergens(["cultured milks"]).map((a) => a.id),
    ).toContain("milk");
    expect(deriveRecipeAllergens(["fresh creams"]).map((a) => a.id)).toContain(
      "milk",
    );
    expect(
      deriveRecipeAllergens(["cultured butters"]).map((a) => a.id),
    ).toContain("milk");
    expect(
      deriveRecipeAllergens(["enriched flours"]).map((a) => a.id),
    ).toContain("wheat");

    // Plant-substitute plurals derive only their OWN allergen, not dairy/wheat:
    const almondMilks = deriveRecipeAllergens(["almond milks"]).map(
      (a) => a.id,
    );
    expect(almondMilks).toContain("tree_nuts");
    expect(almondMilks).not.toContain("milk");
    expect(
      deriveRecipeAllergens(["coconut creams"]).map((a) => a.id),
    ).not.toContain("milk");
    // Oats are a gluten cross-contact risk (owner ruling 2026-10-16): the bare
    // "flours" is still suppressed, but "oat" carries wheat on its own.
    expect(deriveRecipeAllergens(["oat flours"])).toContainEqual({
      id: "wheat",
      viaDerived: true,
    });
  });
});

describe("oats as a gluten cross-contact risk (owner ruling 2026-10-16)", () => {
  const oatIngredients = [
    "oat",
    "oats",
    "rolled oats",
    "steel-cut oats",
    "oatmeal",
    "oat flour",
    "oat bran",
    "unsweetened oat milk",
    "oat-milk",
    "oatcakes",
  ];

  it("flags wheat for a moderate or severe wheat/gluten allergy", () => {
    for (const severity of ["moderate", "severe"] as const) {
      for (const ingredient of oatIngredients) {
        const matches = detectAllergens(
          [ingredient],
          [{ name: "gluten", severity }],
        );
        expect(
          matches.some((m) => m.allergenId === "wheat" && m.isDerived),
          `${ingredient} @ ${severity}`,
        ).toBe(true);
      }
    }
  });

  it("does not flag oats for a mild allergy (derived tier)", () => {
    const matches = detectAllergens(oatIngredients, [
      { name: "wheat", severity: "mild" },
    ]);
    expect(matches).toEqual([]);
  });

  it("does not match words that merely contain the letters o-a-t", () => {
    const lookalikes = [
      "goat cheese",
      "goat milk",
      "coated chicken",
      "boat",
      "float",
      "oatly",
    ];
    for (const ingredient of lookalikes) {
      const matches = detectAllergens(
        [ingredient],
        [{ name: "wheat", severity: "severe" }],
      );
      expect(
        matches.some((m) => m.allergenId === "wheat"),
        ingredient,
      ).toBe(false);
    }
  });

  it("marks an oat-only recipe as carrying wheat via the derived tier", () => {
    expect(deriveRecipeAllergens(["rolled oats", "honey"])).toEqual([
      { id: "wheat", viaDerived: true },
    ]);
  });

  it("an oat recipe is unsafe for a severe gluten allergy", () => {
    const cache = deriveRecipeAllergens(["rolled oats", "apples", "butter"]);
    expect(
      isRecipeSafeForAllergies(cache, [{ name: "gluten", severity: "severe" }]),
    ).toBe(false);
  });
});

// ============================================================================
// isRecipeSafeForAllergies — recipe-side safety gate
// ============================================================================

describe("isRecipeSafeForAllergies", () => {
  it("is safe when the user has no allergies", () => {
    expect(
      isRecipeSafeForAllergies([{ id: "peanuts", viaDerived: false }], []),
    ).toBe(true);
  });

  it("is safe when the recipe carries no allergens", () => {
    expect(
      isRecipeSafeForAllergies([], [{ name: "peanuts", severity: "severe" }]),
    ).toBe(true);
  });

  it("is unsafe when the recipe's allergens are null (not yet derived)", () => {
    expect(
      isRecipeSafeForAllergies(null, [{ name: "peanuts", severity: "mild" }]),
    ).toBe(false);
  });

  it("is safe for a null-allergen recipe when the user has no allergies", () => {
    expect(isRecipeSafeForAllergies(null, [])).toBe(true);
  });

  it("is unsafe for a direct-tier hit even at mild severity", () => {
    expect(
      isRecipeSafeForAllergies(
        [{ id: "peanuts", viaDerived: false }],
        [{ name: "peanuts", severity: "mild" }],
      ),
    ).toBe(false);
  });

  it("is safe for a derived-only hit at mild severity", () => {
    expect(
      isRecipeSafeForAllergies(
        [{ id: "milk", viaDerived: true }],
        [{ name: "milk", severity: "mild" }],
      ),
    ).toBe(true);
  });

  it("is unsafe for a derived-only hit at moderate severity", () => {
    expect(
      isRecipeSafeForAllergies(
        [{ id: "milk", viaDerived: true }],
        [{ name: "milk", severity: "moderate" }],
      ),
    ).toBe(false);
  });

  it("is unsafe for a derived-only hit at severe severity", () => {
    expect(
      isRecipeSafeForAllergies(
        [{ id: "milk", viaDerived: true }],
        [{ name: "milk", severity: "severe" }],
      ),
    ).toBe(false);
  });

  it("is safe when the recipe's allergen is not one the user has", () => {
    expect(
      isRecipeSafeForAllergies(
        [{ id: "soy", viaDerived: false }],
        [{ name: "peanuts", severity: "severe" }],
      ),
    ).toBe(true);
  });

  it("resolves profile-style allergy names (Dairy/Milk)", () => {
    expect(
      isRecipeSafeForAllergies(
        [{ id: "milk", viaDerived: false }],
        [{ name: "Dairy/Milk", severity: "mild" }],
      ),
    ).toBe(false);
  });
});

describe("gluten and dairy keyword gaps (owner ruling 2026-10-17)", () => {
  it.each([
    "barley",
    "pearl barley",
    "rye",
    "rye flour",
    "beer",
    "lager",
    "stout",
    "soy sauce",
    "teriyaki sauce",
  ])("flags wheat for %s", (ingredient) => {
    const ids = deriveRecipeAllergens([ingredient]).map((a) => a.id);
    expect(ids).toContain("wheat");
  });

  it("flags milk for pesto", () => {
    expect(deriveRecipeAllergens(["basil pesto"]).map((a) => a.id)).toContain(
      "milk",
    );
  });

  it.each(["ginger ale", "buckwheat", "ryeless crispbread"])(
    "does not flag wheat for %s",
    (ingredient) => {
      const ids = deriveRecipeAllergens([ingredient]).map((a) => a.id);
      expect(ids).not.toContain("wheat");
    },
  );

  it("over-flags 'gluten-free soy sauce' (accepted, safe direction)", () => {
    expect(
      deriveRecipeAllergens(["gluten-free soy sauce"]).map((a) => a.id),
    ).toContain("wheat");
  });
});

// A recipe whose only wheat source was one of these carried no wheat entry, so
// it could show the gluten-free icon. The recipe wizard caught them with a
// private list until the shared list named them.
describe("wheat foods named by a crust, a dough or brioche", () => {
  it.each([
    "pie crust",
    "pie crusts",
    "1 refrigerated pie crust",
    "pizza dough",
    "store-bought pizza dough",
    "brioche",
    "brioches",
    "brioche buns",
    "4 slices brioche",
  ])("flags wheat in the direct tier for %s", (ingredient) => {
    expect(deriveRecipeAllergens([ingredient])).toContainEqual({
      id: "wheat",
      viaDerived: false,
    });
  });

  it("flags them for a mild wheat allergy (direct tier)", () => {
    const matches = detectAllergens(
      ["pie crust", "pizza dough", "brioche"],
      [{ name: "wheat", severity: "mild" }],
    );
    expect(matches.map((m) => m.ingredientName)).toEqual([
      "pie crust",
      "pizza dough",
      "brioche",
    ]);
    expect(matches.every((m) => !m.isDerived)).toBe(true);
  });

  // Bare "crust" and "dough" are not keywords: they would flag "almond crust"
  // and "cauliflower crust".
  it.each([
    "crustacean stock",
    "almond crust",
    "cauliflower crust",
    "play dough",
  ])("does not flag wheat for %s", (ingredient) => {
    const ids = deriveRecipeAllergens([ingredient]).map((a) => a.id);
    expect(ids).not.toContain("wheat");
  });

  it("over-flags 'gluten-free pie crust' (accepted, safe direction)", () => {
    expect(
      deriveRecipeAllergens(["gluten-free pie crust"]).map((a) => a.id),
    ).toContain("wheat");
  });
});

// A probe of common wheat foods (2026-11-14) found most were not named, so a
// recipe whose only wheat source was a bagel or penne could show the
// gluten-free icon. Owner asked for the unambiguous ones in one batch. Foods
// whose name also covers gluten-free dishes ("cake", "cookie", "muffin",
// "biscuit", "cereal", "gravy", "stuffing", "toast") are deliberately absent.
describe("common wheat foods (owner batch 2026-11-14)", () => {
  it.each([
    // Breads
    "bagel",
    "2 bagels",
    "sourdough",
    "sourdough starter",
    "ciabatta",
    "focaccia",
    "challah",
    "flatbread",
    "flatbreads",
    "hamburger bun",
    "hot dog buns",
    "dinner rolls",
    "matzo",
    "matzah",
    "matzoh meal",
    "pretzel",
    "pretzels",
    "english muffins",
    // Pasta
    "penne",
    "fettuccine",
    "fettuccini",
    "linguine",
    "linguini",
    "cheese ravioli",
    "tortellini",
    "lasagna sheets",
    "lasagne",
    "gnocchi",
    "rigatoni",
    "fusilli",
    "tagliatelle",
    "pappardelle",
    "farfalle",
    "ziti",
    "rotini",
    "cannelloni",
    "manicotti",
    // Pastry and baking
    "pastry",
    "puff pastry",
    "pastries",
    "phyllo dough",
    "filo pastry",
    "pizza crust",
    "pizza base",
    "biscotti",
    "shortbread",
    "scone",
    "scones",
    "doughnut",
    "doughnuts",
    "donut",
    "donuts",
    "strudel",
    // Wrappers
    "dumpling",
    "dumpling wrappers",
    "dumplings",
    "wonton wrappers",
    "wontons",
    "gyoza",
    "potsticker",
    "potstickers",
    "egg roll wrappers",
    // Grain
    "freekeh",
    "wheatberries",
    "1 cup wheatberry salad",
    // Plurals: single-word keywords match whole words only.
    "2 strudels",
    "matzos",
    "matzahs",
    "ciabattas",
    "focaccias",
    "challahs",
    "lasagnas",
    "gyozas",
    "shortbreads",
  ])("flags wheat in the direct tier for %s", (ingredient) => {
    expect(deriveRecipeAllergens([ingredient])).toContainEqual({
      id: "wheat",
      viaDerived: false,
    });
  });

  // Whole-word matching keeps the short keywords off longer words.
  it.each([
    "1 bunch cilantro",
    "bundt pan spray",
    "filet mignon",
    "pastrami",
    "rice paper wrappers",
    "spring roll rice paper",
    "scallions",
  ])("does not flag wheat for %s", (ingredient) => {
    const ids = deriveRecipeAllergens([ingredient]).map((a) => a.id);
    expect(ids).not.toContain("wheat");
  });

  // "cake" and "muffin" are possible-tier words since 2026-11-15: a warning,
  // never a definite wheat entry.
  it.each(["rice cake", "corn muffin mix"])(
    "%s is a possible wheat match, not a definite one",
    (ingredient) => {
      expect(
        deriveRecipeAllergens([ingredient]).find((a) => a.id === "wheat"),
      ).toEqual({ id: "wheat", viaDerived: true, possible: true });
    },
  );

  it("over-flags 'gluten-free penne' (accepted, safe direction)", () => {
    expect(
      deriveRecipeAllergens(["gluten-free penne"]).map((a) => a.id),
    ).toContain("wheat");
  });
});

describe("shellfish named as a group", () => {
  it.each(["crustacean stock", "crustaceans", "shellfish stock", "shellfish"])(
    "flags shellfish in the direct tier for %s",
    (ingredient) => {
      expect(deriveRecipeAllergens([ingredient])).toContainEqual({
        id: "shellfish",
        viaDerived: false,
      });
    },
  );
});

// ============================================================================
// getRecipeAllergyClashes — which allergens clash, and at what level
// ============================================================================

describe("getRecipeAllergyClashes", () => {
  const severities = ["mild", "moderate", "severe"] as const;

  it("returns [] when there are no allergies, even for a null cache", () => {
    expect(getRecipeAllergyClashes(null, [])).toEqual([]);
    expect(
      getRecipeAllergyClashes([{ id: "peanuts", viaDerived: false }], []),
    ).toEqual([]);
  });

  it('returns "unknown" for a null cache with at least one allergy', () => {
    expect(
      getRecipeAllergyClashes(null, [{ name: "peanuts", severity: "mild" }]),
    ).toBe("unknown");
  });

  it("reports a direct entry as contains and blocking at every severity", () => {
    for (const severity of severities) {
      expect(
        getRecipeAllergyClashes(
          [{ id: "peanuts", viaDerived: false }],
          [{ name: "peanuts", severity }],
        ),
      ).toEqual([{ allergenId: "peanuts", level: "contains", blocking: true }]);
    }
  });

  it("reports a derived entry as contains and blocking for moderate and severe only", () => {
    const cache: DerivedRecipeAllergen[] = [{ id: "milk", viaDerived: true }];
    expect(
      getRecipeAllergyClashes(cache, [{ name: "milk", severity: "mild" }]),
    ).toEqual([]);
    for (const severity of ["moderate", "severe"] as const) {
      expect(
        getRecipeAllergyClashes(cache, [{ name: "milk", severity }]),
      ).toEqual([{ allergenId: "milk", level: "contains", blocking: true }]);
    }
  });

  it("reports a possible entry as possible: not blocking at mild, blocking at moderate/severe", () => {
    const cache: DerivedRecipeAllergen[] = [
      { id: "tree_nuts", viaDerived: true, possible: true },
    ];
    expect(
      getRecipeAllergyClashes(cache, [{ name: "tree nuts", severity: "mild" }]),
    ).toEqual([
      { allergenId: "tree_nuts", level: "possible", blocking: false },
    ]);
    for (const severity of ["moderate", "severe"] as const) {
      expect(
        getRecipeAllergyClashes(cache, [{ name: "tree nuts", severity }]),
      ).toEqual([
        { allergenId: "tree_nuts", level: "possible", blocking: true },
      ]);
    }
  });

  it('never words a possible entry as "contains" (owner ruling 2026-11-15)', () => {
    for (const id of allergenIds) {
      for (const severity of severities) {
        const clashes = getRecipeAllergyClashes(
          [{ id, viaDerived: true, possible: true }],
          [{ name: id, severity }],
        );
        expect(clashes).not.toBe("unknown");
        expect(clashes).toHaveLength(1);
        expect((clashes as { level: string }[])[0].level).toBe("possible");
      }
    }
  });

  it("returns one clash per allergen, contains winning over possible", () => {
    const cache: DerivedRecipeAllergen[] = [
      { id: "soy", viaDerived: true, possible: true },
    ];
    // Same allergen twice against a possible entry: one clash, still possible,
    // blocking because the severe listing blocks.
    expect(
      getRecipeAllergyClashes(cache, [
        { name: "soy", severity: "mild" },
        { name: "Soybean", severity: "severe" },
      ]),
    ).toEqual([{ allergenId: "soy", level: "possible", blocking: true }]);
    expect(
      getRecipeAllergyClashes(cache, [
        { name: "soy", severity: "severe" },
        { name: "soy", severity: "mild" },
      ]),
    ).toEqual([{ allergenId: "soy", level: "possible", blocking: true }]);
  });

  it("ignores allergies that do not normalise to a known allergen", () => {
    expect(
      getRecipeAllergyClashes(
        [{ id: "peanuts", viaDerived: false }],
        [{ name: "pollen", severity: "severe" }],
      ),
    ).toEqual([]);
  });

  it("reports several allergens in allergy order", () => {
    expect(
      getRecipeAllergyClashes(
        [
          { id: "eggs", viaDerived: false },
          { id: "fish", viaDerived: false },
        ],
        [
          { name: "fish", severity: "mild" },
          { name: "eggs", severity: "mild" },
        ],
      ),
    ).toEqual([
      { allergenId: "fish", level: "contains", blocking: true },
      { allergenId: "eggs", level: "contains", blocking: true },
    ]);
  });

  it("has a blocking clash exactly when isRecipeSafeForAllergies is false (generated grid)", () => {
    let cases = 0;
    for (const id of allergenIds) {
      const entryKinds: Record<string, DerivedRecipeAllergen | null> = {
        direct: { id, viaDerived: false },
        derived: { id, viaDerived: true },
        possible: { id, viaDerived: true, possible: true },
        absent: null,
      };
      for (const severity of severities) {
        for (const [kind, entry] of Object.entries(entryKinds)) {
          const cache: DerivedRecipeAllergen[] = entry ? [entry] : [];
          const allergies = [{ name: id, severity }];
          const clashes = getRecipeAllergyClashes(cache, allergies);
          const hasBlocking =
            clashes !== "unknown" && clashes.some((c) => c.blocking);
          expect(hasBlocking, `${id} / ${severity} / ${kind}`).toBe(
            !isRecipeSafeForAllergies(cache, allergies),
          );
          cases++;
        }
      }
    }
    expect(cases).toBe(allergenIds.length * 3 * 4);
    expect(cases).toBeGreaterThan(0);
    console.log(`getRecipeAllergyClashes property cases: ${cases}`);
  });
});
