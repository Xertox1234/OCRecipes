/**
 * What the waiting line draws, by the tool the Coach is using. Never by the
 * words: those are for people, and change.
 * Spec: docs/superpowers/specs/2026-12-25-line-parts.md, WaitingLine.
 */
import type { LineShape } from "@/components/kit";

const SHAPES = new Map<string, LineShape>([
  ["get_pantry_items", "jar"],
  ["update_pantry", "jar"],
  ["get_grocery_lists", "basket"],
  ["add_to_grocery_list", "basket"],
  ["search_recipes", "pan"],
  ["find_plan_recipes", "pan"],
  ["get_my_recipes", "pan"],
  ["get_meal_plan", "bowl"],
  ["add_to_meal_plan", "bowl"],
  ["get_daily_log_details", "bowl"],
  ["get_intake_history", "bowl"],
  ["log_food_item", "bowl"],
  ["lookup_nutrition", "bowl"],
]);

export function waitingShape(tool: string | null): LineShape {
  return (tool !== null && SHAPES.get(tool)) || "flat";
}
