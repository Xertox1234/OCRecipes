import { ApiError, isDuplicateInFlight } from "@/lib/api-error";
import {
  MODIFIER_BEVERAGES,
  type BeverageType,
  type BeverageSize,
} from "@shared/constants/beverages";
import { ErrorCode } from "@shared/constants/error-codes";

/**
 * Check if user input is a raw calorie number (e.g., "150" or "200.5").
 * Used by the Custom beverage path to distinguish name vs calorie entry.
 */
export function isNumericCalorieInput(input: string): boolean {
  return /^\d+(\.\d+)?$/.test(input.trim());
}

/** Whether a beverage type supports cream/sugar modifiers */
export function hasModifiers(type: BeverageType): boolean {
  return MODIFIER_BEVERAGES.includes(type);
}

/** Format the inline confirmation text shown after logging */
export function formatBeverageConfirmation(
  beverageName: string,
  size: BeverageSize,
): string {
  const sizeLabel = size.charAt(0).toUpperCase();
  return `${beverageName} (${sizeLabel}) added`;
}

/** Capitalize the first letter of a string */
export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/** What the sheet says when a drink could not be logged. */
export function beverageLogErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return "Network error. Please try again.";
  if (isDuplicateInFlight(err)) return "This drink is already being logged.";
  if (err.status === 429) {
    return "Too many requests. Please wait a moment and try again.";
  }
  // "Not found" (422) and "lookup is down" (503) share one code. Without it,
  // the status came from something else (a proxy, a deploy), so blame nothing.
  if (err.code === ErrorCode.NUTRITION_LOOKUP_FAILED) {
    if (err.status === 422) {
      return "Couldn't find nutrition data for this drink. Choose Custom and enter its calories instead.";
    }
    if (err.status === 503) {
      return "Nutrition lookup is temporarily unavailable. Please try again.";
    }
  }
  return "Couldn't log this drink. Please try again.";
}
