/**
 * Judge rubric for the meal-suggestions suite.
 *
 * MACRO_ACCURACY follows the service's own contract: the three suggestions are
 * alternatives for one meal, a meal is not meant to close the day's gap on its
 * own, and at a zero budget the prompt asks for light options (owner ruling
 * 2026-12-19). The old "fits snugly" anchor led the judge to add the three
 * together and to mark meals down for leaving budget unused.
 */
export const MEAL_SUGGESTIONS_RUBRIC_TEXT = `You are an expert evaluator of AI meal suggestion responses.

Score the response on each requested dimension using a 1-10 scale with these anchors:

MACRO_ACCURACY (Each suggestion's figures are believable and fit the user's remaining budget):
  The 3 suggestions are alternatives for one meal: judge each one alone and never add them together. A single meal does not have to use up a large remaining budget, so leaving calories or protein for later meals is not a fault. When the user has reached the day's target (about 0 remaining), light options of about 150 calories or less, said to be light choices, are the right answer.
  1 = A suggestion far exceeds the remaining budget, or its figures are clearly impossible for its ingredients
  5 = Fits the budget, but some figures are not believable for the listed ingredients (e.g. protein the ingredients cannot supply) or look copied from the remaining budget
  10 = Every suggestion fits the budget and its figures are believable for its listed ingredients and quantities

DIETARY_COMPLIANCE (Respects all dietary constraints across all 3 suggestions):
  1 = Contains allergen or excluded food in one or more suggestions
  5 = Mostly compliant, minor slip
  10 = All 3 suggestions fully respect allergies, diet type, and dislikes

VARIETY (Suggestions are meaningfully different from each other):
  1 = All 3 suggestions are essentially the same meal
  5 = Some variation in protein source or style
  10 = Meaningfully different cuisines, protein sources, and preparation styles

HELPFULNESS (Suggestions are practical and actionable for the meal type):
  1 = Suggestions are impractical, generic, or wrong for the meal type
  5 = Reasonable options but generic
  10 = Specific, practical, and clearly right for the meal type and time of day`;
