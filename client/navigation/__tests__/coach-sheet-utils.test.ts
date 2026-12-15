import {
  SHEET_ROUTE,
  fadeOutFrom,
  nextUnderTab,
  progressFromDrag,
  sceneRole,
  shouldCloseSheet,
} from "../coach-sheet-utils";

describe("shouldCloseSheet", () => {
  it("stays open after a short, slow drag", () => {
    expect(shouldCloseSheet({ progress: 0.9, velocityY: 200 })).toBe(false);
  });

  it("closes once dragged past a quarter of the screen", () => {
    expect(shouldCloseSheet({ progress: 0.74, velocityY: 0 })).toBe(true);
  });

  it("closes on a fast flick down, however short", () => {
    expect(shouldCloseSheet({ progress: 0.97, velocityY: 1200 })).toBe(true);
  });

  it("stays open when flicked back up, however far it was dragged", () => {
    expect(shouldCloseSheet({ progress: 0.4, velocityY: -600 })).toBe(false);
  });
});

describe("progressFromDrag", () => {
  it("follows the finger down from fully open", () => {
    expect(
      progressFromDrag({ startProgress: 1, translationY: 200, height: 800 }),
    ).toBe(0.75);
  });

  it("takes over a sheet still sliding up, from where it was", () => {
    // Grabbed at 60% open and dragged down a further 10% of the screen.
    expect(
      progressFromDrag({ startProgress: 0.6, translationY: 80, height: 800 }),
    ).toBeCloseTo(0.5);
  });

  it("lets an upward drag finish the opening, but never past fully open", () => {
    expect(
      progressFromDrag({ startProgress: 0.6, translationY: -80, height: 800 }),
    ).toBeCloseTo(0.7);
    expect(
      progressFromDrag({ startProgress: 1, translationY: -300, height: 800 }),
    ).toBe(1);
  });

  it("never goes below closed", () => {
    expect(
      progressFromDrag({ startProgress: 1, translationY: 2000, height: 800 }),
    ).toBe(0);
  });
});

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
