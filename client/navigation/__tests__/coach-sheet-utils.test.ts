import {
  SHEET_ROUTE,
  fadeOutFrom,
  nextUnderTab,
  sceneRole,
} from "../coach-sheet-utils";

describe("nextUnderTab", () => {
  it("remembers the tab you were on when the Coach opens", () => {
    expect(nextUnderTab("HomeTab", "MealPlanTab")).toBe("MealPlanTab");
    expect(nextUnderTab("MealPlanTab", SHEET_ROUTE)).toBe("MealPlanTab");
  });
});

describe("fadeOutFrom", () => {
  it("fades out the tab you left when switching between ordinary tabs", () => {
    expect(fadeOutFrom("HomeTab", "MealPlanTab", "fade")).toBe("HomeTab");
  });

  it("does not fade when reduced motion turned the fade off", () => {
    expect(fadeOutFrom("HomeTab", "MealPlanTab", "none")).toBeNull();
    expect(fadeOutFrom("HomeTab", "MealPlanTab", undefined)).toBeNull();
  });

  it("leaves the Coach to its slide, opening or closing", () => {
    expect(fadeOutFrom("HomeTab", SHEET_ROUTE, "fade")).toBeNull();
    expect(fadeOutFrom(SHEET_ROUTE, "HomeTab", "fade")).toBeNull();
  });

  it("does nothing when the tab did not change", () => {
    expect(fadeOutFrom("HomeTab", "HomeTab", "fade")).toBeNull();
  });
});

describe("sceneRole", () => {
  const base = { focused: "HomeTab", under: "HomeTab", fadingOut: null };

  it("shows only the focused tab normally", () => {
    expect(sceneRole("HomeTab", base)).toBe("focused");
    expect(sceneRole("MealPlanTab", base)).toBe("hidden");
  });

  it("keeps the tab you came from under the open Coach", () => {
    const open = {
      focused: SHEET_ROUTE,
      under: "MealPlanTab",
      fadingOut: null,
    };
    expect(sceneRole(SHEET_ROUTE, open)).toBe("focused");
    expect(sceneRole("MealPlanTab", open)).toBe("under");
    expect(sceneRole("HomeTab", open)).toBe("hidden");
  });

  it("keeps the tab you left showing while it fades out", () => {
    const fading = {
      focused: "MealPlanTab",
      under: "MealPlanTab",
      fadingOut: "HomeTab",
    };
    expect(sceneRole("HomeTab", fading)).toBe("fading");
    expect(sceneRole("MealPlanTab", fading)).toBe("focused");
  });
});
