import { describe, expect, it } from "vitest";
import {
  cookFill,
  cookQuestionContext,
  cookRequest,
  cookWord,
  spokenSeconds,
  timerView,
} from "../cook-panel-utils";
import { cookCards } from "@/lib/cook-mode-utils";
import { Colors } from "@/constants/theme";

describe("cookRequest", () => {
  const params = { recipeId: 7, recipeType: "community", title: "Bean chili" };
  it("reads a card's Start cooking", () => {
    expect(
      cookRequest({
        type: "navigate",
        screen: "CookMode",
        params: { ...params, servings: 8 },
      }),
    ).toEqual({ ...params, servings: 8 });
  });
  it("takes a card that names no servings or title", () => {
    expect(
      cookRequest({
        type: "navigate",
        screen: "CookMode",
        params: { recipeId: 7 },
      }),
    ).toEqual({
      recipeId: 7,
      recipeType: "community",
      title: "",
      servings: null,
    });
  });
  it("leaves every other action alone", () => {
    expect(
      cookRequest({ type: "navigate", screen: "FeaturedRecipeDetail", params }),
    ).toBeNull();
    expect(
      cookRequest({ type: "navigate", screen: "CookMode", params: {} }),
    ).toBeNull();
  });
});

describe("cookWord", () => {
  it.each([
    ["Next.", "next"],
    ["next step", "next"],
    ["OK, next please", "next"],
    ["Next, next", "next"],
    ["Back", "back"],
    ["go back", "back"],
    ["Go back 1 step.", "back"],
    ["Previous step.", "back"],
    ["Repeat", "repeat"],
    ["Can you repeat that?", "repeat"],
    ["say that again", "repeat"],
  ])("hears %s", (said, word) => expect(cookWord(said)).toBe(word));

  it.each([
    "What's next?",
    "What do I do next week",
    "next back",
    "Go back 2",
    "Next 30?",
    "Repeat ½",
    "one step",
    "Should I put it back in the oven?",
    "Do I repeat this with the other half?",
    "please",
    "",
  ])("leaves %s to the Coach", (said) => expect(cookWord(said)).toBeNull());
});

describe("spokenSeconds", () => {
  it.each([
    [402, "6 minutes 42 seconds"],
    [60, "1 minute"],
    [3661, "1 hour 1 minute 1 second"],
    [0, "0 seconds"],
  ])("says %i", (seconds, words) => {
    expect(spokenSeconds(seconds)).toBe(words);
  });
});

describe("timerView", () => {
  const timer = { seconds: 480, label: "8 min" };
  const name = { id: "3:0", label: "8 min", stepNumber: 3 };
  it("offers, runs and pauses", () => {
    expect(timerView(timer, undefined, 0)).toMatchObject({
      state: "idle",
      time: "8:00",
      hint: "Tap to start the timer",
      spoken: "Start the 8 min timer",
    });
    expect(timerView(timer, { ...name, endsAt: 402_000 }, 0)).toMatchObject({
      state: "running",
      time: "6:42",
      spoken: "Pause timer, 6 minutes 42 seconds left",
    });
    expect(timerView(timer, { ...name, leftMs: 60_000 }, 9e9)).toMatchObject({
      state: "paused",
      time: "1:00",
      hint: "Paused. Tap to carry on",
      spoken: "Carry on with the timer, 1 minute left",
    });
  });
});

describe("cookFill", () => {
  it.each(["light", "dark"] as const)(
    "shows on the step card in %s",
    (mode) => {
      const theme = Colors[mode];
      expect(cookFill(theme, mode === "dark")).not.toBe(
        theme.backgroundSecondary,
      );
    },
  );
});

describe("cookQuestionContext", () => {
  const cook = { title: "Bean chili", card: 2, servings: 4 };
  const recipe = {
    title: "Bean chili",
    cards: cookCards({
      ingredients: [{ name: "beans", quantity: "2", unit: "cups" }],
      instructions: ["Chop the onion.", "Add the beans."],
    }),
    ingredients: [
      { name: "beans", line: "2 cups beans" },
      { name: "onion", line: "1 onion" },
    ],
    scaledFrom: null,
  };

  it("names the recipe, the step and the amounts on screen", () => {
    expect(cookQuestionContext(cook, recipe)).toBe(
      [
        "User is cooking this recipe right now: Bean chili (4 servings)",
        "On step 2 of 2: Add the beans.",
        "Ingredients: 2 cups beans, 1 onion",
      ].join("\n"),
    );
  });

  it("says which amounts are for which servings", () => {
    const scaled = { ...recipe, scaledFrom: 2 };
    expect(cookQuestionContext(cook, scaled)).toContain(
      [
        "On step 2 of 2: Add the beans.",
        "Amounts in the step's words are for 2 servings, the ingredients listed here are for 4",
        "Ingredients: ",
      ].join("\n"),
    );
    // The first card has no words of its own.
    expect(cookQuestionContext({ ...cook, card: 0 }, scaled)).not.toContain(
      "Amounts in",
    );
  });

  it("says when no step was reached yet", () => {
    const text = cookQuestionContext({ ...cook, card: 0 }, recipe);
    expect(text).toContain("Getting the ingredients ready, before step 1 of 2");
  });

  it("still names the recipe while it loads, and leaves out unknown servings", () => {
    const loading = {
      title: null,
      cards: [],
      ingredients: [],
      scaledFrom: null,
    };
    expect(cookQuestionContext({ ...cook, servings: null }, loading)).toBe(
      "User is cooking this recipe right now: Bean chili",
    );
  });

  it("keeps the step when a long ingredient list is cut by the server", () => {
    const line = "1 cup of something with a long name";
    const text = cookQuestionContext(cook, {
      ...recipe,
      ingredients: Array.from({ length: 80 }, () => ({ name: "x", line })),
    });
    // server/routes/chat.ts keeps the first 1,500 characters.
    expect(text.slice(0, 1500)).toContain("On step 2 of 2: Add the beans.");
  });
});
