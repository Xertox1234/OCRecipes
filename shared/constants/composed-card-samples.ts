import type { ComposedCardBlock } from "../schemas/composed-card";

/**
 * The four cards the owner approved (2026-12-24), as the server fills them.
 * The server's test (server/services/composed-card/__tests__/build.test.ts)
 * keeps these equal to its real output; the kit gallery and the card's own
 * tests draw them.
 */
export const COMPOSED_CARD_SAMPLES = {
  TONIGHT: {
    type: "composed_card",
    title: "Use these first",
    date: "2026-12-24",
    parts: [
      {
        part: "list",
        rows: [
          {
            kind: "pantry",
            name: "Spinach",
            expiresOn: "2026-12-25",
          },
        ],
      },
      {
        part: "section",
        title: "From your saved recipes",
        parts: [
          {
            part: "list",
            rows: [
              {
                kind: "recipe",
                recipe: {
                  source: "mine",
                  id: 11,
                  title: "Bean chili",
                  calories: 480,
                  protein: 24,
                  minutes: 50,
                  imageUrl: "https://img.test/chili.jpg",
                },
                button: {
                  id: "row-1",
                  action: "open_recipe",
                  options: [
                    {
                      label: "Open",
                      target: {
                        recipe: {
                          source: "mine",
                          id: 11,
                        },
                      },
                    },
                  ],
                },
              },
              {
                kind: "recipe",
                recipe: {
                  source: "mine",
                  id: 12,
                  title: "Spinach curry",
                  calories: null,
                  protein: null,
                  minutes: null,
                  imageUrl: null,
                },
                button: {
                  id: "row-2",
                  action: "open_recipe",
                  options: [
                    {
                      label: "Open",
                      target: {
                        recipe: {
                          source: "mine",
                          id: 12,
                        },
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
    buttons: [
      {
        id: "main",
        action: "plan_recipe",
        options: [
          {
            label: "Plan Bean chili for dinner today",
            target: {
              recipe: {
                source: "mine",
                id: 11,
              },
              date: "2026-12-24",
              mealType: "dinner",
            },
          },
        ],
      },
    ],
  },
  PROTEIN: {
    type: "composed_card",
    title: "Your protein this week",
    date: "2026-12-24",
    parts: [
      {
        part: "stat",
        label: "Average a day",
        value: 101,
        unit: "g",
        goal: 130,
      },
      {
        part: "chart",
        label: "Protein by day",
        unit: "g",
        startDate: "2026-12-18",
        points: [88, 104, null, 96, 84, 133, 68],
        goal: 130,
      },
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
    buttons: [
      {
        id: "main",
        action: "ask_coach",
        options: [
          {
            label: "Show me breakfast ideas",
            target: {
              message: "Show me breakfast ideas",
            },
          },
          {
            label: "Show me lunch ideas",
            target: {
              message: "Show me lunch ideas",
            },
          },
          {
            label: "Show me snacks ideas",
            target: {
              message: "Show me snacks ideas",
            },
          },
        ],
      },
    ],
  },
  SATURDAY: {
    type: "composed_card",
    title: "Saturday dinner",
    date: "2026-12-24",
    parts: [
      {
        part: "choice",
        facts: ["calories", "protein", "minutes", "to_buy"],
        options: [
          {
            source: "community",
            id: 21,
            title: "Lemon salmon",
            calories: 520,
            protein: 38,
            minutes: 25,
            imageUrl: null,
            toBuy: 2,
            toCheck: 0,
          },
          {
            source: "mine",
            id: 11,
            title: "Bean chili",
            calories: 480,
            protein: 24,
            minutes: 50,
            imageUrl: "https://img.test/chili.jpg",
            toBuy: 1,
            toCheck: 1,
          },
        ],
      },
    ],
    buttons: [
      {
        id: "main",
        action: "plan_recipe",
        options: [
          {
            label: "Plan Lemon salmon for dinner on Saturday",
            target: {
              recipe: {
                source: "community",
                id: 21,
              },
              date: "2026-12-26",
              mealType: "dinner",
            },
          },
          {
            label: "Plan Bean chili for dinner on Saturday",
            target: {
              recipe: {
                source: "mine",
                id: 11,
              },
              date: "2026-12-26",
              mealType: "dinner",
            },
          },
        ],
      },
    ],
  },
  CHILI: {
    type: "composed_card",
    title: "Bean chili",
    date: "2026-12-24",
    parts: [
      {
        part: "stepper",
        value: 6,
      },
      {
        part: "needs",
        recipe: {
          source: "mine",
          id: 11,
          title: "Bean chili",
        },
        servings: 4,
        people: 6,
        rows: [
          {
            name: "beans",
            quantity: 2,
            unit: "can",
            state: "have",
          },
          {
            name: "tomatoes",
            quantity: 2,
            unit: "can",
            state: "need",
          },
          {
            name: "rice",
            quantity: 200,
            unit: "g",
            state: "check",
          },
        ],
      },
    ],
    buttons: [
      {
        id: "main",
        action: "add_to_groceries",
        options: [
          {
            label: "Add 2 items to groceries",
            target: {
              recipe: {
                source: "mine",
                id: 11,
              },
            },
          },
        ],
      },
      {
        id: "second",
        action: "open_recipe",
        options: [
          {
            label: "Open recipe",
            target: {
              recipe: {
                source: "mine",
                id: 11,
              },
            },
          },
        ],
      },
    ],
  },
} satisfies Record<string, ComposedCardBlock>;

/** By hand: the parts the four don't use, and the longest name a button has. */
export const COMPOSED_CARD_OTHER_PARTS: ComposedCardBlock = {
  type: "composed_card",
  title: "The other parts",
  date: "2026-12-24",
  parts: [
    {
      part: "row",
      parts: [
        { part: "ring", label: "Protein", value: 88, goal: 130, unit: "g" },
        { part: "stat", label: "Average a day", value: 1840, unit: "kcal" },
        { part: "stat", label: "Days logged", value: 5, of: 7, unit: "days" },
      ],
    },
    {
      part: "row",
      parts: [
        { part: "stat", label: "Protein", value: 101, goal: 130, unit: "g" },
        {
          part: "stat",
          label: "Calories",
          value: 1840,
          goal: 2000,
          unit: "kcal",
        },
      ],
    },
    {
      part: "days",
      label: "Days you met your protein goal",
      dates: ["2026-12-20", "2026-12-22", "2026-12-23"],
    },
    {
      part: "macro_bar",
      label: "Daily average",
      protein: 101,
      carbs: 190,
      fat: 62,
    },
    {
      part: "section",
      title: "Planned and logged",
      parts: [
        {
          part: "list",
          rows: [
            {
              kind: "planned",
              name: "Bean chili",
              plannedDate: "2026-12-25",
              mealType: "dinner",
              calories: 480,
            },
            {
              kind: "logged",
              name: "Eggs and rye toast",
              loggedOn: "2026-12-23",
              mealType: "breakfast",
              calories: 410,
              protein: 24,
              button: {
                id: "row-1",
                action: "log_again",
                options: [{ label: "Log again", target: { logIds: [1] } }],
              },
            },
          ],
        },
      ],
    },
    {
      part: "row",
      parts: [
        { part: "chip", text: "High protein" },
        { part: "chip", text: "Plenty of vegetables" },
        { part: "chip", text: "Ready in half an hour" },
      ],
    },
    {
      part: "row",
      parts: [
        {
          part: "image",
          url: "/api/recipe-images/none.png",
          alt: "Spinach curry",
        },
        {
          part: "stack",
          parts: [
            { part: "text", text: "Ready in 20 minutes" },
            { part: "chip", text: "Quick" },
          ],
        },
      ],
    },
  ],
  buttons: [
    {
      id: "main",
      action: "plan_recipe",
      options: [
        {
          label:
            "Plan Roasted Butternut Squash Lasagna with Sage and Walnut Pesto for breakfast tomorrow",
          target: {
            recipe: { source: "mine", id: 1 },
            date: "2026-12-25",
            mealType: "breakfast",
          },
        },
      ],
    },
    {
      id: "second",
      action: "open_view",
      options: [{ label: "Open your week", target: { view: "week" } }],
    },
  ],
};
