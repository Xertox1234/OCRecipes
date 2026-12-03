// The family rules live in shared code so the web planner uses the same ones.
export * from "@shared/lib/meal-plan/family";

/**
 * Snap points of the add menu with its "Who's it for?" row: the day screen's
 * menu, and the grid's menu that also carries "Suggest a meal".
 */
export const FAMILY_ADD_MENU_SNAP_POINTS = ["56%"];
export const FAMILY_ADD_MENU_WITH_SUGGEST_SNAP_POINTS = ["70%"];
