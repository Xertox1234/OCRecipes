/**
 * The four cards the owner approved on 2026-12-24, as the Coach asks for them.
 * The tests here and the eval set start from these.
 */
export const TONIGHT = {
  type: "composed_card",
  title: "Use these first",
  parts: [
    { part: "list", of: "expiring_pantry" },
    {
      part: "section",
      title: "From your saved recipes",
      parts: [
        {
          part: "list",
          of: "recipes",
          recipes: [
            { source: "mine", id: 11 },
            { source: "mine", id: 12 },
          ],
          button: "open_recipe",
        },
      ],
    },
  ],
  buttons: [
    {
      action: "plan_recipe",
      recipe: { source: "mine", id: 11 },
      date: "2026-12-24",
      mealType: "dinner",
    },
  ],
};

export const PROTEIN = {
  type: "composed_card",
  title: "Your protein this week",
  window: "7d",
  parts: [
    { part: "stat", figure: "protein_vs_goal", label: "Average a day" },
    { part: "chart", figure: "protein_by_day" },
    {
      part: "section",
      title: "Which meal is easiest to change?",
      parts: [
        {
          part: "choice_chips",
          question: "Which meal is easiest to change?",
          options: ["Breakfast", "Lunch", "Snacks"],
        },
      ],
    },
  ],
  buttons: [{ action: "ask_coach", text: "Show me {choice} ideas" }],
};

export const SATURDAY = {
  type: "composed_card",
  title: "Saturday dinner",
  parts: [
    {
      part: "choice",
      recipes: [
        { source: "community", id: 21 },
        { source: "mine", id: 11 },
      ],
      facts: ["calories", "protein", "minutes", "to_buy"],
    },
  ],
  buttons: [
    {
      action: "plan_recipe",
      recipe: "choice",
      date: "2026-12-26",
      mealType: "dinner",
    },
  ],
};

export const CHILI = {
  type: "composed_card",
  title: "Bean chili",
  parts: [
    { part: "stepper", people: 6 },
    { part: "list", of: "needs", recipe: { source: "mine", id: 11 } },
  ],
  buttons: [
    { action: "add_to_groceries", recipe: { source: "mine", id: 11 } },
    { action: "open_recipe", recipe: { source: "mine", id: 11 } },
  ],
};

export const APPROVED = { TONIGHT, PROTEIN, SATURDAY, CHILI };
