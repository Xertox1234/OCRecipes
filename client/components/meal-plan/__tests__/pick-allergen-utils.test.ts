import type { Allergy, FamilyProfile } from "@shared/schema";
import {
  UNCHECKED_MEAL,
  batchClashPrompt,
  getBatchWarning,
  getPickWarning,
  pickClashPrompt,
  withAllergenNote,
} from "../pick-allergen-utils";

const ivy = {
  id: 1,
  name: "Ivy",
  allergies: [{ name: "peanuts", severity: "severe" }],
} as FamilyProfile;
const sam = { id: 2, name: "Sam", allergies: [] } as unknown as FamilyProfile;
const family = (userAllergies: Allergy[] = []) => ({
  profiles: [ivy, sam],
  userAllergies,
});
const peanuts = [{ id: "peanuts" as const, viaDerived: false }];
const forIvy = { audience: "profile" as const, familyProfileId: 1 };

// getPickWarning, pickNeedsCheck and pickedFromRecipe are tested where they
// live: shared/lib/meal-plan/__tests__/pick-allergens.test.ts.

describe("pickClashPrompt", () => {
  it("lists each clash and asks before adding", () => {
    const p = pickClashPrompt([
      "Contains peanuts — Ivy",
      "May contain milk — You",
    ]);
    expect(p.title).toBe("Allergy check");
    expect(p.message).toBe(
      "Contains peanuts — Ivy\nMay contain milk — You\n\nAdd it to the plan anyway?",
    );
    expect(p.confirm).toBe("Add anyway");
    expect(p.cancel).toBe("Cancel");
  });
});

describe("withAllergenNote", () => {
  it("adds the not-checked note to the success message", () => {
    expect(
      withAllergenNote("Added to Friday's dinner", "Allergens not checked"),
    ).toBe("Added to Friday's dinner. Allergens not checked.");
  });
  it("leaves the message alone with no note", () => {
    expect(withAllergenNote("Added to Friday's dinner", null)).toBe(
      "Added to Friday's dinner",
    );
  });
});

// Owner decision 2026-11-28: a generated plan saved in one go gets one summary
// warning listing every clashing meal, not one confirm per meal.
describe("getBatchWarning (allergen check before a whole plan is saved)", () => {
  const mine = (userAllergies: Allergy[]) => ({ profiles: [], userAllergies });
  const peanutAllergy = [{ name: "peanuts", severity: "mild" }] as Allergy[];

  it("lists each clashing meal by name, and only those", () => {
    const out = getBatchWarning(
      [
        { title: "Satay noodles", meal: { allergens: peanuts } },
        { title: "Rice bowl", meal: { allergens: [] } },
      ],
      mine(peanutAllergy),
    );
    expect(out).toEqual({
      kind: "clash",
      lines: ["Satay noodles: Contains peanuts — You"],
    });
  });

  it("no allergies: nothing to say, even for meals that cannot be checked", () => {
    expect(
      getBatchWarning([{ title: "A", meal: UNCHECKED_MEAL }], mine([])),
    ).toBeNull();
  });

  it("no clash but a meal that cannot be checked: not checked, never safe", () => {
    expect(
      getBatchWarning(
        [
          { title: "A", meal: { allergens: [] } },
          { title: "B", meal: UNCHECKED_MEAL },
        ],
        mine(peanutAllergy),
      ),
    ).toEqual({ kind: "unchecked" });
  });

  it("a clash asks first, and its list also names each meal that could not be checked", () => {
    expect(
      getBatchWarning(
        [
          { title: "B", meal: UNCHECKED_MEAL },
          { title: "Satay", meal: { allergens: peanuts } },
          { title: "Rice bowl", meal: { allergens: [] } },
        ],
        mine(peanutAllergy),
      ),
    ).toEqual({
      kind: "clash",
      lines: ["Satay: Contains peanuts — You", "B: Allergens not checked"],
    });
  });

  it("checks the user's own allergies, not a family profile's: the plan is the user's", () => {
    expect(
      getBatchWarning([{ title: "Satay", meal: { allergens: peanuts } }], {
        profiles: [ivy],
        userAllergies: [],
      }),
    ).toBeNull();
  });

  it("asks to save the plan anyway", () => {
    expect(batchClashPrompt(["Satay: Contains peanuts — You"])).toEqual({
      title: "Allergy check",
      message: "Satay: Contains peanuts — You\n\nSave the plan anyway?",
      confirm: "Save anyway",
      cancel: "Cancel",
    });
  });
});
